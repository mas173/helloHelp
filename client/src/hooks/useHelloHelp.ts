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
  handleWsMessage: (event: MessageEvent) => void
}

export function useHelloHelp(): HelloHelpControls {
  const [state, setState] = useState<HelloHelpState>({
    phase: 'idle',
    transcript: [],
    error: null,
    isConnected: false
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

        setState(prev => {
          // If not final, update the last non-final entry for the same speaker
          if (!isFinal) {
            // findLastIndex needs lib es2023; this loop is the same
            // search and works on the project's current lib.
            let lastIdx = -1
            for (let i = prev.transcript.length - 1; i >= 0; i--) {
              const e = prev.transcript[i]
              if (e && e.speaker === speaker && !e.isFinal) { lastIdx = i; break }
            }
            if (lastIdx >= 0) {
              const updated = [...prev.transcript]
              updated[lastIdx] = { ...updated[lastIdx], text }
              return { ...prev, transcript: updated }
            }
          }

          // Add new entry
          const newEntry: TranscriptEntry = {
            id: String(++entryIdRef.current),
            speaker,
            text,
            timestamp: new Date(),
            isFinal
          }
          return { ...prev, transcript: [...prev.transcript, newEntry] }
        })
      } else if (msg.type === 'state') {
        const newPhase = msg.state as CallPhase
        setState(prev => ({ ...prev, phase: newPhase }))
      } else if (msg.type === 'error') {
        setState(prev => ({ ...prev, error: msg.message as string }))
        // Auto-dismiss error after 5s
        setTimeout(() => setState(p => ({ ...p, error: null })), 5000)
      } else if (msg.type === 'end') {
        setState(prev => ({ ...prev, phase: 'ended', isConnected: false }))
      }
    } catch (err) {
      console.error('Failed to parse WS message:', err)
    }
  }, [])

  const startCall = useCallback(() => {
    setState(prev => ({ ...prev, phase: 'connecting', transcript: [], error: null }))
  }, [])

  const endCall = useCallback(() => {
    setState(prev => ({ ...prev, phase: 'ended', isConnected: false }))
  }, [])

  return {
    phase: state.phase,
    transcript: state.transcript,
    error: state.error,
    isConnected: state.isConnected,
    startCall,
    endCall,
    handleWsMessage
  }
}
