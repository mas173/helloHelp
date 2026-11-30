import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useHelloHelp, type CallPhase } from '../hooks/useHelloHelp'
import { useWebRTC } from '../hooks/useWebRTC'
import CallButton from '../components/CallButton'
import WaveAnimation from '../components/WaveAnimation'
import { Transcript } from '../components/Transcript'

const PHASE_META: Record<CallPhase, { label: string; badgeClass: string }> = {
  idle: { label: 'तैयार है • Ready to Call', badgeClass: 'hh-badge hh-badge-neutral' },
  connecting: { label: 'जोड़ रहे हैं... • Connecting', badgeClass: 'hh-badge hh-badge-warning' },
  greeting: { label: 'नमस्ते! • Greeting', badgeClass: 'hh-badge hh-badge-info' },
  listening: { label: 'सुन रहा हूँ... बोलिए • Listening', badgeClass: 'hh-badge hh-badge-info' },
  thinking: { label: 'सोच रहा हूँ... • Thinking', badgeClass: 'hh-badge hh-badge-warning' },
  speaking: { label: 'बोल रहा हूँ... • Speaking', badgeClass: 'hh-badge hh-badge-brand' },
  ended: { label: 'कॉल समाप्त • Call Ended', badgeClass: 'hh-badge hh-badge-neutral' },
}

const SAMPLE_PROMPTS = [
  {
    category: 'सरकारी योजना • Schemes',
    text: '"वृद्धावस्था पेंशन का स्टेटस कैसे देखूं?"',
  },
  {
    category: 'दवाई रिमाइंडर • Reminder',
    text: '"आज रात 8 बजे दवाई याद दिलाना"',
  },
  {
    category: 'धोखाधड़ी सुरक्षा • Scam Check',
    text: '"बैंक से फोन आया है, कह रहे हैं KYC expire हो गया"',
  },
  {
    category: 'सरल भाषा • Simplify',
    text: '"थोड़ा आसान भाषा में समझाओ"',
  },
]

export const Demo: React.FC = () => {
  const {
    phase,
    transcript,
    error,
    startCall: initHelloHelp,
    endCall: stopHelloHelp,
    failCall,
    handleWsMessage,
  } = useHelloHelp()
  const [demoPhone, setDemoPhone] = useState(
    () => sessionStorage.getItem('hellohelp_demo_phone') || '+919876543210'
  )
  const [missingProviders, setMissingProviders] = useState<string[]>([])
  const autoReconnectedRef = useRef(false)

  useEffect(() => {
    sessionStorage.setItem('hellohelp_demo_phone', demoPhone)
    window.dispatchEvent(new Event('hellohelp:caller-updated'))
  }, [demoPhone])

  useEffect(() => {
    fetch('/health')
      .then((r) => r.json())
      .then((data) => {
        const providers = data.providers as Record<string, boolean> | undefined
        if (providers) {
          setMissingProviders(Object.entries(providers).filter(([, ok]) => !ok).map(([name]) => name))
        }
      })
      .catch(() => { /* health unreachable — banner is best-effort */ })
  }, [])

  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const wsUrl = `${wsProtocol}//${window.location.host}/ws/voice?phone=${encodeURIComponent(demoPhone)}`

  const { startCall: connectWebRTC, endCall: disconnectWebRTC, analyserRef } = useWebRTC(wsUrl)

  const clearDemoSession = useCallback(() => {
    sessionStorage.removeItem('hellohelp_demo_active')
    sessionStorage.removeItem('hellohelp_demo_transcript')
  }, [])

  const onDemoWsMessage = useCallback(
    (event: MessageEvent) => {
      try {
        const parsed = JSON.parse(event.data as string) as { type?: string }
        if (parsed.type === 'end') {
          clearDemoSession()
        }
      } catch {
        // ignore non-JSON
      }
      handleWsMessage(event)
    },
    [clearDemoSession, handleWsMessage]
  )

  const startDemoCall = useCallback(
    async (isReconnect = false) => {
      if (!isReconnect && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {})
      }
      sessionStorage.setItem('hellohelp_demo_active', 'true')
      initHelloHelp(isReconnect)
      try {
        await connectWebRTC(
          onDemoWsMessage,
          (info) => {
            if (info?.serverRestarted) {
              clearDemoSession()
            }
            stopHelloHelp()
          },
          { reconnect: isReconnect }
        )
      } catch (err) {
        clearDemoSession()
        const message = err instanceof Error ? err.message : 'Failed to start voice call'
        console.error('Failed to start demo call:', err)
        failCall(message)
      }
    },
    [
      clearDemoSession,
      connectWebRTC,
      failCall,
      initHelloHelp,
      onDemoWsMessage,
      stopHelloHelp,
    ]
  )

  useEffect(() => {
    if (autoReconnectedRef.current) return
    if (sessionStorage.getItem('hellohelp_demo_active') === 'true') {
      autoReconnectedRef.current = true
      startDemoCall(true)
    }
  }, [startDemoCall])

  const handleStartCall = () => startDemoCall(false)

  const handleEndCall = () => {
    clearDemoSession()
    disconnectWebRTC()
    stopHelloHelp()
  }

  const phaseMeta = PHASE_META[phase]

  return (
    <main className="hh-container">
      {missingProviders.length > 0 && (
        <div className="hh-banner hh-banner-warning" style={{ marginBottom: 'var(--space-5)' }}>
          <div>
            <strong>Server running without full provider keys:</strong>{' '}
            Missing <code>{missingProviders.join(', ')}</code>. Voice calls require keys in <code>.env</code> (see <code>.env.example</code>).
          </div>
          <span className="hh-badge hh-badge-warning">Demo Mode</span>
        </div>
      )}

      <div className="hh-demo-grid">
        {/* Left column: Elderly-friendly Call Console */}
        <section className="hh-card hh-card-pad" aria-label="Voice Call Console">
          <div style={{ textAlign: 'center', marginBottom: 'var(--space-5)' }}>
            <span className="hh-badge hh-badge-brand" style={{ marginBottom: 'var(--space-2)' }}>
              One Call • Someone Listens • Someone Helps
            </span>
            <h1
              style={{
                margin: 0,
                fontSize: 'var(--text-3xl)',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: 'var(--color-text)',
                lineHeight: 'var(--leading-tight)',
              }}
            >
              HelloHelp
            </h1>
            <p
              style={{
                margin: 'var(--space-1) 0 0 0',
                fontSize: 'var(--text-lg)',
                fontWeight: 600,
                color: 'var(--color-brand)',
              }}
            >
              बुजुर्गों के लिए आपका AI सहायक
            </p>
            <p
              style={{
                margin: 'var(--space-1) 0 0 0',
                fontSize: 'var(--text-sm)',
                color: 'var(--color-text-muted)',
              }}
            >
              Speak naturally in Hindi, Hinglish, or English — no typing or menus.
            </p>
          </div>

          {/* Caller Phone Input (shown when idle or ended) */}
          {(phase === 'idle' || phase === 'ended') && (
            <div
              style={{
                marginBottom: 'var(--space-5)',
                padding: 'var(--space-4)',
                backgroundColor: 'var(--color-bg)',
                borderRadius: 'var(--radius-lg)',
                border: '1px solid var(--color-border)',
              }}
            >
              <label htmlFor="demo-phone-input" className="hh-label">
                फोन नंबर (Demo Caller Phone)
              </label>
              <input
                id="demo-phone-input"
                type="tel"
                className="hh-input hh-mono"
                value={demoPhone}
                onChange={(e) => setDemoPhone(e.target.value)}
                placeholder="+919876543210"
              />
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 'var(--space-1)' }}>
                Used to save your voice reminders and trusted contacts.
              </div>
            </div>
          )}

          {/* Phase Badge */}
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 'var(--space-3)' }}>
            <span className={phaseMeta.badgeClass} style={{ fontSize: 'var(--text-sm)', padding: '6px 14px' }}>
              ● {phaseMeta.label}
            </span>
          </div>

          {/* Waveform */}
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 'var(--space-4)' }}>
            <WaveAnimation
              isActive={phase === 'listening' || phase === 'speaking' || phase === 'greeting'}
              color={phase === 'speaking' ? '#ea580c' : '#0284c7'}
              analyserNode={phase === 'listening' ? analyserRef.current || undefined : undefined}
            />
          </div>

          {/* Primary Call Button */}
          <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--space-2) 0 var(--space-4) 0' }}>
            <CallButton phase={phase} onStart={handleStartCall} onEnd={handleEndCall} />
          </div>

          {error && (
            <div className="hh-banner hh-banner-danger" role="alert" style={{ marginTop: 'var(--space-3)' }}>
              <span>{error}</span>
            </div>
          )}

          <div
            style={{
              marginTop: 'var(--space-5)',
              paddingTop: 'var(--space-4)',
              borderTop: '1px solid var(--color-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 'var(--space-3)',
              flexWrap: 'wrap',
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
            }}
          >
            <span>Raw audio is never stored. Never share OTPs or PINs.</span>
            <Link
              to="/admin"
              style={{
                color: 'var(--color-primary)',
                fontWeight: 600,
                textDecoration: 'none',
                fontSize: 'var(--text-sm)',
              }}
            >
              Open Caregiver Portal →
            </Link>
          </div>
        </section>

        {/* Right column: Live Transcript & Elderly Prompt Suggestions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
          <section className="hh-card hh-card-pad" aria-label="Live Conversation Transcript">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 'var(--space-3)',
                marginBottom: 'var(--space-4)',
              }}
            >
              <div>
                <h2 className="hh-section-title">Live Conversation</h2>
                <p className="hh-muted" style={{ margin: '2px 0 0 0' }}>
                  Real-time view of the spoken exchange
                </p>
              </div>
              <span className="hh-badge hh-badge-neutral">Voice Live</span>
            </div>
            <Transcript entries={transcript} />
          </section>

          <section className="hh-card hh-card-pad" aria-label="Suggested Voice Prompts">
            <div style={{ marginBottom: 'var(--space-4)' }}>
              <h2 className="hh-section-title">आप क्या पूछ सकते हैं (Things to try saying)</h2>
              <p className="hh-muted" style={{ margin: '2px 0 0 0' }}>
                Example questions in Hindi, Hinglish, or English — say “बस, धन्यवाद” to end the call.
              </p>
            </div>
            <div className="hh-prompt-list">
              {SAMPLE_PROMPTS.map((item) => (
                <div key={item.category} className="hh-prompt-item">
                  <strong>{item.category}</strong>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}

export default Demo
