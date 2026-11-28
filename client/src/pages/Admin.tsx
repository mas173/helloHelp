import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'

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

const STORAGE_KEY = 'hellohelp_api_key'

export const Admin: React.FC = () => {
  const [apiKey, setApiKey] = useState<string>(() => sessionStorage.getItem(STORAGE_KEY) || '')
  const [apiKeyInput, setApiKeyInput] = useState<string>(() => sessionStorage.getItem(STORAGE_KEY) || '')
  const [showKey, setShowKey] = useState(false)

  const [activeTab, setActiveTab] = useState<Tab>('calls')
  const [calls, setCalls] = useState<CallLog[]>([])
  const [reminders, setReminders] = useState<ReminderLog[]>([])
  const [contacts, setContacts] = useState<ContactLog[]>([])
  const [alerts, setAlerts] = useState<AlertLog[]>([])
  const [alertCounts, setAlertCounts] = useState<Record<string, number>>({})

  const [safetyFilter, setSafetyFilter] = useState<string>('')
  const [reminderStatusFilter, setReminderStatusFilter] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [selectedCall, setSelectedCall] = useState<CallLog | null>(null)

  const [loading, setLoading] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [newContact, setNewContact] = useState({
    user_phone: '',
    phone: '',
    name: '',
    relationship: '',
    priority: '1',
    consent: true,
  })
  const [outboundTo, setOutboundTo] = useState('')
  const [callingOutbound, setCallingOutbound] = useState(false)

  const headers = useCallback((key: string) => ({ 'x-api-key': key }), [])

  const fetchTab = useCallback(async (key: string, tab: Tab, safety: string) => {
    if (!key) return
    if (tab === 'calls') {
      const url = safety
        ? `/api/calls?limit=50&safety_flag=${encodeURIComponent(safety)}`
        : '/api/calls?limit=50'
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
  }, [headers])

  const fetchAll = useCallback(async (key: string, safety: string) => {
    if (!key) return
    setLoading(true)
    setError(null)
    try {
      const callsUrl = safety
        ? `/api/calls?limit=50&safety_flag=${encodeURIComponent(safety)}`
        : '/api/calls?limit=50'

      const [callsRes, remindersRes, contactsRes, alertsRes] = await Promise.all([
        fetch(callsUrl, { headers: headers(key) }),
        fetch('/api/reminders?limit=50', { headers: headers(key) }),
        fetch('/api/contacts', { headers: headers(key) }),
        fetch('/api/alerts', { headers: headers(key) }),
      ])

      const firstFailed = [callsRes, remindersRes, contactsRes, alertsRes].find((r) => !r.ok)
      if (firstFailed) {
        const body = await firstFailed.json().catch(() => ({})) as { message?: string; error?: string }
        const detail = body.message || body.error || firstFailed.statusText
        throw new Error(`HTTP ${firstFailed.status}: ${detail}`)
      }

      const [callsData, remindersData, contactsData, alertsData] = await Promise.all([
        callsRes.json(),
        remindersRes.json(),
        contactsRes.json(),
        alertsRes.json(),
      ])

      setCalls(callsData.data || [])
      setReminders(remindersData.data || [])
      setContacts(contactsData.data || [])
      setAlerts(alertsData.data || [])
      setAlertCounts(alertsData.counts24h || {})
      setLastUpdated(new Date())
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch dashboard data')
    } finally {
      setLoading(false)
    }
  }, [headers])

  useEffect(() => {
    if (!apiKey) return
    sessionStorage.setItem(STORAGE_KEY, apiKey)
    fetchAll(apiKey, safetyFilter)
    const interval = setInterval(() => {
      fetchTab(apiKey, activeTab, safetyFilter)
        .then(() => setLastUpdated(new Date()))
        .catch(() => { /* background refresh errors surfaced on manual refresh */ })
    }, 30000)
    return () => clearInterval(interval)
  }, [apiKey, safetyFilter, activeTab, fetchAll, fetchTab])

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = apiKeyInput.trim()
    if (!trimmed) return
    setNotice(null)
    setError(null)
    if (trimmed === apiKey) {
      fetchAll(trimmed, safetyFilter)
    } else {
      setApiKey(trimmed)
    }
  }

  const handleDisconnect = () => {
    sessionStorage.removeItem(STORAGE_KEY)
    setApiKey('')
    setApiKeyInput('')
    setCalls([])
    setReminders([])
    setContacts([])
    setAlerts([])
    setAlertCounts({})
    setError(null)
    setNotice(null)
    setLastUpdated(null)
  }

  const formatIST = (utcString: string | null) => {
    if (!utcString) return '-'
    const d = new Date(utcString)
    return (
      d.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }) + ' IST'
    )
  }

  const formatCost = (cost: number | null) =>
    cost === null || cost === undefined ? '-' : `₹${Number(cost).toFixed(2)}`

  const filteredCalls = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return calls
    return calls.filter(
      (c) =>
        (c.phone_masked || '').toLowerCase().includes(q) ||
        (c.summary || '').toLowerCase().includes(q) ||
        c.language.toLowerCase().includes(q)
    )
  }, [calls, searchQuery])

  const filteredReminders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return reminders.filter((r) => {
      if (reminderStatusFilter && r.status !== reminderStatusFilter) return false
      if (!q) return true
      return (
        r.phone_masked.toLowerCase().includes(q) ||
        r.task.toLowerCase().includes(q)
      )
    })
  }, [reminders, reminderStatusFilter, searchQuery])

  const totalCost = useMemo(
    () => calls.reduce((sum, c) => sum + (Number(c.cost_inr) || 0), 0),
    [calls]
  )
  const safetyFlaggedCount = useMemo(
    () => calls.filter((c) => Boolean(c.safety_flag)).length,
    [calls]
  )
  const pendingRemindersCount = useMemo(
    () => reminders.filter((r) => r.status === 'pending').length,
    [reminders]
  )
  const consentingContactsCount = useMemo(
    () => contacts.filter((c) => c.consent).length,
    [contacts]
  )
  const totalAlerts24h = useMemo(
    () => Object.values(alertCounts).reduce((sum, n) => sum + n, 0),
    [alertCounts]
  )

  const downloadBlob = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', filename)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const exportCSV = () => {
    if (activeTab === 'calls') {
      const header = 'ID,Phone,Started At (IST),Duration (s),Language,Safety Flag,Turns,Cost (INR),Summary\n'
      const rows = filteredCalls
        .map(
          (c) =>
            `"${c.id}","${c.phone_masked || ''}","${formatIST(c.started_at)}","${c.duration_seconds || 0}","${c.language}","${c.safety_flag || 'none'}","${c.turn_count}","${c.cost_inr ?? ''}","${(c.summary || '').replace(/"/g, '""')}"`
        )
        .join('\n')
      downloadBlob(header + rows, 'hellohelp-calls.csv')
    } else if (activeTab === 'reminders') {
      const header = 'ID,Phone,Task,Scheduled Time (IST),Repeat,Status,Attempts,Created (IST)\n'
      const rows = filteredReminders
        .map(
          (r) =>
            `"${r.id}","${r.phone_masked}","${r.task.replace(/"/g, '""')}","${formatIST(r.remind_at_utc)}","${r.repeat}","${r.status}","${r.attempts}","${formatIST(r.created_at)}"`
        )
        .join('\n')
      downloadBlob(header + rows, 'hellohelp-reminders.csv')
    }
  }

  const addContact = async (e: React.FormEvent) => {
    e.preventDefault()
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
      setNotice(`Trusted contact "${data.name}" added.`)
      setNewContact({ user_phone: '', phone: '', name: '', relationship: '', priority: '1', consent: true })
      await fetchTab(apiKey, 'contacts', safetyFilter)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to add contact')
    }
  }

  const deleteContact = async (id: string, name: string) => {
    if (!window.confirm(`Delete trusted contact ${name}?`)) return
    setError(null)
    const res = await fetch(`/api/contacts/${id}`, { method: 'DELETE', headers: headers(apiKey) })
    if (!res.ok) {
      setError(`Failed to delete contact (HTTP ${res.status})`)
      return
    }
    setNotice(`Trusted contact "${name}" deleted.`)
    await fetchTab(apiKey, 'contacts', safetyFilter)
  }

  const toggleConsent = async (c: ContactLog) => {
    setError(null)
    const res = await fetch(`/api/contacts/${c.id}`, {
      method: 'PATCH',
      headers: { ...headers(apiKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({ consent: !c.consent }),
    })
    if (!res.ok) {
      setError(`Failed to update consent (HTTP ${res.status})`)
      return
    }
    await fetchTab(apiKey, 'contacts', safetyFilter)
  }

  const placeTestCall = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!outboundTo.trim()) return
    setError(null)
    setNotice(null)
    setCallingOutbound(true)
    try {
      const res = await fetch('/api/call/outbound', {
        method: 'POST',
        headers: { ...headers(apiKey), 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: outboundTo.trim() }),
      })
      const data = await res.json().catch(() => ({})) as {
        callSid?: string
        toMasked?: string
        status?: string
        message?: string
        error?: string
      }
      if (!res.ok) {
        throw new Error(data.message || data.error || `HTTP ${res.status}`)
      }
      setNotice(`Outbound Exotel call queued to ${data.toMasked || outboundTo} (CallSid: ${data.callSid}, status: ${data.status}).`)
      setOutboundTo('')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Outbound call failed')
    } finally {
      setCallingOutbound(false)
    }
  }

  const getSafetyBadge = (flag: string | null) => {
    if (!flag) return <span className="hh-badge hh-badge-neutral">None</span>
    const map: Record<string, { cls: string; label: string }> = {
      emergency: { cls: 'hh-badge hh-badge-danger', label: 'Emergency (112)' },
      scam: { cls: 'hh-badge hh-badge-brand', label: 'Scam Warning' },
      scam_warning: { cls: 'hh-badge hh-badge-brand', label: 'Scam Warning' },
      otp_warning: { cls: 'hh-badge hh-badge-warning', label: 'OTP Blocked' },
      medicine: { cls: 'hh-badge hh-badge-info', label: 'Medicine Advice' },
      medicine_disclaimer: { cls: 'hh-badge hh-badge-info', label: 'Medicine Advice' },
    }
    const entry = map[flag] || { cls: 'hh-badge hh-badge-neutral', label: flag }
    return <span className={entry.cls}>{entry.label}</span>
  }

  const getStatusBadge = (status: string) => {
    const map: Record<string, string> = {
      pending: 'hh-badge hh-badge-info',
      calling: 'hh-badge hh-badge-warning',
      called: 'hh-badge hh-badge-success',
      missed: 'hh-badge hh-badge-danger',
      cancelled: 'hh-badge hh-badge-neutral',
    }
    return (
      <span className={map[status] || 'hh-badge hh-badge-neutral'} style={{ textTransform: 'capitalize' }}>
        {status}
      </span>
    )
  }

  return (
    <main className="hh-container">
      {/* Page Header */}
      <div className="hh-admin-header">
        <div>
          <h1 className="hh-page-title">Caregiver &amp; Operations Dashboard</h1>
          <p className="hh-page-subtitle">
            Monitor call summaries, AI costs, safety flags, medicine reminders, trusted contacts, and provider health.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {lastUpdated && (
            <span className="hh-muted" style={{ fontSize: 'var(--text-xs)' }}>
              Updated {lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
          <Link to="/demo" className="hh-btn hh-btn-secondary" style={{ textDecoration: 'none' }}>
            Voice Demo
          </Link>
          {apiKey && (
            <button
              type="button"
              className="hh-btn hh-btn-primary"
              onClick={() => fetchAll(apiKey, safetyFilter)}
              disabled={loading}
            >
              {loading ? 'Refreshing...' : 'Refresh All'}
            </button>
          )}
        </div>
      </div>

      {/* API Key Connection Bar */}
      <form
        onSubmit={handleConnect}
        className="hh-card"
        style={{
          padding: 'var(--space-4) var(--space-5)',
          marginBottom: 'var(--space-5)',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-3)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <span className={apiKey ? 'hh-badge hh-badge-success' : 'hh-badge hh-badge-neutral'}>
            ● {apiKey ? 'Connected' : 'Not Connected'}
          </span>
          <label htmlFor="admin-api-key" style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            Admin API Key
          </label>
        </div>

        <div style={{ flex: 1, minWidth: 240, display: 'flex', gap: 'var(--space-2)' }}>
          <input
            id="admin-api-key"
            type={showKey ? 'text' : 'password'}
            className="hh-input hh-mono"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder="Enter API_KEY from .env"
            autoComplete="off"
          />
          <button
            type="button"
            className="hh-btn hh-btn-secondary"
            onClick={() => setShowKey((prev) => !prev)}
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
          >
            {showKey ? 'Hide' : 'Show'}
          </button>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button type="submit" className="hh-btn hh-btn-primary" disabled={!apiKeyInput.trim()}>
            {apiKey && apiKeyInput.trim() === apiKey ? 'Reload' : 'Connect'}
          </button>
          {apiKey && (
            <button type="button" className="hh-btn hh-btn-secondary" onClick={handleDisconnect}>
              Disconnect
            </button>
          )}
        </div>
      </form>

      {error && (
        <div className="hh-banner hh-banner-danger" role="alert" style={{ marginBottom: 'var(--space-4)' }}>
          <span>
            <strong>Request failed:</strong> {error}
          </span>
          <button type="button" className="hh-btn hh-btn-secondary" style={{ minHeight: 30, padding: '2px 10px' }} onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="hh-banner hh-banner-success" role="status" style={{ marginBottom: 'var(--space-4)' }}>
          <span>{notice}</span>
          <button type="button" className="hh-btn hh-btn-secondary" style={{ minHeight: 30, padding: '2px 10px' }} onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Summary Cards */}
      <section className="hh-kpi-grid" aria-label="Dashboard summary metrics">
        <div className="hh-kpi-card">
          <div className="hh-kpi-label">Recent Calls</div>
          <div className="hh-kpi-value">{calls.length}</div>
          <div className="hh-kpi-note">
            {safetyFlaggedCount > 0 ? `${safetyFlaggedCount} safety-flagged` : 'No safety flags in view'}
          </div>
        </div>

        <div className="hh-kpi-card">
          <div className="hh-kpi-label">Estimated AI Cost</div>
          <div className="hh-kpi-value">₹{totalCost.toFixed(2)}</div>
          <div className="hh-kpi-note">STT + TTS + Gemini (Exotel separate)</div>
        </div>

        <div className="hh-kpi-card">
          <div className="hh-kpi-label">Pending Reminders</div>
          <div className="hh-kpi-value">{pendingRemindersCount}</div>
          <div className="hh-kpi-note">{reminders.length} total scheduled records</div>
        </div>

        <div className="hh-kpi-card">
          <div className="hh-kpi-label">Trusted Contacts &amp; Alerts</div>
          <div className="hh-kpi-value">
            {consentingContactsCount}{' '}
            <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-text-muted)' }}>
              consenting
            </span>
          </div>
          <div className="hh-kpi-note">
            {totalAlerts24h === 0 ? '0 provider alerts in 24h' : `${totalAlerts24h} provider failures in 24h`}
          </div>
        </div>
      </section>

      {/* Main Tabbed Workspace */}
      {!apiKey ? (
        <section className="hh-card hh-card-pad" style={{ textAlign: 'center', padding: 'var(--space-8)' }}>
          <h2 className="hh-section-title" style={{ marginBottom: 'var(--space-2)' }}>
            Enter your Admin API Key to view caregiver records
          </h2>
          <p className="hh-muted" style={{ maxWidth: 520, margin: '0 auto' }}>
            All routes under <code>/api/*</code> require your <code>API_KEY</code>. Full transcripts are never stored or displayed here — only masked phone numbers, call summaries, reminders, and trusted contacts.
          </p>
        </section>
      ) : (
        <section className="hh-card" style={{ overflow: 'hidden' }}>
          {/* Tabs */}
          <div className="hh-tabs" role="tablist" aria-label="Dashboard sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'calls'}
              className={`hh-tab${activeTab === 'calls' ? ' active' : ''}`}
              onClick={() => setActiveTab('calls')}
            >
              Voice Calls <span className="hh-tab-count">{calls.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'reminders'}
              className={`hh-tab${activeTab === 'reminders' ? ' active' : ''}`}
              onClick={() => setActiveTab('reminders')}
            >
              Outbound Reminders <span className="hh-tab-count">{reminders.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'contacts'}
              className={`hh-tab${activeTab === 'contacts' ? ' active' : ''}`}
              onClick={() => setActiveTab('contacts')}
            >
              Trusted Contacts <span className="hh-tab-count">{contacts.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'alerts'}
              className={`hh-tab${activeTab === 'alerts' ? ' active' : ''}`}
              onClick={() => setActiveTab('alerts')}
            >
              Provider Alerts{' '}
              <span
                className="hh-tab-count"
                style={totalAlerts24h > 0 ? { background: 'var(--color-danger-soft)', color: 'var(--color-danger-text)' } : undefined}
              >
                {alerts.length}
              </span>
            </button>
          </div>

          {/* Contextual Toolbar */}
          {(activeTab === 'calls' || activeTab === 'reminders') && (
            <div className="hh-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap', flex: 1 }}>
                <div style={{ minWidth: 220, flex: '1 1 220px', maxWidth: 340 }}>
                  <input
                    type="search"
                    className="hh-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={activeTab === 'calls' ? 'Search masked phone, summary, language...' : 'Search masked phone or task...'}
                    aria-label="Filter records"
                  />
                </div>

                {activeTab === 'calls' ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <label htmlFor="safety-filter" style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                      Safety:
                    </label>
                    <select
                      id="safety-filter"
                      className="hh-select"
                      style={{ width: 'auto', minWidth: 150 }}
                      value={safetyFilter}
                      onChange={(e) => setSafetyFilter(e.target.value)}
                    >
                      <option value="">All Flags</option>
                      <option value="emergency">Emergency</option>
                      <option value="scam">Scam</option>
                      <option value="otp_warning">OTP Warning</option>
                      <option value="medicine">Medicine</option>
                    </select>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <label htmlFor="status-filter" style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                      Status:
                    </label>
                    <select
                      id="status-filter"
                      className="hh-select"
                      style={{ width: 'auto', minWidth: 150 }}
                      value={reminderStatusFilter}
                      onChange={(e) => setReminderStatusFilter(e.target.value)}
                    >
                      <option value="">All Statuses</option>
                      <option value="pending">Pending</option>
                      <option value="calling">Calling</option>
                      <option value="called">Called</option>
                      <option value="missed">Missed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                )}
              </div>

              <button type="button" className="hh-btn hh-btn-secondary" onClick={exportCSV}>
                Export CSV
              </button>
            </div>
          )}

          {/* Content */}
          {loading && calls.length === 0 && reminders.length === 0 && contacts.length === 0 ? (
            <div className="hh-empty">Loading records from Supabase...</div>
          ) : activeTab === 'calls' ? (
            <div className="hh-table-wrap">
              <table className="hh-table">
                <thead>
                  <tr>
                    <th>Started (IST)</th>
                    <th>Caller</th>
                    <th>Duration</th>
                    <th>Language</th>
                    <th>Safety Flag</th>
                    <th>Turns</th>
                    <th>AI Cost</th>
                    <th>Summary</th>
                    <th aria-label="Details"></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCalls.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="hh-empty">
                        No call logs match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredCalls.map((c) => (
                      <tr key={c.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatIST(c.started_at)}</td>
                        <td className="hh-mono">{c.phone_masked || 'Unknown'}</td>
                        <td>{c.duration_seconds !== null ? `${c.duration_seconds}s` : '-'}</td>
                        <td>
                          <span className="hh-badge hh-badge-neutral" style={{ textTransform: 'uppercase' }}>
                            {c.language}
                          </span>
                        </td>
                        <td>{getSafetyBadge(c.safety_flag)}</td>
                        <td>{c.turn_count}</td>
                        <td
                          style={{ whiteSpace: 'nowrap', fontWeight: 600 }}
                          title={`STT ${(c.stt_seconds ?? 0).toFixed(1)}s · TTS ${c.tts_chars ?? 0} chars · Gemini ${(c.gemini_input_tokens ?? 0) + (c.gemini_output_tokens ?? 0)} tokens`}
                        >
                          {formatCost(c.cost_inr)}
                        </td>
                        <td style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.summary || <span className="hh-muted">No summary</span>}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="hh-btn hh-btn-secondary"
                            style={{ minHeight: 32, padding: '4px 10px' }}
                            onClick={() => setSelectedCall(c)}
                          >
                            Details
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : activeTab === 'reminders' ? (
            <div>
              <form
                onSubmit={placeTestCall}
                style={{
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: 'var(--space-3)',
                  flexWrap: 'wrap',
                  padding: 'var(--space-4) var(--space-5)',
                  borderBottom: '1px solid var(--color-border)',
                  background: 'var(--color-bg)',
                }}
              >
                <div style={{ flex: '1 1 240px', maxWidth: 320 }}>
                  <label htmlFor="outbound-call-phone" className="hh-label">
                    Test Exotel Outbound Call (Mobile Number)
                  </label>
                  <input
                    id="outbound-call-phone"
                    type="tel"
                    className="hh-input hh-mono"
                    placeholder="e.g. 09876543210 or +919876543210"
                    value={outboundTo}
                    onChange={(e) => setOutboundTo(e.target.value)}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="hh-btn hh-btn-primary"
                  disabled={callingOutbound || !outboundTo.trim()}
                >
                  {callingOutbound ? 'Dialing...' : 'Place Outbound Call'}
                </button>
                <span className="hh-muted" style={{ fontSize: 'var(--text-xs)' }}>
                  Calls the mobile number via Exotel and routes to your configured Exotel App ID.
                </span>
              </form>
              <div className="hh-table-wrap">
              <table className="hh-table">
                <thead>
                  <tr>
                    <th>Caller (Masked)</th>
                    <th>Task</th>
                    <th>Scheduled Time (IST)</th>
                    <th>Repeat</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Created (IST)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReminders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="hh-empty">
                        No reminders match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredReminders.map((r) => (
                      <tr key={r.id}>
                        <td className="hh-mono">{r.phone_masked}</td>
                        <td style={{ fontWeight: 600 }}>{r.task}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatIST(r.remind_at_utc)}</td>
                        <td style={{ textTransform: 'capitalize' }}>{r.repeat}</td>
                        <td>{getStatusBadge(r.status)}</td>
                        <td>{r.attempts} / 3</td>
                        <td style={{ whiteSpace: 'nowrap', color: 'var(--color-text-muted)' }}>
                          {formatIST(r.created_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </div>
          ) : activeTab === 'contacts' ? (
            <div style={{ padding: 'var(--space-5)' }}>
              <form className="hh-contact-form" onSubmit={addContact}>
                <div>
                  <label htmlFor="contact-user-phone" className="hh-label">Caller Phone</label>
                  <input
                    id="contact-user-phone"
                    className="hh-input"
                    placeholder="+919876543210"
                    value={newContact.user_phone}
                    onChange={(e) => setNewContact({ ...newContact, user_phone: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="contact-name" className="hh-label">Contact Name</label>
                  <input
                    id="contact-name"
                    className="hh-input"
                    placeholder="e.g. Sunita"
                    value={newContact.name}
                    onChange={(e) => setNewContact({ ...newContact, name: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="contact-phone" className="hh-label">Contact Phone</label>
                  <input
                    id="contact-phone"
                    className="hh-input"
                    placeholder="+919811122233"
                    value={newContact.phone}
                    onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="contact-rel" className="hh-label">Relationship</label>
                  <input
                    id="contact-rel"
                    className="hh-input"
                    placeholder="e.g. Daughter"
                    value={newContact.relationship}
                    onChange={(e) => setNewContact({ ...newContact, relationship: e.target.value })}
                  />
                </div>
                <div>
                  <label htmlFor="contact-priority" className="hh-label">Priority (1–10)</label>
                  <input
                    id="contact-priority"
                    className="hh-input"
                    type="number"
                    min={1}
                    max={10}
                    value={newContact.priority}
                    onChange={(e) => setNewContact({ ...newContact, priority: e.target.value })}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--text-sm)', fontWeight: 600, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={newContact.consent}
                      onChange={(e) => setNewContact({ ...newContact, consent: e.target.checked })}
                    />
                    Consent
                  </label>
                  <button type="submit" className="hh-btn hh-btn-primary">
                    Add Contact
                  </button>
                </div>
              </form>

              <p className="hh-muted" style={{ margin: '0 0 var(--space-4) 0' }}>
                Only consenting contacts are called during escalation (lowest priority number first). Raw phone numbers are never returned by the API.
              </p>

              {contacts.length === 0 ? (
                <div className="hh-empty">No trusted contacts configured yet.</div>
              ) : (
                <div className="hh-table-wrap">
                  <table className="hh-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Contact Phone</th>
                        <th>Relationship</th>
                        <th>Caller</th>
                        <th>Priority</th>
                        <th>Consent</th>
                        <th aria-label="Actions"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {contacts.map((c) => (
                        <tr key={c.id}>
                          <td style={{ fontWeight: 600 }}>{c.name}</td>
                          <td className="hh-mono">{c.phone_masked}</td>
                          <td>{c.relationship || '-'}</td>
                          <td className="hh-mono">{c.user_phone_masked}</td>
                          <td>{c.priority}</td>
                          <td>
                            <button
                              type="button"
                              onClick={() => toggleConsent(c)}
                              className={c.consent ? 'hh-badge hh-badge-success' : 'hh-badge hh-badge-neutral'}
                              style={{ border: '1px solid var(--color-border)', cursor: 'pointer' }}
                            >
                              {c.consent ? 'Consented' : 'No Consent'}
                            </button>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="hh-btn hh-btn-danger-ghost"
                              onClick={() => deleteContact(c.id, c.name)}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div style={{ padding: 'var(--space-5)' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 'var(--space-3)',
                  flexWrap: 'wrap',
                  marginBottom: 'var(--space-4)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                  <span className="hh-muted" style={{ fontWeight: 600 }}>24h Failures:</span>
                  {Object.keys(alertCounts).length === 0 ? (
                    <span className="hh-badge hh-badge-success">All providers healthy</span>
                  ) : (
                    Object.entries(alertCounts).map(([provider, count]) => (
                      <span key={provider} className="hh-badge hh-badge-danger">
                        {provider.toUpperCase()}: {count}
                      </span>
                    ))
                  )}
                </div>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                  Stored in memory (ring buffer of 100 events; clears on server restart).
                </span>
              </div>

              {alerts.length === 0 ? (
                <div className="hh-empty">No provider failures recorded.</div>
              ) : (
                <div className="hh-table-wrap">
                  <table className="hh-table">
                    <thead>
                      <tr>
                        <th>When (IST)</th>
                        <th>Provider</th>
                        <th>Call ID</th>
                        <th>Failure Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {alerts.map((a, i) => (
                        <tr key={`${a.at}-${i}`}>
                          <td style={{ whiteSpace: 'nowrap' }}>{formatIST(a.at)}</td>
                          <td>
                            <span className="hh-badge hh-badge-danger" style={{ textTransform: 'uppercase' }}>
                              {a.provider}
                            </span>
                          </td>
                          <td className="hh-mono">{a.callId}</td>
                          <td>{a.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Call Detail Modal */}
      {selectedCall && (
        <div
          className="hh-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="call-detail-title"
          onClick={() => setSelectedCall(null)}
        >
          <div className="hh-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
              <div>
                <h2 id="call-detail-title" className="hh-section-title">Call Summary &amp; Usage</h2>
                <div className="hh-muted" style={{ marginTop: 2 }}>{formatIST(selectedCall.started_at)}</div>
              </div>
              <button type="button" className="hh-btn hh-btn-secondary" style={{ minHeight: 34, padding: '4px 12px' }} onClick={() => setSelectedCall(null)}>
                Close
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-3)', marginBottom: 'var(--space-4)' }}>
              <div style={{ padding: 'var(--space-3)', background: 'var(--color-bg)', borderRadius: 'var(--radius-md)' }}>
                <div className="hh-kpi-label">Caller</div>
                <div className="hh-mono" style={{ marginTop: 4, fontWeight: 600 }}>{selectedCall.phone_masked || 'Unknown'}</div>
              </div>
              <div style={{ padding: 'var(--space-3)', background: 'var(--color-bg)', borderRadius: 'var(--radius-md)' }}>
                <div className="hh-kpi-label">Duration &amp; Turns</div>
                <div style={{ marginTop: 4, fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                  {selectedCall.duration_seconds !== null ? `${selectedCall.duration_seconds}s` : '-'} · {selectedCall.turn_count} turns
                </div>
              </div>
              <div style={{ padding: 'var(--space-3)', background: 'var(--color-bg)', borderRadius: 'var(--radius-md)' }}>
                <div className="hh-kpi-label">Language &amp; Safety</div>
                <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="hh-badge hh-badge-neutral" style={{ textTransform: 'uppercase' }}>{selectedCall.language}</span>
                  {getSafetyBadge(selectedCall.safety_flag)}
                </div>
              </div>
              <div style={{ padding: 'var(--space-3)', background: 'var(--color-bg)', borderRadius: 'var(--radius-md)' }}>
                <div className="hh-kpi-label">Estimated AI Cost</div>
                <div style={{ marginTop: 4, fontWeight: 700, fontSize: 'var(--text-lg)' }}>{formatCost(selectedCall.cost_inr)}</div>
              </div>
            </div>

            <div style={{ marginBottom: 'var(--space-4)' }}>
              <div className="hh-kpi-label" style={{ marginBottom: 'var(--space-1)' }}>Summary</div>
              <div
                style={{
                  padding: 'var(--space-3) var(--space-4)',
                  background: 'var(--color-bg)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                  fontSize: 'var(--text-sm)',
                  lineHeight: 'var(--leading-relaxed)',
                }}
              >
                {selectedCall.summary || 'No summary recorded for this call.'}
              </div>
            </div>

            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', borderTop: '1px solid var(--color-border)', paddingTop: 'var(--space-3)' }}>
              Usage breakdown: STT {(selectedCall.stt_seconds ?? 0).toFixed(1)}s · TTS {selectedCall.tts_chars ?? 0} chars · Gemini {selectedCall.gemini_input_tokens ?? 0} in / {selectedCall.gemini_output_tokens ?? 0} out tokens.
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

export default Admin
