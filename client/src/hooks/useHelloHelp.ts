import { useState, useCallback, useRef, useEffect } from 'react'

export type CallPhase = 'idle' | 'connecting' | 'greeting' | 'listening' | 'thinking' | 'speaking' | 'ended'

const DEMO_TRANSCRIPT_KEY = 'hellohelp_demo_transcript'
const DEMO_ACTIVE_KEY = 'hellohelp_demo_active'

export interface TranscriptEntry {
  id: string
  speaker: 'user' | 'assistant'
  text: string
  timestamp: Date
  isFinal: boolean
}

function loadSavedTranscript(): TranscriptEntry[] {
  try {
    if (sessionStorage.getItem(DEMO_ACTIVE_KEY) !== 'true') return []
    const raw = sessionStorage.getItem(DEMO_TRANSCRIPT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Array<{
      id: string
      speaker: 'user' | 'assistant'
      text: string
      timestamp: string
      isFinal: boolean
    }>
    return parsed.map((item) => ({
      ...item,
      timestamp: new Date(item.timestamp),
    }))
  } catch {
    return []
  }
}

interface HelloHelpState {
  phase: CallPhase
  transcript: TranscriptEntry[]
  error: string | null
  isConnected: boolean
}

interface HelloHelpControls {
  phase: CallPhase
  transcript: TranscriptEntry[]
  error: string | null
  isConnected: boolean
  startCall: (preserveTranscript?: boolean) => void
  endCall: () => void
  failCall: (message: string) => void
  handleWsMessage: (event: MessageEvent) => void
}

export function useHelloHelp(): HelloHelpControls {
  const initialTranscript = loadSavedTranscript()
  const [state, setState] = useState<HelloHelpState>({
    phase: 'idle',
    transcript: initialTranscript,
    error: null,
    isConnected: false,
  })

  const entryIdRef = useRef(initialTranscript.length)

  useEffect(() => {
    try {
      if (state.transcript.length > 0 && sessionStorage.getItem(DEMO_ACTIVE_KEY) === 'true') {
        sessionStorage.setItem(DEMO_TRANSCRIPT_KEY, JSON.stringify(state.transcript))
      }
    } catch {
      // ignore storage errors
    }
  }, [state.transcript])

  const handleWsMessage = useCallback((event: MessageEvent) => {
    try {
      const msg = JSON.parse(event.data as string)

      if (msg.type === 'transcript') {
        const { text, isFinal, speaker } = msg as {
          type: 'transcript'
          text: string
          isFinal: boolean
          speaker: 'user' | 'assistant'
        }

        setState((prev) => {
          if (!isFinal) {
            let lastIdx = -1
            for (let i = prev.transcript.length - 1; i >= 0; i--) {
              const e = prev.transcript[i]
              if (e && e.speaker === speaker && !e.isFinal) {
                lastIdx = i
                break
              }
            }
            if (lastIdx >= 0) {
              const updated = [...prev.transcript]
              updated[lastIdx] = { ...updated[lastIdx], text }
              return { ...prev, transcript: updated }
            }
          }

          const newEntry: TranscriptEntry = {
            id: String(++entryIdRef.current),
            speaker,
            text,
            timestamp: new Date(),
            isFinal,
          }
          return { ...prev, transcript: [...prev.transcript, newEntry] }
        })
      } else if (msg.type === 'state') {
        const newPhase = msg.state as CallPhase
        setState((prev) => ({
          ...prev,
          phase: newPhase,
          isConnected: newPhase !== 'ended' && newPhase !== 'idle',
        }))
      } else if (msg.type === 'error') {
        setState((prev) => ({ ...prev, error: String(msg.message || 'Call error') }))
      } else if (msg.type === 'end') {
        setState((prev) => ({ ...prev, phase: 'ended', isConnected: false }))
      }
    } catch (err) {
      console.error('Failed to parse WS message:', err)
    }
  }, [])

  const startCall = useCallback((preserveTranscript = false) => {
    if (!preserveTranscript) {
      sessionStorage.removeItem(DEMO_TRANSCRIPT_KEY)
    }
    setState((prev) => ({
      phase: 'connecting',
      transcript: preserveTranscript ? prev.transcript : [],
      error: null,
      isConnected: false,
    }))
  }, [])

  const endCall = useCallback(() => {
    setState((prev) => ({ ...prev, phase: 'ended', isConnected: false }))
  }, [])

  const failCall = useCallback((message: string) => {
    setState((prev) => ({ ...prev, phase: 'idle', error: message, isConnected: false }))
  }, [])

  return {
    phase: state.phase,
    transcript: state.transcript,
    error: state.error,
    isConnected: state.isConnected,
    startCall,
    endCall,
    failCall,
    handleWsMessage,
  }
}
