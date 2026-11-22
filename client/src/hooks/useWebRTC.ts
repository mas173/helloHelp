import { useRef, useCallback, useState } from 'react'

export interface WebRTCState {
  isConnected: boolean
  isListening: boolean
}

export interface WebRTCControls {
  isConnected: boolean
  isListening: boolean
  startCall: (onMessage: (event: MessageEvent) => void) => Promise<void>
  endCall: () => void
  audioContextRef: React.MutableRefObject<AudioContext | null>
  analyserRef: React.MutableRefObject<AnalyserNode | null>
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
  const playbackContextRef = useRef<AudioContext | null>(null)
  const isPlayingRef = useRef(false)

  const playPCMAudio = useCallback((data: ArrayBuffer) => {
    try {
      const ctx = playbackContextRef.current || new AudioContext({ sampleRate: 8000 })
      playbackContextRef.current = ctx

      const int16 = new Int16Array(data)
      const float32 = new Float32Array(int16.length)
      for (let i = 0; i < int16.length; i++) {
        float32[i] = int16[i] / 32768.0
      }

      const audioBuffer = ctx.createBuffer(1, float32.length, 8000)
      audioBuffer.copyToChannel(float32, 0)

      const source = ctx.createBufferSource()
      source.buffer = audioBuffer
      source.connect(ctx.destination)
      isPlayingRef.current = true
      source.onended = () => { isPlayingRef.current = false }
      source.start()
    } catch (err) {
      console.error('Error playing PCM audio:', err)
    }
  }, [])

  const startCall = useCallback(async (onMessage: (event: MessageEvent) => void) => {
    // Open WebSocket
    const ws = new WebSocket(wsUrl)
    wsRef.current = ws
    ws.binaryType = 'arraybuffer'

    ws.onopen = () => setIsConnected(true)
    ws.onclose = () => { setIsConnected(false); setIsListening(false) }
    ws.onerror = (err) => console.error('WebSocket error:', err)

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        // TTS audio from server
        playPCMAudio(event.data)
      } else {
        // JSON control/state messages
        onMessage(event)
      }
    }

    // Wait for WS to open
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true })
      ws.addEventListener('error', () => reject(new Error('WebSocket connection failed')), { once: true })
    })

    // Get microphone
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        sampleRate: 16000,
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true
      }
    })
    streamRef.current = stream

    // Create AudioContext at 16kHz
    const audioCtx = new AudioContext({ sampleRate: 16000 })
    audioContextRef.current = audioCtx

    // Create analyser for waveform visualization
    const analyser = audioCtx.createAnalyser()
    analyser.fftSize = 256
    analyserRef.current = analyser

    const source = audioCtx.createMediaStreamSource(stream)
    sourceRef.current = source
    source.connect(analyser)

    // ScriptProcessorNode to get PCM data
    const bufferSize = 4096
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    const processor = audioCtx.createScriptProcessor(bufferSize, 1, 1)
    processorRef.current = processor

    source.connect(processor)
    processor.connect(audioCtx.destination)

    processor.onaudioprocess = (e) => {
      if (ws.readyState !== WebSocket.OPEN) return

      const inputData = e.inputBuffer.getChannelData(0)

      // Downsample from 16kHz to 8kHz (take every other sample)
      const downsampled = new Float32Array(Math.floor(inputData.length / 2))
      for (let i = 0; i < downsampled.length; i++) {
        downsampled[i] = inputData[i * 2]
      }

      // Convert Float32 to Int16 PCM
      const int16 = new Int16Array(downsampled.length)
      for (let i = 0; i < downsampled.length; i++) {
        const s = Math.max(-1, Math.min(1, downsampled[i]))
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF
      }

      // Send raw PCM as ArrayBuffer
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(int16.buffer)
      }
    }

    setIsListening(true)
  }, [wsUrl, playPCMAudio])

  const endCall = useCallback(() => {
    // Stop processor
    if (processorRef.current) {
      processorRef.current.disconnect()
      processorRef.current = null
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect()
      sourceRef.current = null
    }
    if (audioContextRef.current) {
      audioContextRef.current.close()
      audioContextRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop())
      streamRef.current = null
    }
    if (playbackContextRef.current) {
      playbackContextRef.current.close()
      playbackContextRef.current = null
    }
    if (wsRef.current) {
      wsRef.current.close()
      wsRef.current = null
    }
    setIsConnected(false)
    setIsListening(false)
  }, [])

  return {
    isConnected,
    isListening,
    startCall,
    endCall,
    audioContextRef,
    analyserRef
  }
}
