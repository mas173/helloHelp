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
      second: '2-digit'
    })
  }

  if (entries.length === 0) {
    return (
      <div
        style={{
          height: '240px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#f8fafc',
          borderRadius: '16px',
          border: '2px dashed #cbd5e1',
          color: '#64748b',
          fontSize: '1.1rem',
          textAlign: 'center',
          padding: '20px',
          margin: '20px 0'
        }}
      >
        <div>
          <div style={{ fontSize: '2rem', marginBottom: '8px' }}>💬</div>
          <div>बातचीत यहाँ दिखेगी...</div>
          <div style={{ fontSize: '0.875rem', color: '#94a3b8', marginTop: '4px' }}>
            (Live Hindi & English speech transcript will appear here)
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      style={{
        maxHeight: '360px',
        overflowY: 'auto',
        padding: '16px',
        backgroundColor: '#f8fafc',
        borderRadius: '16px',
        border: '1px solid #e2e8f0',
        margin: '20px 0',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px'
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
              width: '100%'
            }}
          >
            <div
              style={{
                fontSize: '0.75rem',
                fontWeight: 600,
                color: isUser ? '#0284c7' : '#ea580c',
                marginBottom: '2px',
                padding: '0 6px'
              }}
            >
              {isUser ? '👤 आप (You):' : '🎙️ HelloHelp:'}
            </div>
            <div
              style={{
                maxWidth: '85%',
                padding: '12px 16px',
                borderRadius: isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                backgroundColor: isUser ? '#e0f2fe' : '#ffedd5',
                color: isUser ? '#0369a1' : '#9a3412',
                fontSize: '1.05rem',
                lineHeight: 1.5,
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                wordBreak: 'break-word'
              }}
            >
              {entry.text}
              {!entry.isFinal && (
                <span
                  style={{
                    display: 'inline-block',
                    width: '6px',
                    height: '14px',
                    backgroundColor: 'currentColor',
                    marginLeft: '4px',
                    animation: 'blink 1s infinite'
                  }}
                />
              )}
            </div>
            <div
              style={{
                fontSize: '0.7rem',
                color: '#94a3b8',
                marginTop: '3px',
                padding: '0 6px'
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
