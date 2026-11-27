import { useState, useCallback, useRef } from 'react'

export type CallPhase = 'idle' | 'connecting' | 'greeting' | 'listening' | 'thinking' | 'speaking' | 'ended'

export interface TranscriptEntry {
  id: string
  speaker: 'user' | 'assistant'
  text: string
  timestamp: Date
  isFinal: boolean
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
  startCall: () => void
  endCall: () => void
  failCall: (message: string) => void
  handleWsMessage: (event: MessageEvent) => void
}

export function useHelloHelp(): HelloHelpControls {
  const [state, setState] = useState<HelloHelpState>({
    phase: 'idle',
    transcript: [],
    error: null,
    isConnected: false,
  })

  const entryIdRef = useRef(0)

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

  const startCall = useCallback(() => {
    setState({ phase: 'connecting', transcript: [], error: null, isConnected: false })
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
