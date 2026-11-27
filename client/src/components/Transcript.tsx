import React, { useEffect, useRef } from 'react'
import { TranscriptEntry } from '../hooks/useHelloHelp'

interface TranscriptProps {
  entries: TranscriptEntry[]
}

export const Transcript: React.FC<TranscriptProps> = ({ entries }) => {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    }
  }, [entries])

  const formatTime = (date: Date) => {
    return new Date(date).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  }

  if (entries.length === 0) {
    return (
      <div
        style={{
          minHeight: 280,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--color-bg)',
          borderRadius: 'var(--radius-lg)',
          border: '1px dashed var(--color-border-strong)',
          color: 'var(--color-text-secondary)',
          textAlign: 'center',
          padding: 'var(--space-6)',
        }}
      >
        <div>
          <div style={{ fontSize: 'var(--text-lg)', fontWeight: 600, color: 'var(--color-text)' }}>
            बातचीत यहाँ दिखेगी
          </div>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', marginTop: 'var(--space-1)' }}>
            Live Hindi, Hinglish, and English conversation transcript will appear here once a call starts.
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      style={{
        height: 340,
        overflowY: 'auto',
        padding: 'var(--space-4)',
        backgroundColor: 'var(--color-bg)',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--color-border)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-3)',
      }}
    >
      {entries.map((entry) => {
        const isUser = entry.speaker === 'user'

        return (
          <div
            key={entry.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: isUser ? 'flex-end' : 'flex-start',
              width: '100%',
            }}
          >
            <div
              style={{
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                color: isUser ? 'var(--color-primary-text)' : 'var(--color-brand-text)',
                marginBottom: 'var(--space-1)',
                padding: '0 4px',
              }}
            >
              {isUser ? 'आप (You)' : 'HelloHelp'}
            </div>
            <div
              style={{
                maxWidth: '85%',
                padding: 'var(--space-3) var(--space-4)',
                borderRadius: isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                backgroundColor: isUser ? 'var(--color-primary-soft)' : 'var(--color-brand-soft)',
                color: 'var(--color-text)',
                fontSize: 'var(--text-base)',
                lineHeight: 'var(--leading-normal)',
                boxShadow: 'var(--shadow-xs)',
                wordBreak: 'break-word',
              }}
            >
              {entry.text}
              {!entry.isFinal && (
                <span
                  style={{
                    display: 'inline-block',
                    width: 6,
                    height: 15,
                    backgroundColor: 'currentColor',
                    marginLeft: 5,
                    verticalAlign: 'text-bottom',
                    animation: 'blink 1s infinite',
                  }}
                />
              )}
            </div>
            <div
              style={{
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text-muted)',
                marginTop: 'var(--space-1)',
                padding: '0 4px',
              }}
            >
              {formatTime(entry.timestamp)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default Transcript
