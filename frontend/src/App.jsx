import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'

// Alamat utama: browser yang pernah login admin diarahkan ke dashboard, lainnya ke halaman customer
function Home() {
  let isAdmin = false
  try { isAdmin = !!localStorage.getItem('sb_admin') } catch { /* ignore */ }
  return <Navigate to={isAdmin ? '/admin' : '/saya'} replace />
}
import Scan from './pages/Scan.jsx'
import Me from './pages/Me.jsx'

// Admin dimuat terpisah agar halaman customer tetap ringan
const Admin = lazy(() => import('./admin/Admin.jsx'))
const Demo = lazy(() => import('./pages/Demo.jsx'))
const Privasi = lazy(() => import('./pages/Privasi.jsx'))
const CrewPov = lazy(() => import('./pages/CrewPov.jsx'))
const PanduanCrew = lazy(() => import('./pages/PanduanCrew.jsx'))

export default function App() {
  return (
    <Routes>
      <Route path="/s/:token" element={<Scan />} />
      <Route path="/saya" element={<Me />} />
      <Route path="/panduan-crew" element={<Suspense fallback={null}><PanduanCrew /></Suspense>} />
      <Route path="/privasi" element={<Suspense fallback={null}><Privasi /></Suspense>} />
      <Route
        path="/admin/*"
        element={
          <Suspense fallback={<div className="p-6 text-center text-sm">Memuat dashboard…</div>}>
            <Admin />
          </Suspense>
        }
      />
      <Route path="/demo/s/:token" element={<Suspense fallback={null}><Demo page="scan" /></Suspense>} />
      <Route path="/demo/crew" element={<Suspense fallback={null}><CrewPov /></Suspense>} />
      <Route path="/demo/saya" element={<Suspense fallback={null}><Demo page="saya" /></Suspense>} />
      <Route path="/demo" element={<Navigate to="/demo/s/baru" replace />} />
      <Route path="/" element={<Home />} />
      <Route path="*" element={<Navigate to="/saya" replace />} />
    </Routes>
  )
}
