import React, { useCallback } from 'react'
import type { CallPhase } from '../hooks/useHelloHelp'

interface CallButtonProps {
  phase: CallPhase
  onStart: () => void
  onEnd: () => void
}

const styles: Record<string, React.CSSProperties> = {
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 12,
  },
  button: {
    width: 140,
    height: 140,
    minWidth: 120,
    minHeight: 120,
    borderRadius: '50%',
    border: 'none',
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 36,
    transition: 'all 0.3s ease',
    outline: 'none',
    boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
    position: 'relative',
    overflow: 'visible',
  },
  label: {
    fontSize: 15,
    fontWeight: 600,
    textAlign: 'center',
    marginTop: 4,
    color: '#333',
    maxWidth: 160,
  },
  sublabel: {
    fontSize: 12,
    color: '#777',
    textAlign: 'center',
    marginTop: 2,
  },
  retryButton: {
    marginTop: 8,
    padding: '8px 20px',
    borderRadius: 20,
    border: '2px solid #555',
    background: 'white',
    color: '#555',
    fontWeight: 600,
    cursor: 'pointer',
    fontSize: 14,
  },
}

const phaseConfig: Record<CallPhase, {
  bg: string
  icon: string
  label: string
  ariaLabel: string
  animation?: string
}> = {
  idle: {
    bg: '#22c55e',
    icon: '📞',
    label: 'HelloHelp को Call करें',
    ariaLabel: 'Call HelloHelp - Tap to start',
    animation: undefined,
  },
  connecting: {
    bg: '#eab308',
    icon: '⏳',
    label: 'जोड़ रहे हैं...',
    ariaLabel: 'Connecting...',
    animation: 'pulse 1.2s infinite',
  },
  greeting: {
    bg: '#3b82f6',
    icon: '👋',
    label: 'नमस्ते!',
    ariaLabel: 'Greeting',
    animation: undefined,
  },
  listening: {
    bg: '#3b82f6',
    icon: '🎙️',
    label: 'सुन रहा हूँ...',
    ariaLabel: 'Listening - tap to end call',
    animation: 'ringPulse 1.5s ease-in-out infinite',
  },
  thinking: {
    bg: '#8b5cf6',
    icon: '💭',
    label: 'सोच रहा हूँ...',
    ariaLabel: 'Thinking...',
    animation: 'spin 1s linear infinite',
  },
  speaking: {
    bg: '#f97316',
    icon: '🔊',
    label: 'बोल रहा हूँ...',
    ariaLabel: 'Speaking',
    animation: undefined,
  },
  ended: {
    bg: '#9ca3af',
    icon: '📵',
    label: 'Call समाप्त',
    ariaLabel: 'Call ended - tap to call again',
    animation: undefined,
  },
}

export default function CallButton({ phase, onStart, onEnd }: CallButtonProps) {
  const config = phaseConfig[phase]

  const handleClick = useCallback(() => {
    if (phase === 'idle' || phase === 'ended') {
      onStart()
    } else if (phase === 'listening' || phase === 'speaking' || phase === 'thinking' || phase === 'greeting') {
      onEnd()
    }
  }, [phase, onStart, onEnd])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      handleClick()
    }
  }, [handleClick])

  const isClickable = phase !== 'connecting'

  return (
    <>
      <style>{`
        @keyframes pulse {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.08); opacity: 0.85; }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes ringPulse {
          0% { box-shadow: 0 0 0 0 rgba(59,130,246,0.6), 0 4px 16px rgba(0,0,0,0.18); }
          70% { box-shadow: 0 0 0 20px rgba(59,130,246,0), 0 4px 16px rgba(0,0,0,0.18); }
          100% { box-shadow: 0 0 0 0 rgba(59,130,246,0), 0 4px 16px rgba(0,0,0,0.18); }
        }
        @keyframes soundBar {
          0%, 100% { height: 10px; }
          50% { height: 36px; }
        }
        .call-btn:focus-visible {
          outline: 3px solid #2563eb;
          outline-offset: 4px;
        }
        .call-btn:hover:not([aria-disabled]) {
          filter: brightness(1.1);
        }
      `}</style>
      <div style={styles.wrapper}>
        <button
          className="call-btn"
          role="button"
          aria-label={config.ariaLabel}
          aria-disabled={!isClickable}
          tabIndex={0}
          onClick={isClickable ? handleClick : undefined}
          onKeyDown={isClickable ? handleKeyDown : undefined}
          style={{
            ...styles.button,
            background: config.bg,
            animation: config.animation,
            cursor: isClickable ? 'pointer' : 'not-allowed',
          }}
        >
          {phase === 'speaking' ? (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 40 }}>
              {[0, 0.2, 0.4, 0.1, 0.3].map((delay, i) => (
                <div key={i} style={{
                  width: 8,
                  background: 'white',
                  borderRadius: 4,
                  animation: `soundBar 0.6s ease-in-out ${delay}s infinite`,
                  alignSelf: 'flex-end',
                }} />
              ))}
            </div>
          ) : (
            <span style={{ fontSize: 42 }}>{config.icon}</span>
          )}
        </button>

        <div style={styles.label}>{config.label}</div>
        {phase === 'idle' && <div style={styles.sublabel}>Tap to call</div>}
        {phase === 'ended' && (
          <button style={styles.retryButton} onClick={onStart} aria-label="Call again">
            🔄 फिर से Call करें
          </button>
        )}
      </div>
    </>
  )
}
