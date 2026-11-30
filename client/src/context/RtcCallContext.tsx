import React, { createContext, useContext, useEffect, useRef } from 'react'
import { useRtcCall } from '../hooks/useRtcCall'

type RtcCallContextValue = ReturnType<typeof useRtcCall>

const RtcCallContext = createContext<RtcCallContextValue | null>(null)

export const RtcCallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const rtc = useRtcCall()
  const autoConnectedRef = useRef(false)
  const autoAiResumedRef = useRef(false)

  // Auto-reconnect WebRTC signaling on page refresh if user was previously online
  useEffect(() => {
    if (autoConnectedRef.current) return
    if (sessionStorage.getItem('hellohelp_rtc_online') === 'true') {
      const savedId = (sessionStorage.getItem('hellohelp_rtc_id') || '+919876543210').trim()
      if (savedId) {
        autoConnectedRef.current = true
        rtc.connect(savedId)
      }
    }
  }, [rtc])

  // Auto-resume AI call on page refresh if user was in an active AI call
  useEffect(() => {
    if (!rtc.registeredId || autoAiResumedRef.current) return
    if (sessionStorage.getItem('hellohelp_rtc_ai_call') === 'true' && rtc.callState === 'idle') {
      autoAiResumedRef.current = true
      rtc.startCall('hellohelp-ai', rtc.registeredId, true)
    }
  }, [rtc])

  return <RtcCallContext.Provider value={rtc}>{children}</RtcCallContext.Provider>
}

export function useSharedRtcCall(): RtcCallContextValue {
  const ctx = useContext(RtcCallContext)
  if (!ctx) {
    throw new Error('useSharedRtcCall must be used inside RtcCallProvider')
  }
  return ctx
}
