import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useSharedRtcCall } from '../context/RtcCallContext'

export const GlobalIncomingCallBanner: React.FC = () => {
  const { incomingCall, callState, acceptCall, rejectCall } = useSharedRtcCall()
  const navigate = useNavigate()
  const location = useLocation()

  if (!incomingCall || callState !== 'ringing') return null

  const handleAccept = async () => {
    await acceptCall()
    if (location.pathname !== '/webrtc') {
      navigate('/webrtc')
    }
  }

  return (
    <div
      role="alertdialog"
      aria-label="Incoming WebRTC Call"
      style={{
        background: 'var(--color-primary-soft)',
        borderBottom: '2px solid var(--color-primary)',
        padding: 'var(--space-3) var(--space-4)',
      }}
    >
      <div
        className="hh-container"
        style={{
          padding: 0,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 'var(--space-4)',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-primary-text)' }}>
            📞 Incoming WebRTC Call
          </div>
          <div style={{ fontSize: 'var(--text-lg)', fontWeight: 800, color: 'var(--color-text)' }}>
            {incomingCall.callerName || incomingCall.from}
            <span className="hh-muted hh-mono" style={{ fontSize: 'var(--text-xs)', fontWeight: 500, marginLeft: 8 }}>
              ({incomingCall.from})
            </span>
          </div>
          {incomingCall.reminderTask && (
            <div style={{ marginTop: 2, fontWeight: 600, color: 'var(--color-text)', fontSize: 'var(--text-sm)' }}>
              ⏰ Reminder: {incomingCall.reminderTask}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button type="button" className="hh-btn hh-btn-success" onClick={handleAccept}>
            Accept Call
          </button>
          <button type="button" className="hh-btn hh-btn-danger" onClick={rejectCall}>
            Reject
          </button>
        </div>
      </div>
    </div>
  )
}
