import React, { useState, useEffect } from 'react'

interface CallLog {
  id: string
  phone_masked: string
  started_at: string
  ended_at: string | null
  duration_seconds: number | null
  summary: string | null
  language: string
  safety_flag: string | null
  turn_count: number
}

interface ReminderLog {
  id: string
  phone_masked: string
  task: string
  remind_at_utc: string
  repeat: string
  status: string
  attempts: number
  created_at: string
}

export const Admin: React.FC = () => {
  const [apiKey, setApiKey] = useState<string>(() => sessionStorage.getItem('hellohelp_api_key') || '')
  const [activeTab, setActiveTab] = useState<'calls' | 'reminders'>('calls')
  const [calls, setCalls] = useState<CallLog[]>([])
  const [reminders, setReminders] = useState<ReminderLog[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchLogs = async (key: string) => {
    if (!key) return
    setLoading(true)
    setError(null)
    try {
      const headers = { 'x-api-key': key }

      if (activeTab === 'calls') {
        const res = await fetch('/api/calls?limit=50', { headers })
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`)
        const data = await res.json()
        setCalls(data.calls || [])
      } else {
        const res = await fetch('/api/reminders?limit=50', { headers })
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`)
        const data = await res.json()
        setReminders(data.reminders || [])
      }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch records')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (apiKey) {
      sessionStorage.setItem('hellohelp_api_key', apiKey)
      fetchLogs(apiKey)
      const interval = setInterval(() => fetchLogs(apiKey), 30000)
      return () => clearInterval(interval)
    }
  }, [apiKey, activeTab])

  const formatIST = (utcString: string | null) => {
    if (!utcString) return '-'
    const d = new Date(utcString)
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }) + ' IST'
  }

  const exportCSV = () => {
    if (activeTab === 'calls') {
      const headers = 'ID,Phone,Started At (IST),Duration (s),Language,Safety Flag,Turns,Summary\n'
      const rows = calls.map(c => 
        `"${c.id}","${c.phone_masked || ''}","${formatIST(c.started_at)}","${c.duration_seconds || 0}","${c.language}","${c.safety_flag || 'none'}","${c.turn_count}","${(c.summary || '').replace(/"/g, '""')}"`
      ).join('\n')
      downloadBlob(headers + rows, 'hellohelp-calls.csv')
    } else {
      const headers = 'ID,Phone,Task,Scheduled Time (IST),Repeat,Status,Attempts,Created (IST)\n'
      const rows = reminders.map(r => 
        `"${r.id}","${r.phone_masked}","${r.task.replace(/"/g, '""')}","${formatIST(r.remind_at_utc)}","${r.repeat}","${r.status}","${r.attempts}","${formatIST(r.created_at)}"`
      ).join('\n')
      downloadBlob(headers + rows, 'hellohelp-reminders.csv')
    }
  }

  const downloadBlob = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', filename)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const getSafetyBadge = (flag: string | null) => {
    if (!flag) return <span style={{ color: '#94a3b8' }}>None</span>
    const styles: Record<string, { bg: string, color: string, label: string }> = {
      emergency: { bg: '#fee2e2', color: '#991b1b', label: '🚨 Emergency (112)' },
      scam: { bg: '#ffedd5', color: '#9a3412', label: '⚠️ Scam Warning' },
      otp_warning: { bg: '#fef3c7', color: '#92400e', label: '🔒 OTP Blocked' },
      medicine: { bg: '#e0f2fe', color: '#075985', label: '💊 Medicine Advice' }
    }
    const s = styles[flag] || { bg: '#f1f5f9', color: '#475569', label: flag }
    return (
      <span style={{ padding: '4px 8px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600, backgroundColor: s.bg, color: s.color }}>
        {s.label}
      </span>
    )
  }

  const getStatusBadge = (status: string) => {
    const styles: Record<string, { bg: string, color: string }> = {
      pending: { bg: '#dbeafe', color: '#1e40af' },
      called: { bg: '#dcfce7', color: '#166534' },
      missed: { bg: '#fee2e2', color: '#991b1b' },
      cancelled: { bg: '#f1f5f9', color: '#64748b' }
    }
    const s = styles[status] || { bg: '#f1f5f9', color: '#64748b' }
    return (
      <span style={{ padding: '4px 8px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600, backgroundColor: s.bg, color: s.color, textTransform: 'capitalize' }}>
        {status}
      </span>
    )
  }

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc', padding: '32px 20px', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
        {/* Top Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
          <div>
            <h1 style={{ fontSize: '1.75rem', fontWeight: 700, margin: '0 0 4px 0', color: '#0f172a' }}>
              🎙️ HelloHelp Admin Portal
            </h1>
            <div style={{ color: '#64748b', fontSize: '0.9rem' }}>
              Call summaries, safety flags, and scheduled voice reminders (Read-Only)
            </div>
          </div>
          <div>
            <a href="/demo" style={{ color: '#0284c7', textDecoration: 'none', fontWeight: 600 }}>
              ← Back to Demo Call
            </a>
          </div>
        </div>

        {/* API Key prompt bar */}
        <div style={{ backgroundColor: '#ffffff', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0', marginBottom: '20px', display: 'flex', gap: '12px', alignItems: 'center' }}>
          <label style={{ fontWeight: 600, fontSize: '0.9rem', color: '#334155', whiteSpace: 'nowrap' }}>
            API Key:
          </label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Enter API Key from .env (e.g. change_me_admin_api_key)"
            style={{ flex: 1, padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
          />
          <button
            onClick={() => fetchLogs(apiKey)}
            style={{ padding: '8px 16px', backgroundColor: '#0284c7', color: '#ffffff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}
          >
            Refresh Data
          </button>
          <button
            onClick={exportCSV}
            style={{ padding: '8px 16px', backgroundColor: '#334155', color: '#ffffff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}
          >
            📥 Export CSV
          </button>
        </div>

        {error && (
          <div style={{ backgroundColor: '#fee2e2', color: '#b91c1c', padding: '12px 16px', borderRadius: '8px', marginBottom: '20px', fontSize: '0.9rem' }}>
            ⚠️ Error: {error} (Ensure API key is valid)
          </div>
        )}

        {/* Tabs */}
        <div style={{ display: 'flex', gap: '8px', borderBottom: '2px solid #e2e8f0', marginBottom: '20px' }}>
          <button
            onClick={() => setActiveTab('calls')}
            style={{
              padding: '10px 20px',
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              fontWeight: 700,
              fontSize: '1rem',
              color: activeTab === 'calls' ? '#0284c7' : '#64748b',
              borderBottom: activeTab === 'calls' ? '3px solid #0284c7' : '3px solid transparent',
              marginBottom: '-2px'
            }}
          >
            📞 Voice Calls ({calls.length})
          </button>
          <button
            onClick={() => setActiveTab('reminders')}
            style={{
              padding: '10px 20px',
              border: 'none',
              background: 'none',
              cursor: 'pointer',
              fontWeight: 700,
              fontSize: '1rem',
              color: activeTab === 'reminders' ? '#0284c7' : '#64748b',
              borderBottom: activeTab === 'reminders' ? '3px solid #0284c7' : '3px solid transparent',
              marginBottom: '-2px'
            }}
          >
            ⏰ Outbound Reminders ({reminders.length})
          </button>
        </div>

        {/* Content Table */}
        <div style={{ backgroundColor: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          {loading ? (
            <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
              Loading data from Supabase...
            </div>
          ) : activeTab === 'calls' ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  <tr>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Started (IST)</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Phone</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Duration</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Lang</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Safety Flag</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Turns</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {calls.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>
                        No call logs found yet.
                      </td>
                    </tr>
                  ) : (
                    calls.map((c) => (
                      <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>{formatIST(c.started_at)}</td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace' }}>{c.phone_masked || 'Unknown'}</td>
                        <td style={{ padding: '12px 16px' }}>{c.duration_seconds ? `${c.duration_seconds}s` : '-'}</td>
                        <td style={{ padding: '12px 16px', textTransform: 'uppercase' }}>{c.language}</td>
                        <td style={{ padding: '12px 16px' }}>{getSafetyBadge(c.safety_flag)}</td>
                        <td style={{ padding: '12px 16px' }}>{c.turn_count}</td>
                        <td style={{ padding: '12px 16px', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.summary || '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  <tr>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Phone (Masked)</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Task</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Time (IST)</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Repeat</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Status</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Attempts</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Created (IST)</th>
                  </tr>
                </thead>
                <tbody>
                  {reminders.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>
                        No reminders scheduled yet.
                      </td>
                    </tr>
                  ) : (
                    reminders.map((r) => (
                      <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace' }}>{r.phone_masked}</td>
                        <td style={{ padding: '12px 16px', fontWeight: 600 }}>{r.task}</td>
                        <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>{formatIST(r.remind_at_utc)}</td>
                        <td style={{ padding: '12px 16px', textTransform: 'capitalize' }}>{r.repeat}</td>
                        <td style={{ padding: '12px 16px' }}>{getStatusBadge(r.status)}</td>
                        <td style={{ padding: '12px 16px' }}>{r.attempts} / 3</td>
                        <td style={{ padding: '12px 16px', whiteSpace: 'nowrap', color: '#64748b' }}>{formatIST(r.created_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
export default Admin
