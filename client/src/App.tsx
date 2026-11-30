import { useEffect, useState } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import Navbar from './components/Navbar'
import Demo from './pages/Demo'
import Admin from './pages/Admin'
import WebRtcCall from './pages/WebRtcCall'
import { ReminderAlarm } from './components/ReminderAlarm'
import { useReminderNotifications } from './hooks/useReminderNotifications'
import { RtcCallProvider } from './context/RtcCallContext'
import { GlobalIncomingCallBanner } from './components/GlobalIncomingCallBanner'

function getSubscribedPhones(): string {
  const demoPhone = sessionStorage.getItem('hellohelp_demo_phone')?.trim() || '+919876543210'
  const rtcId = sessionStorage.getItem('hellohelp_rtc_id')?.trim() || ''
  const unique = Array.from(new Set([demoPhone, rtcId].filter(Boolean)))
  return unique.join(',')
}

export default function App() {
  const [phones, setPhones] = useState(getSubscribedPhones)
  const { alarms, dismissAlarm, dismissAllAlarms } = useReminderNotifications(phones, false)

  useEffect(() => {
    const syncPhones = () => setPhones(getSubscribedPhones())
    window.addEventListener('hellohelp:caller-updated', syncPhones)
    window.addEventListener('storage', syncPhones)
    return () => {
      window.removeEventListener('hellohelp:caller-updated', syncPhones)
      window.removeEventListener('storage', syncPhones)
    }
  }, [])

  return (
    <RtcCallProvider>
      <div className="hh-app">
        <ReminderAlarm
          alarms={alarms}
          onDismiss={dismissAlarm}
          onDismissAll={dismissAllAlarms}
        />
        <Navbar />
        <GlobalIncomingCallBanner />
        <Routes>
          <Route path="/demo" element={<Demo />} />
          <Route path="/webrtc" element={<WebRtcCall />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/" element={<Navigate to="/demo" replace />} />
          <Route path="*" element={<Navigate to="/demo" replace />} />
        </Routes>
      </div>
    </RtcCallProvider>
  )
}
