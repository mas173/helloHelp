import React, { useEffect, useRef, useState } from 'react'

export interface StoredNotification {
  id: string
  title: string
  task: string
  message: string
  type: 'alarm' | 'call'
  receivedAt: string
  read: boolean
}

const STORAGE_KEY = 'hellohelp_notifications_v1'
const MAX_STORED = 100

function loadNotifications(): StoredNotification[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as StoredNotification[]
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())
      : []
  } catch {
    return []
  }
}

function saveNotifications(items: StoredNotification[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_STORED)))
  } catch {
    // ignore storage errors
  }
}

function formatReceivedTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })
}

export const NotificationBell: React.FC = () => {
  const [items, setItems] = useState<StoredNotification[]>(loadNotifications)
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onNewNotification = (event: Event) => {
      const detail = (event as CustomEvent<Partial<StoredNotification>>).detail
      if (!detail || !detail.task) return
      const entry: StoredNotification = {
        id: detail.id || `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: detail.title || 'Reminder',
        task: detail.task,
        message: detail.message || detail.task,
        type: detail.type === 'call' ? 'call' : 'alarm',
        receivedAt: detail.receivedAt || new Date().toISOString(),
        read: false,
      }
      setItems((prev) => {
        if (prev.some((p) => p.id === entry.id)) return prev
        const next = [entry, ...prev]
          .sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime())
          .slice(0, MAX_STORED)
        saveNotifications(next)
        return next
      })
    }

    window.addEventListener('hellohelp:notification', onNewNotification)
    return () => window.removeEventListener('hellohelp:notification', onNewNotification)
  }, [])

  useEffect(() => {
    if (!open) return
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [open])

  const unreadCount = items.filter((n) => !n.read).length

  const markAllRead = () => {
    setItems((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }))
      saveNotifications(next)
      return next
    })
  }

  const deleteOne = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((n) => n.id !== id)
      saveNotifications(next)
      return next
    })
  }

  const clearAll = () => {
    setItems([])
    saveNotifications([])
  }

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        className="hh-nav-link"
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          position: 'relative',
          border: 'none',
          background: open ? 'var(--color-primary-soft)' : 'transparent',
          cursor: 'pointer',
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unreadCount > 0 && (
          <span
            style={{
              position: 'absolute',
              top: 2,
              right: 2,
              minWidth: 18,
              height: 18,
              padding: '0 5px',
              borderRadius: 999,
              background: 'var(--color-danger, #dc2626)',
              color: '#fff',
              fontSize: '0.7rem',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              lineHeight: 1,
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="hh-card"
          role="dialog"
          aria-label="Notification History"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            width: 360,
            maxWidth: '92vw',
            maxHeight: 440,
            display: 'flex',
            flexDirection: 'column',
            zIndex: 1000,
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.2)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              borderBottom: '1px solid var(--color-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <strong style={{ fontSize: 'var(--text-sm)' }}>Notifications ({items.length})</strong>
            <div style={{ display: 'flex', gap: 8 }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="hh-btn hh-btn-secondary"
                  style={{ minHeight: 26, padding: '2px 8px', fontSize: '0.75rem' }}
                  onClick={markAllRead}
                >
                  Mark read
                </button>
              )}
              {items.length > 0 && (
                <button
                  type="button"
                  className="hh-btn hh-btn-secondary"
                  style={{ minHeight: 26, padding: '2px 8px', fontSize: '0.75rem' }}
                  onClick={clearAll}
                >
                  Clear all
                </button>
              )}
            </div>
          </div>

          <div style={{ overflowY: 'auto', flex: 1 }}>
            {items.length === 0 ? (
              <div className="hh-empty" style={{ padding: '24px 16px' }}>
                No notifications received yet.
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '10px 14px',
                    borderBottom: '1px solid var(--color-border)',
                    background: item.read ? 'transparent' : 'var(--color-primary-soft)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                      <span className="hh-badge hh-badge-neutral" style={{ fontSize: '0.7rem' }}>
                        {item.type === 'call' ? '📞 AI Call' : '⏰ Alarm'}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)' }}>
                        {formatReceivedTime(item.receivedAt)}
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--color-text)' }}>
                      {item.task}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: 2 }}>
                      {item.message}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete notification"
                    onClick={() => deleteOne(item.id)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--color-text-muted)',
                      cursor: 'pointer',
                      fontSize: '1rem',
                      lineHeight: 1,
                      padding: '2px 4px',
                    }}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
