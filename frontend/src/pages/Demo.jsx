import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { demoState } from '../api.js'
import { SCENARIOS, resetDemo } from '../demo.js'
import Scan from './Scan.jsx'
import Me from './Me.jsx'

function getAdminToken() { try { return JSON.parse(localStorage.getItem('sb_admin') || 'null')?.token || null } catch { return null } }

/** Pratinjau Customer: hanya untuk admin yang sedang login. Semua data dummy; tidak ada yang tersimpan. */
export default function Demo({ page }) {
  const { token } = useParams()
  const nav = useNavigate()
  const [state, setState] = useState('loading') // loading | ok | denied
  const [run, setRun] = useState(0)
  const current = page === 'saya' ? 'saya' : token

  useEffect(() => {
    const t = getAdminToken()
    if (!t) { setState('denied'); return }
    fetch('/api/admin/preview-config', { headers: { Authorization: `Bearer ${t}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((c) => { demoState.config = c; resetDemo(current); setState('ok') })
      .catch(() => setState('denied'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function go(k) { resetDemo(k); setRun((n) => n + 1); nav(k === 'saya' ? '/demo/saya' : `/demo/s/${k}`) }

  if (state === 'denied') return <Navigate to="/admin" replace />
  if (state === 'loading') return <div className="p-6 text-center text-sm">Menyiapkan pratinjau…</div>
  const prog = demoState.config?.program

  return (
    <div className="min-h-screen bg-[#EFE9E9]">
      <div className="sticky top-0 z-[60] bg-charcoal text-white text-xs">
        <div className="max-w-3xl mx-auto px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold">👁 Pratinjau customer · data dummy, tidak tersimpan</span>
            <Link to="/admin" className="underline whitespace-nowrap">‹ Kembali ke admin</Link>
          </div>
          <div className="mt-2 flex gap-1.5 flex-wrap">
            {SCENARIOS.map(([k, label, hint]) => (
              <button key={k} title={hint} onClick={() => go(k)} className={`whitespace-nowrap rounded-full px-3 py-1.5 font-bold ${current === k ? 'bg-white text-charcoal' : 'bg-white/15'}`}>{label}</button>
            ))}
            <button title="Halaman Stamp & voucher saya" onClick={() => go('saya')} className={`whitespace-nowrap rounded-full px-3 py-1.5 font-bold ${current === 'saya' ? 'bg-white text-charcoal' : 'bg-white/15'}`}>Halaman saya</button>
            <button title="Ulangi animasi skenario ini" onClick={() => go(current)} className="whitespace-nowrap rounded-full px-3 py-1.5 font-bold bg-brand">↻ Ulangi</button>
          </div>
          {prog && !prog.ok && <div className="mt-1 text-[11px] text-yellow-300">⚠ Pengaturan saat ini berbeda dari program resmi — pratinjau menampilkan pengaturan yang sedang aktif.</div>}
        </div>
      </div>
      <div className="max-w-[420px] mx-auto bg-white min-h-screen shadow-xl">
        {page === 'saya' ? <Me key={`saya-${run}`} /> : <Scan key={`${token}-${run}`} />}
      </div>
    </div>
  )
}
