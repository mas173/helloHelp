import { Routes, Route, Navigate } from 'react-router-dom'
import Demo from './pages/Demo'
import Admin from './pages/Admin'

export default function App() {
  return (
    <Routes>
      <Route path="/demo" element={<Demo />} />
      <Route path="/admin" element={<Admin />} />
      <Route path="/" element={<Navigate to="/demo" replace />} />
      <Route path="*" element={<Navigate to="/demo" replace />} />
    </Routes>
  )
}
