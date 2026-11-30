import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createAudioContext,
  downsampleFloat32ToInt16Pcm,
  getCleanMicStream,
} from '../utils/pcmAudio'

export interface RtcPeerInfo {
  peerId: string
  label: string
  connectedAt: string
  isAi?: boolean
}

export type RtcCallState = 'idle' | 'calling' | 'ringing' | 'connected'
export type AiCallPhase = 'idle' | 'connecting' | 'greeting' | 'listening' | 'thinking' | 'speaking' | 'ended'

export interface RtcChatEntry {
  id: string
  speaker: 'user' | 'assistant'
  text: string
  timestamp: Date
}

export interface IncomingRtcCall {
  from: string
  callerName?: string
  sdp?: RTCSessionDescriptionInit
  isAi?: boolean
  reminderId?: string
  reminderTask?: string
}

const AI_AGENT_PEER_ID = 'hellohelp-ai'
const RTC_ONLINE_KEY = 'hellohelp_rtc_online'
const RTC_AI_CALL_KEY = 'hellohelp_rtc_ai_call'
const RTC_AI_TRANSCRIPT_KEY = 'hellohelp_rtc_ai_transcript'

function loadSavedAiTranscript(): RtcChatEntry[] {
  try {
    if (sessionStorage.getItem(RTC_AI_CALL_KEY) !== 'true') return []
    const raw = sessionStorage.getItem(RTC_AI_TRANSCRIPT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Array<{
      id: string
      speaker: 'user' | 'assistant'
      text: string
      timestamp: string
    }>
    return parsed.map((item) => ({
      ...item,
      timestamp: new Date(item.timestamp),
    }))
  } catch {
    return []
  }
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
}

export function useRtcCall() {
  const [registeredId, setRegisteredId] = useState<string | null>(null)
  const [onlinePeers, setOnlinePeers] = useState<RtcPeerInfo[]>([])
  const [callState, setCallState] = useState<RtcCallState>('idle')
  const [remotePeer, setRemotePeer] = useState<string | null>(null)
  const [incomingCall, setIncomingCall] = useState<IncomingRtcCall | null>(null)
  const [isMuted, setIsMuted] = useState(false)
  const [durationSeconds, setDurationSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const initialAiTranscript = loadSavedAiTranscript()
  const [isAiCall, setIsAiCall] = useState(false)
  const [aiPhase, setAiPhase] = useState<AiCallPhase>('idle')
  const [aiTranscript, setAiTranscript] = useState<RtcChatEntry[]>(initialAiTranscript)

  const wsRef = useRef<WebSocket | null>(null)
  const pcRef = useRef<RTCPeerConnection | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null)
  const remotePeerRef = useRef<string | null>(null)
  const registeredIdRef = useRef<string | null>(null)
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([])
  const timerRef = useRef<number | null>(null)

  // AI voice session refs (used when calling the permanent AI peer hellohelp-ai)
  const aiWsRef = useRef<WebSocket | null>(null)
  const aiCaptureCtxRef = useRef<AudioContext | null>(null)
  const aiPlaybackCtxRef = useRef<AudioContext | null>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const aiProcessorRef = useRef<any>(null)
  const aiSourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const aiAnalyserRef = useRef<AnalyserNode | null>(null)
  const aiMuteGainRef = useRef<GainNode | null>(null)
  const aiNextPlayTimeRef = useRef<number>(0)
  const aiActiveSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set())
  const isMutedRef = useRef<boolean>(false)
  const chatEntryIdRef = useRef<number>(initialAiTranscript.length)
  const aiReconnectRef = useRef<boolean>(false)

  useEffect(() => {
    try {
      if (aiTranscript.length > 0 && sessionStorage.getItem(RTC_AI_CALL_KEY) === 'true') {
        sessionStorage.setItem(RTC_AI_TRANSCRIPT_KEY, JSON.stringify(aiTranscript))
      }
    } catch {
      // ignore storage errors
    }
  }, [aiTranscript])

  // Play an audible phone ringtone while an incoming call is ringing
  useEffect(() => {
    if (callState !== 'ringing' || !incomingCall) return

    let stopped = false
    let ctx: AudioContext | null = null
    let intervalId: number | null = null

    const playRingBurst = () => {
      if (stopped) return
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        if (!AudioCtx) return
        if (!ctx) ctx = new AudioCtx()
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {})
        }

        const now = ctx.currentTime
        // Classic two-pulse phone ring (440Hz + 480Hz)
        ;[0, 0.32].forEach((offset) => {
          if (!ctx) return
          const gain = ctx.createGain()
          gain.gain.setValueAtTime(0.001, now + offset)
          gain.gain.exponentialRampToValueAtTime(0.16, now + offset + 0.02)
          gain.gain.setValueAtTime(0.16, now + offset + 0.22)
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.26)
          gain.connect(ctx.destination)

          ;[440, 480].forEach((freq) => {
            if (!ctx) return
            const osc = ctx.createOscillator()
            osc.type = 'sine'
            osc.frequency.setValueAtTime(freq, now + offset)
            osc.connect(gain)
            osc.start(now + offset)
            osc.stop(now + offset + 0.27)
          })
        })
      } catch {
        // Ignore autoplay restrictions
      }
    }

    playRingBurst()
    intervalId = window.setInterval(playRingBurst, 2200)

    return () => {
      stopped = true
      if (intervalId !== null) window.clearInterval(intervalId)
      if (ctx) {
        ctx.close().catch(() => {})
        ctx = null
      }
    }
  }, [callState, incomingCall])

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    setDurationSeconds(0)
  }, [])

  const startTimer = useCallback(() => {
    stopTimer()
    timerRef.current = window.setInterval(() => {
      setDurationSeconds((s) => s + 1)
    }, 1000)
  }, [stopTimer])

  const stopAiPlayback = useCallback(() => {
    for (const src of aiActiveSourcesRef.current) {
      try {
        src.stop()
      } catch {
        // already stopped
      }
    }
    aiActiveSourcesRef.current.clear()
    aiNextPlayTimeRef.current = 0
  }, [])

  const stopAiVoiceSession = useCallback(() => {
    stopAiPlayback()
    if (aiProcessorRef.current) {
      aiProcessorRef.current.disconnect()
      aiProcessorRef.current = null
    }
    if (aiMuteGainRef.current) {
      aiMuteGainRef.current.disconnect()
      aiMuteGainRef.current = null
    }
    if (aiSourceRef.current) {
      aiSourceRef.current.disconnect()
      aiSourceRef.current = null
    }
    aiAnalyserRef.current = null
    if (aiCaptureCtxRef.current) {
      aiCaptureCtxRef.current.close().catch(() => {})
      aiCaptureCtxRef.current = null
    }
    if (aiPlaybackCtxRef.current) {
      aiPlaybackCtxRef.current.close().catch(() => {})
      aiPlaybackCtxRef.current = null
    }
    if (aiWsRef.current) {
      const sock = aiWsRef.current
      aiWsRef.current = null
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
        sock.close()
      }
    }
    setIsAiCall(false)
    setAiPhase('idle')
  }, [stopAiPlayback])

  const playAiPcm = useCallback((data: ArrayBuffer) => {
    try {
      const ctx = aiPlaybackCtxRef.current || createAudioContext(8000)
      aiPlaybackCtxRef.current = ctx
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

      const startAt = Math.max(ctx.currentTime + 0.02, aiNextPlayTimeRef.current)
      aiNextPlayTimeRef.current = startAt + audioBuffer.duration

      aiActiveSourcesRef.current.add(source)
      source.onended = () => {
        aiActiveSourcesRef.current.delete(source)
      }
      source.start(startAt)
    } catch (err) {
      console.error('Error playing AI PCM audio:', err)
    }
  }, [])

  const cleanupPeerConnection = useCallback(() => {
    stopTimer()
    stopAiVoiceSession()
    pendingCandidatesRef.current = []
    if (pcRef.current) {
      pcRef.current.onicecandidate = null
      pcRef.current.ontrack = null
      pcRef.current.onconnectionstatechange = null
      pcRef.current.close()
      pcRef.current = null
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop())
      localStreamRef.current = null
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null
    }
    remotePeerRef.current = null
    isMutedRef.current = false
    setRemotePeer(null)
    setIncomingCall(null)
    setIsMuted(false)
    setCallState('idle')
  }, [stopAiVoiceSession, stopTimer])

  const startAiVoiceSession = useCallback(async (callerId: string, reminderTask?: string) => {
    const isReconnect = aiReconnectRef.current
    aiReconnectRef.current = false
    setIsAiCall(true)
    setAiPhase('connecting')
    if (!isReconnect) {
      sessionStorage.removeItem(RTC_AI_TRANSCRIPT_KEY)
      setAiTranscript([])
    }

    const stream = localStreamRef.current || (await getCleanMicStream())
    localStreamRef.current = stream

    if (!aiPlaybackCtxRef.current) {
      aiPlaybackCtxRef.current = createAudioContext(8000)
    }
    if (aiPlaybackCtxRef.current.state === 'suspended') {
      await aiPlaybackCtxRef.current.resume().catch(() => {})
    }
    aiNextPlayTimeRef.current = 0

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const reminderParam = reminderTask ? `&reminderTask=${encodeURIComponent(reminderTask)}` : ''
    const voiceUrl = `${wsProtocol}//${window.location.host}/ws/voice?phone=${encodeURIComponent(callerId)}&channel=webrtc${isReconnect ? '&reconnect=1' : ''}${reminderParam}`
    const voiceWs = new WebSocket(voiceUrl)
    aiWsRef.current = voiceWs
    voiceWs.binaryType = 'arraybuffer'

    voiceWs.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        playAiPcm(event.data)
        return
      }
      try {
        const msg = JSON.parse(event.data as string) as Record<string, unknown>
        if (msg.type === 'barge_in') {
          stopAiPlayback()
        } else if (msg.type === 'state') {
          setAiPhase(msg.state as AiCallPhase)
        } else if (msg.type === 'transcript') {
          const text = String(msg.text ?? '').trim()
          const speaker = msg.speaker === 'user' ? 'user' : 'assistant'
          if (text) {
            setAiTranscript((prev) => [
              ...prev,
              {
                id: String(++chatEntryIdRef.current),
                speaker,
                text,
                timestamp: new Date(),
              },
            ])
          }
        } else if (msg.type === 'error') {
          setError(String(msg.message || 'AI voice error'))
        } else if (msg.type === 'end') {
          sessionStorage.removeItem(RTC_AI_CALL_KEY)
          sessionStorage.removeItem(RTC_AI_TRANSCRIPT_KEY)
          cleanupPeerConnection()
        }
      } catch {
        // ignore malformed message
      }
    }

    voiceWs.onclose = (event) => {
      if (event.reason === 'Server shutting down') {
        sessionStorage.removeItem(RTC_AI_CALL_KEY)
        sessionStorage.removeItem(RTC_AI_TRANSCRIPT_KEY)
      }
      if (aiWsRef.current === voiceWs) {
        cleanupPeerConnection()
      }
    }

    voiceWs.onerror = () => {
      setError('Could not connect audio stream to HelloHelp AI Agent.')
      cleanupPeerConnection()
    }

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(new Error('AI Agent voice connection timed out.'))
      }, 10000)
      voiceWs.addEventListener('open', () => { window.clearTimeout(timer); resolve() }, { once: true })
      voiceWs.addEventListener('error', () => { window.clearTimeout(timer); reject(new Error('AI Agent voice connection failed.')) }, { once: true })
    })

    const captureCtx = createAudioContext(16000)
    aiCaptureCtxRef.current = captureCtx
    if (captureCtx.state === 'suspended') {
      await captureCtx.resume().catch(() => {})
    }

    if (captureCtx.state === 'suspended' || aiPlaybackCtxRef.current?.state === 'suspended') {
      const resumeOnGesture = () => {
        aiCaptureCtxRef.current?.resume().catch(() => {})
        aiPlaybackCtxRef.current?.resume().catch(() => {})
        window.removeEventListener('pointerdown', resumeOnGesture)
        window.removeEventListener('keydown', resumeOnGesture)
      }
      window.addEventListener('pointerdown', resumeOnGesture, { once: true })
      window.addEventListener('keydown', resumeOnGesture, { once: true })
    }

    const analyser = captureCtx.createAnalyser()
    analyser.fftSize = 256
    aiAnalyserRef.current = analyser

    const source = captureCtx.createMediaStreamSource(stream)
    aiSourceRef.current = source
    source.connect(analyser)
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    const processor = captureCtx.createScriptProcessor(4096, 1, 1)
    aiProcessorRef.current = processor

    const muteGain = captureCtx.createGain()
    muteGain.gain.value = 0
    aiMuteGainRef.current = muteGain

    source.connect(processor)
    processor.connect(muteGain)
    muteGain.connect(captureCtx.destination)

    const actualRate = captureCtx.sampleRate || 16000
    processor.onaudioprocess = (e) => {
      if (voiceWs.readyState !== WebSocket.OPEN || isMutedRef.current) return
      const inputData = e.inputBuffer.getChannelData(0)
      const int16 = downsampleFloat32ToInt16Pcm(inputData, actualRate, 8000)
      voiceWs.send(int16.buffer)
    }

    setCallState('connected')
    startTimer()
  }, [cleanupPeerConnection, playAiPcm, startTimer, stopAiPlayback])

  const sendSignal = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error('Not connected to WebRTC signaling server.')
    }
    ws.send(JSON.stringify(payload))
  }, [])

  const getMicStream = useCallback(async (): Promise<MediaStream> => {
    return getCleanMicStream()
  }, [])

  const createPeerConnection = useCallback(
    async (targetPeerId: string) => {
      const stream = await getMicStream()
      localStreamRef.current = stream

      const pc = new RTCPeerConnection(RTC_CONFIG)
      pcRef.current = pc
      remotePeerRef.current = targetPeerId
      setRemotePeer(targetPeerId)

      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream)
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && remotePeerRef.current) {
          try {
            sendSignal({
              type: 'ice_candidate',
              to: remotePeerRef.current,
              candidate: event.candidate.toJSON(),
            })
          } catch {
            // signaling socket already closed
          }
        }
      }

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams
        if (remoteAudioRef.current && remoteStream) {
          remoteAudioRef.current.srcObject = remoteStream
          remoteAudioRef.current.play().catch(() => { /* user already clicked */ })
        }
      }

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setCallState('connected')
          startTimer()
        } else if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'closed'
        ) {
          cleanupPeerConnection()
        }
      }

      return pc
    },
    [cleanupPeerConnection, getMicStream, sendSignal, startTimer]
  )

  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queued = [...pendingCandidatesRef.current]
    pendingCandidatesRef.current = []
    for (const candidate of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {})
    }
  }, [])

  const connect = useCallback(
    (peerId: string) => {
      const trimmed = peerId.trim()
      if (!trimmed) {
        setError('Enter your phone number or peer name first.')
        return
      }
      setError(null)
      cleanupPeerConnection()
      if (wsRef.current) {
        wsRef.current.onclose = null
        wsRef.current.close(1000, 'Reconnecting')
        wsRef.current = null
      }

      sessionStorage.setItem(RTC_ONLINE_KEY, 'true')
      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const wsUrl = `${wsProtocol}//${window.location.host}/ws/rtc?peerId=${encodeURIComponent(trimmed)}`
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>
          const type = msg.type as string

          if (type === 'registered') {
            const id = msg.peerId as string
            registeredIdRef.current = id
            setRegisteredId(id)
          } else if (type === 'peers') {
            setOnlinePeers((msg.peers as RtcPeerInfo[]) || [])
          } else if (type === 'ai_call_accepted') {
            const callerId = registeredIdRef.current || 'webrtc-caller'
            const reminderTask = typeof msg.reminderTask === 'string' ? msg.reminderTask : undefined
            sessionStorage.setItem(RTC_AI_CALL_KEY, 'true')
            await startAiVoiceSession(callerId, reminderTask)
          } else if (type === 'incoming_call' || type === 'call_offer') {
            const from = msg.from as string
            const sdp = msg.sdp as RTCSessionDescriptionInit | undefined
            const isAi = Boolean(msg.isAi) || from === AI_AGENT_PEER_ID
            const reminderId = typeof msg.reminderId === 'string' ? msg.reminderId : undefined
            const reminderTask = typeof msg.reminderTask === 'string' ? msg.reminderTask : undefined
            if (pcRef.current || aiWsRef.current) {
              sendSignal({
                type: isAi ? 'ai_reminder_reject' : 'call_reject',
                to: from,
                reason: 'Busy on another call',
                ...(reminderId ? { reminderId } : {}),
              })
              return
            }
            if (isAi) {
              window.dispatchEvent(
                new CustomEvent('hellohelp:notification', {
                  detail: {
                    id: `call-${reminderId || Date.now()}`,
                    title: 'AI Reminder Call',
                    task: reminderTask || 'Reminder Call',
                    message: 'Incoming WebRTC call from HelloHelp AI Agent',
                    type: 'call',
                    receivedAt: new Date().toISOString(),
                  },
                })
              )
            }
            setIncomingCall({
              from,
              callerName: typeof msg.callerName === 'string' ? msg.callerName : undefined,
              sdp,
              isAi,
              reminderId,
              reminderTask,
            })
            setRemotePeer(from)
            setCallState('ringing')
          } else if (type === 'call_answer') {
            const pc = pcRef.current
            if (!pc) return
            const sdp = msg.sdp as RTCSessionDescriptionInit
            await pc.setRemoteDescription(new RTCSessionDescription(sdp))
            await flushPendingCandidates(pc)
            setCallState('connected')
            startTimer()
          } else if (type === 'ice_candidate') {
            const candidate = msg.candidate as RTCIceCandidateInit | undefined
            if (!candidate) return
            const pc = pcRef.current
            if (pc && pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {})
            } else {
              pendingCandidatesRef.current.push(candidate)
            }
          } else if (type === 'call_reject') {
            setError(
              typeof msg.reason === 'string' ? `Call declined: ${msg.reason}` : 'Call was declined.'
            )
            cleanupPeerConnection()
          } else if (type === 'call_hangup') {
            cleanupPeerConnection()
          } else if (type === 'peer_offline' || type === 'error') {
            setError(typeof msg.message === 'string' ? msg.message : 'Signaling error')
            if (type === 'peer_offline') cleanupPeerConnection()
          }
        } catch (err) {
          console.error('RTC signaling message error:', err)
        }
      }

      ws.onclose = (event) => {
        if (event.reason === 'Server shutting down') {
          sessionStorage.removeItem(RTC_ONLINE_KEY)
          sessionStorage.removeItem(RTC_AI_CALL_KEY)
          sessionStorage.removeItem(RTC_AI_TRANSCRIPT_KEY)
        }
        if (wsRef.current === ws) {
          wsRef.current = null
        }
        registeredIdRef.current = null
        setRegisteredId(null)
        setOnlinePeers([])
        cleanupPeerConnection()
      }

      ws.onerror = () => {
        setError('Could not connect to WebRTC signaling server.')
      }
    },
    [cleanupPeerConnection, flushPendingCandidates, sendSignal, startTimer]
  )

  const teardown = useCallback(() => {
    cleanupPeerConnection()
    if (wsRef.current) {
      const sock = wsRef.current
      wsRef.current = null
      sock.onclose = null
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
        sock.close(1000, 'User went offline')
      }
    }
    registeredIdRef.current = null
    setRegisteredId(null)
    setOnlinePeers([])
  }, [cleanupPeerConnection])

  const disconnect = useCallback(() => {
    sessionStorage.removeItem(RTC_ONLINE_KEY)
    sessionStorage.removeItem(RTC_AI_CALL_KEY)
    sessionStorage.removeItem(RTC_AI_TRANSCRIPT_KEY)
    teardown()
  }, [teardown])

  const startCall = useCallback(
    async (targetPeerId: string, callerName?: string, isReconnect = false) => {
      setError(null)
      const target = targetPeerId.trim()
      if (!target) {
        setError('Enter the target mobile number or peer ID to call.')
        return
      }
      try {
        setCallState('calling')
        if (target.toLowerCase() === AI_AGENT_PEER_ID) {
          aiReconnectRef.current = isReconnect
          sessionStorage.setItem(RTC_AI_CALL_KEY, 'true')
          const stream = await getMicStream()
          localStreamRef.current = stream
          remotePeerRef.current = AI_AGENT_PEER_ID
          setRemotePeer(AI_AGENT_PEER_ID)
          sendSignal({
            type: 'call_offer',
            to: AI_AGENT_PEER_ID,
            ...(callerName ? { callerName } : {}),
          })
          return
        }

        const pc = await createPeerConnection(target)
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        sendSignal({
          type: 'call_offer',
          to: target,
          sdp: offer,
          ...(callerName ? { callerName } : {}),
        })
      } catch (err) {
        cleanupPeerConnection()
        setError(err instanceof Error ? err.message : 'Failed to start WebRTC call')
      }
    },
    [cleanupPeerConnection, createPeerConnection, getMicStream, sendSignal]
  )

  const acceptCall = useCallback(async () => {
    if (!incomingCall) return
    setError(null)
    try {
      if (incomingCall.isAi || incomingCall.from === AI_AGENT_PEER_ID) {
        setCallState('calling')
        setIncomingCall(null)
        const stream = await getMicStream()
        localStreamRef.current = stream
        remotePeerRef.current = AI_AGENT_PEER_ID
        setRemotePeer(AI_AGENT_PEER_ID)
        sendSignal({
          type: 'ai_reminder_accept',
          to: AI_AGENT_PEER_ID,
          ...(incomingCall.reminderId ? { reminderId: incomingCall.reminderId } : {}),
        })
        return
      }
      if (!incomingCall.sdp) {
        throw new Error('Missing WebRTC SDP offer')
      }
      const pc = await createPeerConnection(incomingCall.from)
      await pc.setRemoteDescription(new RTCSessionDescription(incomingCall.sdp))
      await flushPendingCandidates(pc)
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      sendSignal({
        type: 'call_answer',
        to: incomingCall.from,
        sdp: answer,
      })
      setIncomingCall(null)
      setCallState('connected')
      startTimer()
    } catch (err) {
      cleanupPeerConnection()
      setError(err instanceof Error ? err.message : 'Failed to accept WebRTC call')
    }
  }, [cleanupPeerConnection, createPeerConnection, flushPendingCandidates, getMicStream, incomingCall, sendSignal, startTimer])

  const rejectCall = useCallback(() => {
    if (!incomingCall) return
    try {
      if (incomingCall.isAi || incomingCall.from === AI_AGENT_PEER_ID) {
        sendSignal({
          type: 'ai_reminder_reject',
          to: AI_AGENT_PEER_ID,
          ...(incomingCall.reminderId ? { reminderId: incomingCall.reminderId } : {}),
        })
      } else {
        sendSignal({ type: 'call_reject', to: incomingCall.from, reason: 'Declined' })
      }
    } catch {
      // ignore
    }
    cleanupPeerConnection()
  }, [cleanupPeerConnection, incomingCall, sendSignal])

  const hangup = useCallback(() => {
    sessionStorage.removeItem(RTC_AI_CALL_KEY)
    sessionStorage.removeItem(RTC_AI_TRANSCRIPT_KEY)
    const target = remotePeerRef.current || incomingCall?.from
    if (target) {
      try {
        sendSignal({ type: 'call_hangup', to: target })
      } catch {
        // ignore
      }
    }
    cleanupPeerConnection()
  }, [cleanupPeerConnection, incomingCall, sendSignal])

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current
    if (!stream) return
    const nextMuted = !isMuted
    isMutedRef.current = nextMuted
    for (const track of stream.getAudioTracks()) {
      track.enabled = !nextMuted
    }
    setIsMuted(nextMuted)
  }, [isMuted])

  useEffect(() => {
    return () => {
      teardown()
    }
  }, [teardown])

  return {
    registeredId,
    onlinePeers,
    callState,
    remotePeer,
    incomingCall,
    isMuted,
    durationSeconds,
    error,
    isAiCall,
    aiPhase,
    aiTranscript,
    aiAnalyserRef,
    remoteAudioRef,
    setError,
    connect,
    disconnect,
    startCall,
    acceptCall,
    rejectCall,
    hangup,
    toggleMute,
  }
}
