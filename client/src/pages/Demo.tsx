import React, { useState, useEffect } from 'react'
import { useHelloHelp } from '../hooks/useHelloHelp'
import { useWebRTC } from '../hooks/useWebRTC'
import CallButton from '../components/CallButton'
import WaveAnimation from '../components/WaveAnimation'
import { Transcript } from '../components/Transcript'

export const Demo: React.FC = () => {
  const { phase, transcript, error, startCall: initHelloHelp, endCall: stopHelloHelp, handleWsMessage } = useHelloHelp()
  const [demoPhone, setDemoPhone] = useState('+919876543210')
  // Providers configured on the server (from /health). When the app
  // runs with no keys, the demo still loads and says so plainly
  // instead of failing silently on the first call.
  const [missingProviders, setMissingProviders] = useState<string[]>([])
  useEffect(() => {
    fetch('/health')
      .then((r) => r.json())
      .then((data) => {
        const providers = data.providers as Record<string, boolean> | undefined
        if (providers) {
          setMissingProviders(Object.entries(providers).filter(([, ok]) => !ok).map(([name]) => name))
        }
      })
      .catch(() => { /* health unreachable — the banner is best-effort */ })
  }, [])

  // Construct WebSocket URL pointing to current host /ws/voice
  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const wsUrl = `${wsProtocol}//${window.location.host}/ws/voice?phone=${encodeURIComponent(demoPhone)}`

  const { startCall: connectWebRTC, endCall: disconnectWebRTC, analyserRef } = useWebRTC(wsUrl)

  const handleStartCall = async () => {
    initHelloHelp()
    try {
      await connectWebRTC(handleWsMessage)
    } catch (err: any) {
      console.error('Failed to start demo call:', err)
      stopHelloHelp()
    }
  }

  const handleEndCall = () => {
    disconnectWebRTC()
    stopHelloHelp()
  }

  const getPhaseHindi = () => {
    switch (phase) {
      case 'connecting': return 'जोड़ रहे हैं... (Connecting)'
      case 'greeting': return 'नमस्ते! HelloHelp (Greeting)'
      case 'listening': return 'सुन रहा हूँ... बोलिए (Listening)'
      case 'thinking': return 'सोच रहा हूँ... (Thinking)'
      case 'speaking': return 'बोल रहा हूँ... (Speaking)'
      case 'ended': return 'कॉल समाप्त (Call Ended)'
      default: return 'तैयार है (Ready to Call)'
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#f1f5f9',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        padding: '24px 16px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '540px',
          backgroundColor: '#ffffff',
          borderRadius: '24px',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.05)',
          padding: '28px 24px',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        {/* Header */}
        {missingProviders.length > 0 && (
          <div style={{ backgroundColor: '#fef3c7', color: '#92400e', padding: '10px 14px', borderRadius: '8px', marginBottom: '16px', fontSize: '0.85rem', textAlign: 'center' }}>
            ⚠️ Running without keys — {missingProviders.join(', ')} not configured. Voice calls won't work until keys are set (see .env.example).
          </div>
        )}
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <div style={{ fontSize: '2.5rem', marginBottom: '4px' }}>🎙️</div>
          <h1
            style={{
              fontSize: '1.875rem',
              fontWeight: 800,
              color: '#0f172a',
              margin: '0 0 4px 0'
            }}
          >
            HelloHelp
          </h1>
          <div
            style={{
              fontSize: '1.15rem',
              fontWeight: 600,
              color: '#ea580c'
            }}
          >
            बुजुर्गों के लिए आपका AI सहायक
          </div>
          <div
            style={{
              fontSize: '0.9rem',
              color: '#64748b',
              marginTop: '2px'
            }}
          >
            Voice-Only Assistant for India • No Typing, No Apps
          </div>
        </div>

        {/* Demo phone input */}
        {phase === 'idle' && (
          <div
            style={{
              marginBottom: '20px',
              padding: '12px 16px',
              backgroundColor: '#f8fafc',
              borderRadius: '12px',
              border: '1px solid #e2e8f0'
            }}
          >
            <label
              style={{
                display: 'block',
                fontSize: '0.85rem',
                fontWeight: 600,
                color: '#475569',
                marginBottom: '6px'
              }}
            >
              फोन नंबर (Demo Caller Phone Number):
            </label>
            <input
              type="text"
              value={demoPhone}
              onChange={(e) => setDemoPhone(e.target.value)}
              placeholder="+919876543210"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '1rem',
                boxSizing: 'border-box'
              }}
            />
            <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '4px' }}>
              Used for demonstration of reminder SMS & Outbound calls.
            </div>
          </div>
        )}

        {/* Status indicator badge */}
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
          <span
            style={{
              padding: '6px 16px',
              borderRadius: '9999px',
              fontSize: '0.95rem',
              fontWeight: 600,
              backgroundColor:
                phase === 'listening'
                  ? '#dbeafe'
                  : phase === 'speaking'
                  ? '#ffedd5'
                  : phase === 'thinking'
                  ? '#fef3c7'
                  : '#f1f5f9',
              color:
                phase === 'listening'
                  ? '#1d4ed8'
                  : phase === 'speaking'
                  ? '#c2410c'
                  : phase === 'thinking'
                  ? '#b45309'
                  : '#475569',
              transition: 'all 0.2s ease'
            }}
          >
            ● {getPhaseHindi()}
          </span>
        </div>

        {/* Waveform visualization */}
        <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0' }}>
          <WaveAnimation
            isActive={phase === 'listening' || phase === 'speaking'}
            color={phase === 'speaking' ? '#ea580c' : '#0284c7'}
            analyserNode={analyserRef.current || undefined}
          />
        </div>

        {/* Call button */}
        <div style={{ display: 'flex', justifyContent: 'center', margin: '16px 0 24px 0' }}>
          <CallButton
            phase={phase}
            onStart={handleStartCall}
            onEnd={handleEndCall}
          />
        </div>

        {/* Error notification */}
        {error && (
          <div
            style={{
              backgroundColor: '#fee2e2',
              color: '#b91c1c',
              padding: '12px 16px',
              borderRadius: '12px',
              marginBottom: '16px',
              fontSize: '0.9rem',
              textAlign: 'center'
            }}
          >
            ⚠️ {error}
          </div>
        )}

        {/* Live Transcript */}
        <Transcript entries={transcript} />

        {/* Elderly-friendly instructions */}
        <div
          style={{
            marginTop: '16px',
            padding: '16px',
            backgroundColor: '#fffbeb',
            borderRadius: '16px',
            border: '1px solid #fef3c7'
          }}
        >
          <div
            style={{
              fontSize: '0.9rem',
              fontWeight: 700,
              color: '#92400e',
              marginBottom: '8px'
            }}
          >
            💡 आप क्या पूछ सकते हैं (Things you can try saying):
          </div>
          <ul
            style={{
              margin: 0,
              paddingLeft: '20px',
              color: '#78350f',
              fontSize: '0.875rem',
              lineHeight: 1.6
            }}
          >
            <li><strong>योजना (Schemes):</strong> "वृद्धावस्था पेंशन का स्टेटस कैसे देखूं?"</li>
            <li><strong>दवाई याद दिलाना (Reminder):</strong> "आज रात 8 बजे दवाई याद दिलाना"</li>
            <li><strong>धोखाधड़ी जांच (Scam Check):</strong> "बैंक से फोन आया है, कह रहे हैं KYC expire हो गया"</li>
            <li><strong>सरल भाषा (Simplify):</strong> "थोड़ा आसान भाषा में समझाओ"</li>
            <li><strong>समाप्त (End Call):</strong> "बस, धन्यवाद"</li>
          </ul>
        </div>

        {/* Privacy & Safety footer */}
        <div
          style={{
            marginTop: '24px',
            borderTop: '1px solid #f1f5f9',
            paddingTop: '16px',
            textAlign: 'center',
            fontSize: '0.8rem',
            color: '#94a3b8'
          }}
        >
          🔒 सुरक्षा व गोपनीयता: ऑडियो रिकॉर्डिंग सुरक्षित है। कोई व्यक्तिगत पासवर्ड या OTP कभी न बताएं।
          <div style={{ marginTop: '4px' }}>
            <a href="/admin" style={{ color: '#0284c7', textDecoration: 'none' }}>
              Admin Dashboard (कॉल और रिमाइंडर्स) →
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
export default Demo
