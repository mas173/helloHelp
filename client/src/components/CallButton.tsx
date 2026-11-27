import React, { useCallback } from 'react'
import type { CallPhase } from '../hooks/useHelloHelp'

interface CallButtonProps {
  phase: CallPhase
  onStart: () => void
  onEnd: () => void
}

const phaseConfig: Record<CallPhase, {
  bg: string
  label: string
  sublabel: string
  ariaLabel: string
  animation?: string
}> = {
  idle: {
    bg: 'linear-gradient(135deg, #16a34a 0%, #22c55e 100%)',
    label: 'HelloHelp को Call करें',
    sublabel: 'Tap the button to start talking',
    ariaLabel: 'Call HelloHelp - Tap to start',
  },
  connecting: {
    bg: 'linear-gradient(135deg, #d97706 0%, #f59e0b 100%)',
    label: 'जोड़ रहे हैं...',
    sublabel: 'Connecting to HelloHelp...',
    ariaLabel: 'Connecting...',
    animation: 'pulse 1.2s ease-in-out infinite',
  },
  greeting: {
    bg: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)',
    label: 'नमस्ते!',
    sublabel: 'Tap to end call',
    ariaLabel: 'Greeting - tap to end call',
  },
  listening: {
    bg: 'linear-gradient(135deg, #0284c7 0%, #2563eb 100%)',
    label: 'सुन रहा हूँ...',
    sublabel: 'Speak naturally • Tap to end',
    ariaLabel: 'Listening - tap to end call',
    animation: 'ringPulse 1.6s ease-in-out infinite',
  },
  thinking: {
    bg: 'linear-gradient(135deg, #7c3aed 0%, #8b5cf6 100%)',
    label: 'सोच रहा हूँ...',
    sublabel: 'Preparing your answer...',
    ariaLabel: 'Thinking - tap to end call',
  },
  speaking: {
    bg: 'linear-gradient(135deg, #ea580c 0%, #f97316 100%)',
    label: 'बोल रहा हूँ...',
    sublabel: 'You can interrupt anytime • Tap to end',
    ariaLabel: 'Speaking - tap to end call',
  },
  ended: {
    bg: 'linear-gradient(135deg, #475569 0%, #64748b 100%)',
    label: 'Call समाप्त',
    sublabel: 'Tap to call again',
    ariaLabel: 'Call ended - tap to call again',
  },
}

function renderPhaseIcon(phase: CallPhase) {
  if (phase === 'speaking') {
    return (
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 5, height: 38 }} aria-hidden="true">
        {[0, 0.2, 0.4, 0.1, 0.3].map((delay, i) => (
          <div
            key={i}
            style={{
              width: 7,
              background: '#ffffff',
              borderRadius: 4,
              animation: `soundBar 0.6s ease-in-out ${delay}s infinite`,
            }}
          />
        ))}
      </div>
    )
  }

  if (phase === 'thinking') {
    return (
      <svg
        width="44"
        height="44"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        style={{ animation: 'spin 1s linear infinite' }}
        aria-hidden="true"
      >
        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      </svg>
    )
  }

  if (phase === 'listening' || phase === 'greeting') {
    return (
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" x2="12" y1="19" y2="22" />
      </svg>
    )
  }

  if (phase === 'ended') {
    return (
      <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91" />
        <line x1="22" x2="2" y1="2" y2="22" />
      </svg>
    )
  }

  return (
    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  )
}

export default function CallButton({ phase, onStart, onEnd }: CallButtonProps) {
  const config = phaseConfig[phase]

  const handleClick = useCallback(() => {
    if (phase === 'idle' || phase === 'ended') {
      onStart()
    } else if (phase !== 'connecting') {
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
  const isActiveCall = phase === 'greeting' || phase === 'listening' || phase === 'thinking' || phase === 'speaking'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--space-3)' }}>
      <style>{`
        .hh-call-btn:focus-visible {
          outline: 3px solid var(--color-primary);
          outline-offset: 5px;
        }
        .hh-call-btn:hover:not([aria-disabled="true"]) {
          transform: translateY(-2px);
          filter: brightness(1.06);
        }
        .hh-call-btn:active:not([aria-disabled="true"]) {
          transform: scale(0.97);
        }
      `}</style>

      <button
        type="button"
        className="hh-call-btn"
        aria-label={config.ariaLabel}
        aria-disabled={!isClickable}
        onClick={isClickable ? handleClick : undefined}
        onKeyDown={isClickable ? handleKeyDown : undefined}
        style={{
          width: 144,
          height: 144,
          borderRadius: '50%',
          border: '4px solid rgba(255, 255, 255, 0.85)',
          color: '#ffffff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: config.bg,
          animation: config.animation,
          cursor: isClickable ? 'pointer' : 'not-allowed',
          boxShadow: '0 10px 24px rgba(15, 23, 42, 0.18)',
          transition: 'transform 0.15s ease, filter 0.15s ease',
        }}
      >
        {renderPhaseIcon(phase)}
      </button>

      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            fontSize: 'var(--text-lg)',
            fontWeight: 700,
            color: 'var(--color-text)',
            lineHeight: 'var(--leading-tight)',
          }}
        >
          {config.label}
        </div>
        <div
          style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--color-text-muted)',
            marginTop: 'var(--space-1)',
          }}
        >
          {config.sublabel}
        </div>
      </div>

      {isActiveCall && (
        <button
          type="button"
          className="hh-btn hh-btn-danger-ghost"
          onClick={onEnd}
        >
          End Call
        </button>
      )}

      {phase === 'ended' && (
        <button
          type="button"
          className="hh-btn hh-btn-secondary"
          onClick={onStart}
          aria-label="Call again"
        >
          फिर से Call करें (Call Again)
        </button>
      )}
    </div>
  )
}
