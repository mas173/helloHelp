import React from 'react'
import type { ReminderAlarmItem } from '../hooks/useReminderNotifications'

interface ReminderAlarmProps {
  alarms: ReminderAlarmItem[]
  onDismiss: (id: string) => void
  onDismissAll: () => void
}

export const ReminderAlarm: React.FC<ReminderAlarmProps> = ({ alarms, onDismiss, onDismissAll }) => {
  if (alarms.length === 0) return null

  const current = alarms[0]

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="reminder-alarm-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-4)',
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        className="hh-card hh-card-pad"
        style={{
          width: '100%',
          maxWidth: 440,
          border: '3px solid var(--color-primary)',
          boxShadow: '0 24px 48px rgba(0, 0, 0, 0.28)',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            fontSize: '2.5rem',
            lineHeight: 1,
            marginBottom: 'var(--space-3)',
          }}
          aria-hidden="true"
        >
          ⏰
        </div>

        <h2
          id="reminder-alarm-title"
          style={{
            margin: 0,
            fontSize: 'var(--text-xl)',
            color: 'var(--color-primary)',
          }}
        >
          रिमाइंडर अलार्म • Reminder Alarm
        </h2>

        <p
          style={{
            marginTop: 'var(--space-3)',
            marginBottom: 'var(--space-2)',
            fontSize: 'var(--text-lg)',
            fontWeight: 600,
            color: 'var(--color-text)',
          }}
        >
          {current.task}
        </p>

        <p
          className="hh-muted"
          style={{
            margin: 0,
            marginBottom: 'var(--space-5)',
            fontSize: 'var(--text-sm)',
          }}
        >
          समय • Time: <strong>{current.timeIst}</strong>
          {current.repeat && current.repeat !== 'none' ? ` (${current.repeat})` : ''}
        </p>

        <div style={{ display: 'flex', gap: 'var(--space-3)', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="hh-btn hh-btn-primary"
            onClick={() => onDismiss(current.id)}
            style={{ minWidth: 160 }}
          >
            बंद करें • Dismiss
          </button>
          {alarms.length > 1 && (
            <button
              type="button"
              className="hh-btn hh-btn-secondary"
              onClick={onDismissAll}
            >
              सभी बंद करें ({alarms.length})
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
