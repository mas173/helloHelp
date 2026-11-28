import { Routes, Route, Navigate } from 'react-router-dom'
import Navbar from './components/Navbar'
import Demo from './pages/Demo'
import Admin from './pages/Admin'
import WebRtcCall from './pages/WebRtcCall'

export default function App() {
  return (
    <div className="hh-app">
      <Navbar />
      <Routes>
        <Route path="/demo" element={<Demo />} />
        <Route path="/webrtc" element={<WebRtcCall />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/" element={<Navigate to="/demo" replace />} />
        <Route path="*" element={<Navigate to="/demo" replace />} />
      </Routes>
    </div>
  )
}
