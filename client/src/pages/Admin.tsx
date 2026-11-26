import React, { useState, useEffect, useCallback } from 'react'

interface CallLog {
  id: string
  phone_masked: string | null
  started_at: string
  ended_at: string | null
  duration_seconds: number | null
  summary: string | null
  language: string
  safety_flag: string | null
  turn_count: number
  stt_seconds: number | null
  tts_chars: number | null
  gemini_input_tokens: number | null
  gemini_output_tokens: number | null
  cost_inr: number | null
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

interface ContactLog {
  id: string
  user_phone_masked: string
  phone_masked: string
  name: string
  relationship: string | null
  priority: number
  consent: boolean
  created_at: string
}

interface AlertLog {
  provider: string
  callId: string
  message: string
  at: string
}

type Tab = 'calls' | 'reminders' | 'contacts' | 'alerts'

export const Admin: React.FC = () => {
  const [apiKey, setApiKey] = useState<string>(() => sessionStorage.getItem('hellohelp_api_key') || '')
  const [activeTab, setActiveTab] = useState<Tab>('calls')
  const [calls, setCalls] = useState<CallLog[]>([])
  const [reminders, setReminders] = useState<ReminderLog[]>([])
  const [contacts, setContacts] = useState<ContactLog[]>([])
  const [alerts, setAlerts] = useState<AlertLog[]>([])
  const [alertCounts, setAlertCounts] = useState<Record<string, number>>({})
  const [safetyFilter, setSafetyFilter] = useState<string>('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // New-contact form
  const [newContact, setNewContact] = useState({
    user_phone: '',
    phone: '',
    name: '',
    relationship: '',
    priority: '1',
    consent: true,
  })

  const headers = useCallback((key: string) => ({ 'x-api-key': key }), [])

  const fetchLogs = useCallback(async (key: string, tab: Tab, safety: string) => {
    if (!key) return
    setLoading(true)
    setError(null)
    try {
      // NOTE: the API returns { data, count } — an earlier version of
      // this page read data.calls / data.reminders, which do not
      // exist, so the dashboard always showed empty tables.
      if (tab === 'calls') {
        const url = safety ? `/api/calls?limit=50&safety_flag=${encodeURIComponent(safety)}` : '/api/calls?limit=50'
        const res = await fetch(url, { headers: headers(key) })
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`)
        const data = await res.json()
        setCalls(data.data || [])
      } else if (tab === 'reminders') {
        const res = await fetch('/api/reminders?limit=50', { headers: headers(key) })
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`)
        const data = await res.json()
        setReminders(data.data || [])
      } else if (tab === 'contacts') {
        const res = await fetch('/api/contacts', { headers: headers(key) })
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`)
        const data = await res.json()
        setContacts(data.data || [])
      } else {
        const res = await fetch('/api/alerts', { headers: headers(key) })
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`)
        const data = await res.json()
        setAlerts(data.data || [])
        setAlertCounts(data.counts24h || {})
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch records')
    } finally {
      setLoading(false)
    }
  }, [headers])

  useEffect(() => {
    if (apiKey) {
      sessionStorage.setItem('hellohelp_api_key', apiKey)
      fetchLogs(apiKey, activeTab, safetyFilter)
      const interval = setInterval(() => fetchLogs(apiKey, activeTab, safetyFilter), 30000)
      return () => clearInterval(interval)
    }
  }, [apiKey, activeTab, safetyFilter, fetchLogs])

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

  const formatCost = (cost: number | null) => (cost === null || cost === undefined ? '-' : `₹${Number(cost).toFixed(2)}`)
  const totalCost = calls.reduce((sum, c) => sum + (c.cost_inr ?? 0), 0)

  const exportCSV = () => {
    if (activeTab === 'calls') {
      const header = 'ID,Phone,Started At (IST),Duration (s),Language,Safety Flag,Turns,Cost (INR),Summary\n'
      const rows = calls.map(c =>
        `"${c.id}","${c.phone_masked || ''}","${formatIST(c.started_at)}","${c.duration_seconds || 0}","${c.language}","${c.safety_flag || 'none'}","${c.turn_count}","${c.cost_inr ?? ''}","${(c.summary || '').replace(/"/g, '""')}"`
      ).join('\n')
      downloadBlob(header + rows, 'hellohelp-calls.csv')
    } else if (activeTab === 'reminders') {
      const header = 'ID,Phone,Task,Scheduled Time (IST),Repeat,Status,Attempts,Created (IST)\n'
      const rows = reminders.map(r =>
        `"${r.id}","${r.phone_masked}","${r.task.replace(/"/g, '""')}","${formatIST(r.remind_at_utc)}","${r.repeat}","${r.status}","${r.attempts}","${formatIST(r.created_at)}"`
      ).join('\n')
      downloadBlob(header + rows, 'hellohelp-reminders.csv')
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

  const addContact = async () => {
    setError(null)
    setNotice(null)
    try {
      const res = await fetch('/api/contacts', {
        method: 'POST',
        headers: { ...headers(apiKey), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_phone: newContact.user_phone,
          phone: newContact.phone,
          name: newContact.name,
          relationship: newContact.relationship || undefined,
          priority: parseInt(newContact.priority, 10) || 1,
          consent: newContact.consent,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      setNotice(`Contact ${data.name} added.`)
      setNewContact({ user_phone: '', phone: '', name: '', relationship: '', priority: '1', consent: true })
      fetchLogs(apiKey, 'contacts', safetyFilter)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to add contact')
    }
  }

  const deleteContact = async (id: string, name: string) => {
    if (!window.confirm(`Delete trusted contact ${name}?`)) return
    const res = await fetch(`/api/contacts/${id}`, { method: 'DELETE', headers: headers(apiKey) })
    if (!res.ok) {
      setError(`Failed to delete contact (HTTP ${res.status})`)
      return
    }
    setNotice(`Contact ${name} deleted.`)
    fetchLogs(apiKey, 'contacts', safetyFilter)
  }

  const toggleConsent = async (c: ContactLog) => {
    const res = await fetch(`/api/contacts/${c.id}`, {
      method: 'PATCH',
      headers: { ...headers(apiKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({ consent: !c.consent }),
    })
    if (!res.ok) {
      setError(`Failed to update consent (HTTP ${res.status})`)
      return
    }
    fetchLogs(apiKey, 'contacts', safetyFilter)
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

  const tabStyle = (tab: Tab): React.CSSProperties => ({
    padding: '10px 20px',
    border: 'none',
    background: 'none',
    cursor: 'pointer',
    fontWeight: 700,
    fontSize: '1rem',
    color: activeTab === tab ? '#0284c7' : '#64748b',
    borderBottom: activeTab === tab ? '3px solid #0284c7' : '3px solid transparent',
    marginBottom: '-2px'
  })

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#f8fafc', padding: '32px 20px', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
          <div>
            <h1 style={{ fontSize: '1.75rem', fontWeight: 700, margin: '0 0 4px 0', color: '#0f172a' }}>
              🎙️ HelloHelp Admin Portal
            </h1>
            <div style={{ color: '#64748b', fontSize: '0.9rem' }}>
              Call summaries, costs, safety flags, reminders and trusted contacts. No full transcripts are shown here — only summaries.
            </div>
          </div>
          <div>
            <a href="/demo" style={{ color: '#0284c7', textDecoration: 'none', fontWeight: 600 }}>
              ← Back to Demo Call
            </a>
          </div>
        </div>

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
            onClick={() => fetchLogs(apiKey, activeTab, safetyFilter)}
            style={{ padding: '8px 16px', backgroundColor: '#0284c7', color: '#ffffff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}
          >
            Refresh Data
          </button>
          {(activeTab === 'calls' || activeTab === 'reminders') && (
            <button
              onClick={exportCSV}
              style={{ padding: '8px 16px', backgroundColor: '#334155', color: '#ffffff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}
            >
              📥 Export CSV
            </button>
          )}
        </div>

        {error && (
          <div style={{ backgroundColor: '#fee2e2', color: '#b91c1c', padding: '12px 16px', borderRadius: '8px', marginBottom: '20px', fontSize: '0.9rem' }}>
            ⚠️ Error: {error} (Ensure API key is valid)
          </div>
        )}
        {notice && (
          <div style={{ backgroundColor: '#dcfce7', color: '#166534', padding: '12px 16px', borderRadius: '8px', marginBottom: '20px', fontSize: '0.9rem' }}>
            {notice}
          </div>
        )}

        {activeTab === 'calls' && (
          <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap' }}>
            <div style={{ backgroundColor: '#ffffff', padding: '12px 16px', borderRadius: '12px', border: '1px solid #e2e8f0', flex: 1, minWidth: '160px' }}>
              <div style={{ color: '#64748b', fontSize: '0.8rem' }}>Calls listed</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{calls.length}</div>
            </div>
            <div style={{ backgroundColor: '#ffffff', padding: '12px 16px', borderRadius: '12px', border: '1px solid #e2e8f0', flex: 1, minWidth: '160px' }}>
              <div style={{ color: '#64748b', fontSize: '0.8rem' }}>Total AI cost (listed calls)</div>
              <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>₹{totalCost.toFixed(2)}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.75rem' }}>Estimate — STT + TTS + Gemini. Exotel charges are separate.</div>
            </div>
            <div style={{ backgroundColor: '#ffffff', padding: '12px 16px', borderRadius: '12px', border: '1px solid #e2e8f0', flex: 1, minWidth: '160px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label style={{ color: '#64748b', fontSize: '0.85rem', fontWeight: 600 }}>Safety:</label>
              <select value={safetyFilter} onChange={(e) => setSafetyFilter(e.target.value)} style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }}>
                <option value="">All</option>
                <option value="emergency">Emergency</option>
                <option value="scam">Scam</option>
                <option value="otp_warning">OTP</option>
                <option value="medicine">Medicine</option>
              </select>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: '8px', borderBottom: '2px solid #e2e8f0', marginBottom: '20px' }}>
          <button onClick={() => setActiveTab('calls')} style={tabStyle('calls')}>📞 Voice Calls ({calls.length})</button>
          <button onClick={() => setActiveTab('reminders')} style={tabStyle('reminders')}>⏰ Outbound Reminders ({reminders.length})</button>
          <button onClick={() => setActiveTab('contacts')} style={tabStyle('contacts')}>👨‍👩‍👧 Trusted Contacts ({contacts.length})</button>
          <button onClick={() => setActiveTab('alerts')} style={tabStyle('alerts')}>⚠️ Alerts ({alerts.length})</button>
        </div>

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
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>AI Cost</th>
                    <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {calls.length === 0 ? (
                    <tr><td colSpan={8} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>No call logs found yet.</td></tr>
                  ) : (
                    calls.map((c) => (
                      <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>{formatIST(c.started_at)}</td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace' }}>{c.phone_masked || 'Unknown'}</td>
                        <td style={{ padding: '12px 16px' }}>{c.duration_seconds ? `${c.duration_seconds}s` : '-'}</td>
                        <td style={{ padding: '12px 16px', textTransform: 'uppercase' }}>{c.language}</td>
                        <td style={{ padding: '12px 16px' }}>{getSafetyBadge(c.safety_flag)}</td>
                        <td style={{ padding: '12px 16px' }}>{c.turn_count}</td>
                        <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }} title={`STT ${(c.stt_seconds ?? 0).toFixed(1)}s · TTS ${c.tts_chars ?? 0} chars · Gemini ${(c.gemini_input_tokens ?? 0) + (c.gemini_output_tokens ?? 0)} tokens`}>
                          {formatCost(c.cost_inr)}
                        </td>
                        <td style={{ padding: '12px 16px', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.summary || '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : activeTab === 'reminders' ? (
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
                    <tr><td colSpan={7} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>No reminders scheduled yet.</td></tr>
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
          ) : activeTab === 'contacts' ? (
            <div style={{ padding: '20px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
                <input placeholder="Elderly caller's phone" value={newContact.user_phone} onChange={(e) => setNewContact({ ...newContact, user_phone: e.target.value })} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', flex: 1, minWidth: '160px' }} />
                <input placeholder="Contact name" value={newContact.name} onChange={(e) => setNewContact({ ...newContact, name: e.target.value })} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', flex: 1, minWidth: '140px' }} />
                <input placeholder="Contact phone" value={newContact.phone} onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', flex: 1, minWidth: '140px' }} />
                <input placeholder="Relationship (e.g. beti)" value={newContact.relationship} onChange={(e) => setNewContact({ ...newContact, relationship: e.target.value })} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', width: '140px' }} />
                <input placeholder="Priority" type="number" min={1} max={10} value={newContact.priority} onChange={(e) => setNewContact({ ...newContact, priority: e.target.value })} style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', width: '80px' }} />
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem', fontWeight: 600, color: '#334155' }}>
                  <input type="checkbox" checked={newContact.consent} onChange={(e) => setNewContact({ ...newContact, consent: e.target.checked })} /> Consent
                </label>
                <button onClick={addContact} style={{ padding: '8px 16px', backgroundColor: '#0284c7', color: '#ffffff', border: 'none', borderRadius: '6px', fontWeight: 600, cursor: 'pointer' }}>
                  Add contact
                </button>
              </div>
              <div style={{ color: '#64748b', fontSize: '0.85rem', marginBottom: '12px' }}>
                Only consenting contacts are used for escalation, lowest priority first. Phone numbers are shown masked — the full number is never displayed here.
              </div>
              {contacts.length === 0 ? (
                <div style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>No trusted contacts yet.</div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                  <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                    <tr>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Name</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Phone</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Relationship</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Caller</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Priority</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Consent</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {contacts.map((c) => (
                      <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px', fontWeight: 600 }}>{c.name}</td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace' }}>{c.phone_masked}</td>
                        <td style={{ padding: '12px 16px' }}>{c.relationship || '-'}</td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace' }}>{c.user_phone_masked}</td>
                        <td style={{ padding: '12px 16px' }}>{c.priority}</td>
                        <td style={{ padding: '12px 16px' }}>
                          <button onClick={() => toggleConsent(c)} style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: c.consent ? '#dcfce7' : '#f1f5f9', color: c.consent ? '#166534' : '#64748b', fontWeight: 600, cursor: 'pointer' }}>
                            {c.consent ? 'Yes' : 'No'}
                          </button>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <button onClick={() => deleteContact(c.id, c.name)} style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #fecaca', backgroundColor: '#ffffff', color: '#b91c1c', fontWeight: 600, cursor: 'pointer' }}>
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            <div style={{ padding: '20px' }}>
              <div style={{ color: '#64748b', fontSize: '0.85rem', marginBottom: '12px' }}>
                Provider failures in the last 24h: {Object.entries(alertCounts).map(([p, n]) => `${p}: ${n}`).join(', ') || 'none'}.
                Alerts are kept in memory and clear on server restart.
              </div>
              {alerts.length === 0 ? (
                <div style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>No provider failures recorded.</div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                  <thead style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                    <tr>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>When (IST)</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Provider</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Call</th>
                      <th style={{ padding: '12px 16px', color: '#475569', fontWeight: 600 }}>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.map((a, i) => (
                      <tr key={`${a.at}-${i}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>{formatIST(a.at)}</td>
                        <td style={{ padding: '12px 16px', fontWeight: 600 }}>{a.provider}</td>
                        <td style={{ padding: '12px 16px', fontFamily: 'monospace' }}>{a.callId}</td>
                        <td style={{ padding: '12px 16px' }}>{a.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
export default Admin
