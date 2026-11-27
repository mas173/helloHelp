import { useRef, useCallback, useState } from 'react'

export interface WebRTCState {
  isConnected: boolean
  isListening: boolean
}

export interface WebRTCControls {
  isConnected: boolean
  isListening: boolean
  startCall: (onMessage: (event: MessageEvent) => void, onClose?: () => void) => Promise<void>
  endCall: () => void
  audioContextRef: React.MutableRefObject<AudioContext | null>
  analyserRef: React.MutableRefObject<AnalyserNode | null>
}

function createAudioContext(preferredRate?: number): AudioContext {
  if (preferredRate) {
    try {
      return new AudioContext({ sampleRate: preferredRate })
    } catch {
      // Some audio drivers reject custom rates like 8000 Hz; default context resamples automatically.
    }
  }
  return new AudioContext()
}

export function useWebRTC(wsUrl: string): WebRTCControls {
  const [isConnected, setIsConnected] = useState(false)
  const [isListening, setIsListening] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const processorRef = useRef<any>(null)
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const muteGainRef = useRef<GainNode | null>(null)
  const playbackContextRef = useRef<AudioContext | null>(null)
  const nextPlayTimeRef = useRef<number>(0)
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set())

  const stopPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop()
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear()
    nextPlayTimeRef.current = 0
  }, [])

  const cleanupAudio = useCallback(() => {
    stopPlayback()
    if (processorRef.current) {
      processorRef.current.disconnect()
      processorRef.current = null
    }
    if (muteGainRef.current) {
      muteGainRef.current.disconnect()
      muteGainRef.current = null
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect()
      sourceRef.current = null
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {})
      audioContextRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (playbackContextRef.current) {
      playbackContextRef.current.close().catch(() => {})
      playbackContextRef.current = null
    }
  }, [stopPlayback])

  const playPCMAudio = useCallback((data: ArrayBuffer) => {
    try {
      const ctx = playbackContextRef.current || createAudioContext(8000)
      playbackContextRef.current = ctx
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {})
      }

      const int16 = new Int16Array(data)
      if (int16.length === 0) return

      const float32 = new Float32Array(int16.length)
      for (let i = 0; i < int16.length; i++) {
        float32[i] = int16[i] / 32768.0
      }

      const audioBuffer = ctx.createBuffer(1, float32.length, 8000)
      audioBuffer.copyToChannel(float32, 0)

      const source = ctx.createBufferSource()
      source.buffer = audioBuffer
      source.connect(ctx.destination)

      const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current)
      nextPlayTimeRef.current = startAt + audioBuffer.duration

      activeSourcesRef.current.add(source)
      source.onended = () => {
        activeSourcesRef.current.delete(source)
      }
      source.start(startAt)
    } catch (err) {
      console.error('Error playing PCM audio:', err)
    }
  }, [])

  const startCall = useCallback(
    async (onMessage: (event: MessageEvent) => void, onClose?: () => void) => {
      // Ensure playback AudioContext is created & resumed inside the click gesture
      if (!playbackContextRef.current) {
        playbackContextRef.current = createAudioContext(8000)
      }
      if (playbackContextRef.current.state === 'suspended') {
        await playbackContextRef.current.resume().catch(() => {})
      }
      nextPlayTimeRef.current = 0

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Microphone access requires HTTPS or localhost in this browser.')
      }

      const ws = new WebSocket(wsUrl)
      wsRef.current = ws
      ws.binaryType = 'arraybuffer'
      let startupAborted = false

      ws.onopen = () => setIsConnected(true)
      ws.onclose = () => {
        setIsConnected(false)
        setIsListening(false)
        cleanupAudio()
        if (wsRef.current === ws) {
          wsRef.current = null
        }
        if (!startupAborted) {
          onClose?.()
        }
      }
      ws.onerror = (err) => console.error('WebSocket error:', err)

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          playPCMAudio(event.data)
          return
        }
        try {
          const parsed = JSON.parse(event.data as string) as { type?: string }
          if (parsed.type === 'barge_in') {
            stopPlayback()
          }
        } catch {
          // forward raw event below
        }
        onMessage(event)
      }

      // Wait for WS to open (with timeout)
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          startupAborted = true
          ws.close()
          reject(new Error('Could not connect to voice server (timeout). Make sure the server is running.'))
        }, 10000)
        ws.addEventListener(
          'open',
          () => {
            clearTimeout(timer)
            resolve()
          },
          { once: true }
        )
        ws.addEventListener(
          'error',
          () => {
            clearTimeout(timer)
            startupAborted = true
            reject(new Error('WebSocket connection failed. Ensure the HelloHelp server is running on this host.'))
          },
          { once: true }
        )
      })

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            sampleRate: 16000,
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        })
        streamRef.current = stream

        const audioCtx = createAudioContext(16000)
        audioContextRef.current = audioCtx
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {})
        }

        const analyser = audioCtx.createAnalyser()
        analyser.fftSize = 256
        analyserRef.current = analyser

        const source = audioCtx.createMediaStreamSource(stream)
        sourceRef.current = source
        source.connect(analyser)

        const bufferSize = 4096
        // eslint-disable-next-line @typescript-eslint/no-deprecated
        const processor = audioCtx.createScriptProcessor(bufferSize, 1, 1)
        processorRef.current = processor

        // Connect through a muted GainNode so onaudioprocess runs without echoing mic to speakers
        const muteGain = audioCtx.createGain()
        muteGain.gain.value = 0
        muteGainRef.current = muteGain

        source.connect(processor)
        processor.connect(muteGain)
        muteGain.connect(audioCtx.destination)

        const actualRate = audioCtx.sampleRate || 16000
        const ratio = actualRate / 8000

        processor.onaudioprocess = (e) => {
          if (ws.readyState !== WebSocket.OPEN) return

          const inputData = e.inputBuffer.getChannelData(0)
          const targetLen = Math.floor(inputData.length / ratio)
          const int16 = new Int16Array(targetLen)
          for (let i = 0; i < targetLen; i++) {
            const sampleIdx = Math.min(inputData.length - 1, Math.floor(i * ratio))
            const s = Math.max(-1, Math.min(1, inputData[sampleIdx]))
            int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
          }

          if (ws.readyState === WebSocket.OPEN) {
            ws.send(int16.buffer)
          }
        }

        setIsListening(true)
      } catch (err) {
        startupAborted = true
        cleanupAudio()
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close()
        }
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          throw new Error(
            'Microphone permission denied. Allow microphone access in your browser address bar / site settings and Windows Privacy settings, then try again.'
          )
        }
        if (err instanceof DOMException && err.name === 'NotFoundError') {
          throw new Error('No microphone found. Please connect or enable a microphone and try again.')
        }
        throw err
      }
    },
    [wsUrl, playPCMAudio, stopPlayback, cleanupAudio]
  )

  const endCall = useCallback(() => {
    cleanupAudio()
    if (wsRef.current) {
      wsRef.current.close()
      wsRef.current = null
    }
    setIsConnected(false)
    setIsListening(false)
  }, [cleanupAudio])

  return {
    isConnected,
    isListening,
    startCall,
    endCall,
    audioContextRef,
    analyserRef,
  }
}
