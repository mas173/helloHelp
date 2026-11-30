import React, { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useRtcCall, type AiCallPhase } from '../hooks/useRtcCall'
import { Transcript } from '../components/Transcript'
import WaveAnimation from '../components/WaveAnimation'

const AI_AGENT_ID = 'hellohelp-ai'

const AI_PHASE_META: Record<AiCallPhase, { label: string; badgeClass: string }> = {
  idle: { label: 'तैयार है • Ready', badgeClass: 'hh-badge hh-badge-neutral' },
  connecting: { label: 'जोड़ रहे हैं... • Connecting', badgeClass: 'hh-badge hh-badge-warning' },
  greeting: { label: 'नमस्ते! • Greeting', badgeClass: 'hh-badge hh-badge-info' },
  listening: { label: 'सुन रहा हूँ... बोलिए • Listening', badgeClass: 'hh-badge hh-badge-info' },
  thinking: { label: 'सोच रहा हूँ... • Thinking', badgeClass: 'hh-badge hh-badge-warning' },
  speaking: { label: 'बोल रहा हूँ... • AI Speaking', badgeClass: 'hh-badge hh-badge-brand' },
  ended: { label: 'कॉल समाप्त • Call Ended', badgeClass: 'hh-badge hh-badge-neutral' },
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export const WebRtcCall: React.FC = () => {
  const [searchParams] = useSearchParams()
  const [myId, setMyId] = useState(() => sessionStorage.getItem('hellohelp_rtc_id') || '+919876543210')
  const [targetId, setTargetId] = useState(() => searchParams.get('to') || AI_AGENT_ID)

  const {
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
  } = useRtcCall()

  const autoConnectedRef = useRef(false)
  const autoAiResumedRef = useRef(false)

  useEffect(() => {
    const prefill = searchParams.get('to')
    if (prefill) setTargetId(prefill)
  }, [searchParams])

  // Auto-reconnect signaling on page refresh if user was previously online
  useEffect(() => {
    if (autoConnectedRef.current) return
    if (sessionStorage.getItem('hellohelp_rtc_online') === 'true') {
      const savedId = (sessionStorage.getItem('hellohelp_rtc_id') || myId).trim()
      if (savedId) {
        autoConnectedRef.current = true
        connect(savedId)
      }
    }
  }, [connect, myId])

  // Auto-resume AI call on page refresh if user was in an active AI call
  useEffect(() => {
    if (!registeredId || autoAiResumedRef.current) return
    if (sessionStorage.getItem('hellohelp_rtc_ai_call') === 'true' && callState === 'idle') {
      autoAiResumedRef.current = true
      startCall(AI_AGENT_ID, registeredId, true)
    }
  }, [callState, registeredId, startCall])

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault()
    if (!myId.trim()) return
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
    sessionStorage.setItem('hellohelp_rtc_id', myId.trim())
    window.dispatchEvent(new Event('hellohelp:caller-updated'))
    connect(myId.trim())
  }

  const handleDial = (e: React.FormEvent) => {
    e.preventDefault()
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
    startCall(targetId, registeredId || myId)
  }

  const otherPeers = onlinePeers.filter((p) => p.peerId !== registeredId)

  return (
    <main className="hh-container">
      <div className="hh-admin-header">
        <div>
          <h1 className="hh-page-title">WebRTC Voice Calling (No Telephony KYC Required)</h1>
          <p className="hh-page-subtitle">
            Direct browser-to-browser WebRTC audio calls between two tabs or devices using phone numbers as peer IDs.
          </p>
        </div>
        <span className={registeredId ? 'hh-badge hh-badge-success' : 'hh-badge hh-badge-neutral'}>
          ● {registeredId ? `Online as ${registeredId}` : 'Offline'}
        </span>
      </div>

      <div className="hh-banner hh-banner-warning" style={{ marginBottom: 'var(--space-5)' }}>
        <div>
          <strong>Note on PSTN vs WebRTC:</strong> Browser WebRTC connects internet-connected devices/tabs over{' '}
          <code>RTCPeerConnection</code> (no Exotel KYC needed). Calling regular cellular SIM numbers over PSTN still requires Exotel KYC completion.
        </div>
      </div>

      {error && (
        <div className="hh-banner hh-banner-danger" role="alert" style={{ marginBottom: 'var(--space-5)' }}>
          <span>{error}</span>
          <button
            type="button"
            className="hh-btn hh-btn-secondary"
            style={{ minHeight: 30, padding: '2px 10px' }}
            onClick={() => setError(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Incoming Call Modal/Banner */}
      {incomingCall && callState === 'ringing' && (
        <section
          className="hh-card hh-card-pad"
          role="alertdialog"
          aria-label="Incoming WebRTC Call"
          style={{
            marginBottom: 'var(--space-5)',
            border: '2px solid var(--color-primary)',
            background: 'var(--color-primary-soft)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-primary-text)' }}>
                Incoming WebRTC Call
              </div>
              <div style={{ fontSize: 'var(--text-xl)', fontWeight: 800, color: 'var(--color-text)', marginTop: 2 }}>
                {incomingCall.callerName || incomingCall.from}
              </div>
              <div className="hh-muted">Peer ID: <span className="hh-mono">{incomingCall.from}</span></div>
              {incomingCall.reminderTask && (
                <div style={{ marginTop: 6, fontWeight: 600, color: 'var(--color-text)' }}>
                  ⏰ Reminder: {incomingCall.reminderTask}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
              <button type="button" className="hh-btn hh-btn-primary" style={{ background: 'var(--color-success)' }} onClick={acceptCall}>
                Answer Call
              </button>
              <button type="button" className="hh-btn hh-btn-danger-ghost" style={{ background: '#fff' }} onClick={rejectCall}>
                Decline
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="hh-demo-grid">
        {/* Left: Registration + Dialer */}
        <section className="hh-card hh-card-pad">
          <h2 className="hh-section-title" style={{ marginBottom: 'var(--space-4)' }}>
            1. Register Your Device / Number
          </h2>

          <form onSubmit={handleRegister} style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-6)', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px' }}>
              <label htmlFor="rtc-my-id" className="hh-label">Your Phone / Peer ID</label>
              <input
                id="rtc-my-id"
                className="hh-input hh-mono"
                value={myId}
                onChange={(e) => setMyId(e.target.value)}
                placeholder="e.g. +919876543210 or caregiver"
                disabled={Boolean(registeredId)}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 'var(--space-2)' }}>
              {!registeredId ? (
                <button key="go-online" type="submit" className="hh-btn hh-btn-primary">
                  Go Online
                </button>
              ) : (
                <button
                  key="go-offline"
                  type="button"
                  className="hh-btn hh-btn-secondary"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    disconnect()
                  }}
                >
                  Go Offline
                </button>
              )}
            </div>
          </form>

          <h2 className="hh-section-title" style={{ marginBottom: 'var(--space-4)' }}>
            2. Call Another Online Peer
          </h2>

          <form onSubmit={handleDial} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            <div>
              <label htmlFor="rtc-target-id" className="hh-label">Target Phone / Peer ID</label>
              <input
                id="rtc-target-id"
                className="hh-input hh-mono"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder="e.g. +919811122233 or elderly-1"
                disabled={!registeredId || callState !== 'idle'}
              />
            </div>

            {callState === 'idle' ? (
              <button
                type="submit"
                className="hh-btn hh-btn-primary"
                disabled={!registeredId || !targetId.trim()}
              >
                Call via WebRTC
              </button>
            ) : (
              <div
                style={{
                  padding: 'var(--space-4)',
                  borderRadius: 'var(--radius-lg)',
                  background: 'var(--color-bg)',
                  border: '1px solid var(--color-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--space-3)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 'var(--text-base)' }}>
                      {callState === 'calling' ? 'Calling' : callState === 'connected' ? 'Connected' : 'Ringing'} ·{' '}
                      <span className="hh-mono">{remotePeer}</span>
                    </div>
                    <div className="hh-muted" style={{ fontSize: 'var(--text-xs)' }}>
                      {callState === 'connected' ? `Duration: ${formatDuration(durationSeconds)}` : 'Waiting for answer...'}
                    </div>
                  </div>
                  <span className={callState === 'connected' ? 'hh-badge hh-badge-success' : 'hh-badge hh-badge-warning'}>
                    {callState}
                  </span>
                </div>

                {isAiCall && (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--space-2)', paddingTop: 'var(--space-2)' }}>
                    <span className={AI_PHASE_META[aiPhase].badgeClass} style={{ fontSize: 'var(--text-sm)', padding: '6px 14px' }}>
                      ● {AI_PHASE_META[aiPhase].label}
                    </span>
                    <WaveAnimation
                      isActive={aiPhase === 'listening' || aiPhase === 'speaking' || aiPhase === 'greeting'}
                      color={aiPhase === 'speaking' ? '#ea580c' : '#0284c7'}
                      analyserNode={aiPhase === 'listening' ? aiAnalyserRef.current || undefined : undefined}
                    />
                  </div>
                )}

                <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                  {callState === 'connected' && (
                    <button type="button" className="hh-btn hh-btn-secondary" onClick={toggleMute}>
                      {isMuted ? 'Unmute Mic' : 'Mute Mic'}
                    </button>
                  )}
                  <button type="button" className="hh-btn hh-btn-danger-ghost" onClick={hangup}>
                    End Call
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Remote WebRTC Audio Element */}
          <audio ref={remoteAudioRef} autoPlay playsInline />
        </section>

        {/* Right: Online Peers Directory & Live AI Conversation */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
          {isAiCall && (
            <section className="hh-card hh-card-pad" aria-label="AI Call Live Conversation">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-3)' }}>
                <div>
                  <h2 className="hh-section-title">HelloHelp AI Conversation</h2>
                  <p className="hh-muted" style={{ margin: '2px 0 0 0' }}>
                    {AI_PHASE_META[aiPhase].label}
                  </p>
                </div>
                <span className={AI_PHASE_META[aiPhase].badgeClass}>
                  ● {AI_PHASE_META[aiPhase].label}
                </span>
              </div>
              <Transcript
                entries={aiTranscript.map((e) => ({
                  ...e,
                  isFinal: true,
                }))}
              />
            </section>
          )}

          <section className="hh-card hh-card-pad">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-4)' }}>
              <div>
                <h2 className="hh-section-title">Online WebRTC Peers</h2>
                <p className="hh-muted" style={{ margin: '2px 0 0 0' }}>
                  HelloHelp AI ({AI_AGENT_ID}) is always online — click Call Now anytime
                </p>
              </div>
              <span className="hh-badge hh-badge-info">{otherPeers.length} available</span>
            </div>

            {!registeredId ? (
              <div className="hh-empty">
                Enter your ID on the left and click <strong>Go Online</strong> to call <code>{AI_AGENT_ID}</code> or another peer.
              </div>
            ) : otherPeers.length === 0 ? (
              <div className="hh-empty">
                No peers available right now.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                {otherPeers.map((peer) => (
                  <div
                    key={peer.peerId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: 'var(--space-3) var(--space-4)',
                      borderRadius: 'var(--radius-lg)',
                      border: peer.isAi ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
                      background: peer.isAi ? 'var(--color-primary-soft)' : 'var(--color-bg)',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                        <span className="hh-mono" style={{ fontWeight: 700 }}>{peer.peerId}</span>
                        {peer.isAi && (
                          <span className="hh-badge hh-badge-success">AI Agent · Always Online</span>
                        )}
                      </div>
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
                        {peer.isAi ? peer.label : `Masked: ${peer.label}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="hh-btn hh-btn-primary"
                      disabled={callState !== 'idle'}
                      onClick={() => {
                        setTargetId(peer.peerId)
                        startCall(peer.peerId, registeredId || myId)
                      }}
                    >
                      {peer.isAi ? 'Call AI Agent' : 'Call Now'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="hh-card hh-card-pad">
            <h2 className="hh-section-title" style={{ marginBottom: 'var(--space-2)' }}>
              How to Call the AI Agent or Another Peer
            </h2>
            <ol style={{ margin: 0, paddingLeft: 'var(--space-5)', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', lineHeight: 'var(--leading-relaxed)' }}>
              <li>Enter your number or name and click <strong>Go Online</strong>.</li>
              <li>Click <strong>Call AI Agent</strong> next to <code>{AI_AGENT_ID}</code> to speak with HelloHelp AI anytime, or dial another online peer ID for peer-to-peer WebRTC audio.</li>
            </ol>
          </section>
        </div>
      </div>
    </main>
  )
}

export default WebRtcCall
