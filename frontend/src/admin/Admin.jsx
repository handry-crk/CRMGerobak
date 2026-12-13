import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { adminApi, getAdmin, setAdmin } from './adminApi.js'
import Ringkasan from './Ringkasan.jsx'
import Outlets from './Outlets.jsx'
import Members from './Members.jsx'
import Vouchers from './Vouchers.jsx'
import Rating from './Rating.jsx'
import Settings from './Settings.jsx'
import AntiFraud from './AntiFraud.jsx'
import Direksi from './Direksi.jsx'
import { Toast, Icon, useNarrow } from './ui.jsx'

function Login({ onLogin }) {
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      const r = await api('/api/admin/login', { method: 'POST', device: false, body: { name, pin } })
      setAdmin({ token: r.token, user: r.user })
      onLogin(r.user)
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <main className="min-h-screen grid place-items-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm">
        <div className="bg-brand text-white rounded-xl p-4 -m-4 mb-4"><div className="text-xs font-bold uppercase opacity-80">Cimol Bojot AA</div><div className="text-xl font-extrabold">Stamp Bojot · Admin</div></div>
        <label className="block text-sm font-bold" htmlFor="adminName">Email</label>
        <input id="adminName" name="adminName" className="input mt-1" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="nama@perusahaan.com" value={name} onChange={(e) => setName(e.target.value)} required />
        <label className="block text-sm font-bold mt-3">PIN</label>
        <input className="input mt-1" type="password" inputMode="numeric" autoComplete="current-password" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value)} required />
        {err && <div className="text-sm text-brand font-bold mt-2">{err}</div>}
        {err && /Email atau PIN/.test(err) && <div className="text-xs text-charcoal/70 mt-1">Email tidak dikenali. Pakai email yang didaftarkan Manager di akunmu. Akun lama yang belum punya email masih bisa memakai nama akun.</div>}
        <button className="btn-primary w-full mt-4" disabled={busy}>Masuk</button>
      </form>
    </main>
  )
}

import Panduan from './Panduan.jsx'
import YangBaru, { UpdateItem } from './YangBaru.jsx'
import Riwayat from './Riwayat.jsx'

const NAV = [
  ['', 'Ringkasan'], ['direksi', 'Report Direksi'], ['outlet', 'Outlet & QR'], ['member', 'Member'], ['voucher', 'Voucher'], ['rating', 'Rating'], ['antifraud', 'Anti-fraud'], ['pengaturan', 'Pengaturan'], ['riwayat', 'Riwayat'], ['panduan', 'Panduan'],
]

export default function Admin() {
  const [user, setUser] = useState(getAdmin()?.user || null)
  const FALLBACK_META = { areas: ['Jakarta', 'Bandung', 'Bekasi', 'Depok', 'Bogor', 'Tangsel', 'Tangerang'], roles: ['Manager', 'Marketing Team Leader', 'CRM Lead', 'Area'] }
  const [meta, setMeta] = useState(FALLBACK_META)
  const [toast, setToast] = useState('')
  const navRef = useRef(null)
  const narrow = useNarrow()
  // Esc menutup jendela (modal) yang paling atas
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { const m = document.querySelectorAll('[data-modal]'); m[m.length - 1]?.click() } }
    document.addEventListener('keydown', onKey); return () => document.removeEventListener('keydown', onKey)
  }, [])
  const loc = useLocation()
  // Tab aktif selalu digulir ke dalam layar (di HP hanya sebagian menu yang muat)
  useEffect(() => {
    const el = navRef.current?.querySelector('[aria-current="page"]')
    el?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [loc.pathname, user?.id])
  const navigate = useNavigate()
  const [upd, setUpd] = useState(null)       // Yang baru: pembaruan sistem + pengumuman
  const [showUpd, setShowUpd] = useState(false)
  const loadUpd = (withPopup) => adminApi('/api/admin/updates').then((u) => { setUpd(u); if (withPopup && u.popup) setShowUpd(true) }).catch(() => {})
  // Log aktivitas: halaman yang dibuka (server mencatat sekali per 30 menit per halaman)
  useEffect(() => {
    if (user) adminApi('/api/admin/activity/page', { method: 'POST', body: { path: loc.pathname } }).catch(() => {})
  }, [loc.pathname, user?.id])

  useEffect(() => {
    if (!user) return
    adminApi('/api/admin/me').then(setUser).catch(() => { setAdmin(null); setUser(null) })
    adminApi('/api/admin/meta').then((m) => setMeta({ ...FALLBACK_META, ...m })).catch(() => {})
    loadUpd(true)
  }, [user?.id])

  function notify(msg) { setToast(msg); setTimeout(() => setToast(''), 2500) }

  // Pop-up: "Sudah dibaca" menandai semua; "Ingatkan saat masuk berikutnya" (juga Esc/klik di luar) menunda ke sesi berikutnya
  function markAllRead() {
    setShowUpd(false)
    adminApi('/api/admin/updates/seen', { method: 'POST' }).then(() => loadUpd(false)).catch(() => {})
  }
  function snoozeUpdates() {
    setShowUpd(false)
    adminApi('/api/admin/updates/snooze', { method: 'POST' }).catch(() => {})
  }
  function openUpdate(x) {
    setShowUpd(false)
    adminApi('/api/admin/updates/seen', { method: 'POST', body: { keys: [x.key] } }).then(() => adminApi('/api/admin/updates/snooze', { method: 'POST' })).then(() => loadUpd(false)).catch(() => {})
  }

  if (!user) return <Login onLogin={setUser} />
  const privileged = ['Manager', 'Marketing Team Leader', 'CRM Lead'].includes(user.role)
  // lead = boleh aksi operasional (Manager & CRM Lead); manager = akses penuh (kelola admin, job)
  const ctx = { user, meta, notify, privileged, lead: privileged, manager: user.role === 'Manager' }

  // Tab aktif dihitung sendiri supaya /admin dan /admin/ sama-sama menyalakan Ringkasan
  const here = loc.pathname.replace(/\/+$/, '')
  const isOn = (p) => here === (p ? `/admin/${p}` : '/admin')
  const actions = (
    <>
          <button className="hbtn" onClick={() => navigate('/admin/yang-baru')} aria-label={`Yang baru${upd?.unread ? `, ${upd.unread} belum dibaca` : ''}`}><Icon name="bell" className="mr-1.5" />Yang baru{upd?.unread ? <span className="ml-1 bg-white text-brand rounded-full px-1.5 font-extrabold">{upd.unread}</span> : null}</button>
          <a className="hbtn" href="/demo/s/baru" aria-label="Lihat sebagai customer" title="Lihat tampilan HP customer dengan data dummy — tidak ada yang tersimpan"><Icon name="eye" className="mr-1.5" /><span className="hidden sm:inline mx-1">Lihat sebagai </span>customer</a>
          {privileged && <a className="hbtn" href="/demo/crew" aria-label="Lihat sebagai crew" title="Simulasi dari balik gerobak: layar HP customer yang dilihat crew dan tindakan yang benar"><Icon name="cart" className="mr-1.5" /><span className="hidden sm:inline mx-1">Lihat sebagai </span>crew</a>}
    </>
  )

  return (
    <div className="min-h-screen bg-[#FAF7F7]">
      <header className="bg-brand text-white">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div><div className="text-[11px] font-bold uppercase">Cimol Bojot AA</div><div className="font-extrabold">Stamp Bojot · Dashboard</div></div>
          {/* Laptop: tombol aksi sejajar judul supaya header cukup dua baris */}
          {!narrow && <div className="flex-1 flex items-center justify-end gap-2 text-xs font-bold">{actions}</div>}
          <div className="flex items-center gap-3 min-w-0">
            <div className="text-right text-xs min-w-0"><div className="font-bold truncate">{user.name}</div><div className="truncate">{user.title || user.role}{user.areas?.length ? ` · ${user.areas.join(', ')}` : ''}</div></div>
            <button className="hbtn text-xs font-bold !bg-transparent border border-white/60 shrink-0" onClick={() => { adminApi('/api/admin/logout', { method: 'POST' }).catch(() => {}); setAdmin(null); setUser(null) }}>Keluar</button>
          </div>
        </div>
        {narrow && <div className="max-w-6xl mx-auto px-3 pb-2 flex items-center gap-2 text-xs font-bold overflow-x-auto no-scrollbar">{actions}</div>}
        <div className="relative max-w-6xl mx-auto">
          <nav ref={navRef} className="px-2 flex gap-1 overflow-x-auto no-scrollbar" aria-label="Menu dashboard">
            {NAV.filter(([p]) => (p !== 'direksi' || user.role === 'Manager') && (p !== 'riwayat' || privileged)).map(([p, label]) => (
              <NavLink key={p} to={p ? `/admin/${p}` : '/admin'} aria-current={isOn(p) ? 'page' : undefined} className={`whitespace-nowrap px-3 py-2.5 text-sm font-bold rounded-t-lg ${isOn(p) ? 'bg-white text-brand' : 'text-white'}`}>{label}</NavLink>
            ))}
            <span className="shrink-0 w-6 md:hidden" aria-hidden />
          </nav>
          {/* tanda menu bisa digeser (hanya layar sempit) */}
          <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 bg-gradient-to-l from-brand to-transparent md:hidden flex items-center justify-end pr-1 text-white/90 text-lg" aria-hidden>›</div>
        </div>
      </header>
      {user.mustChangePin && <div className="bg-tint text-deep text-sm font-bold text-center py-2">PIN kamu masih PIN sementara — ganti di Pengaturan → Ganti PIN saya.</div>}
      <main className="max-w-6xl mx-auto p-4">
        <Routes>
          <Route index element={<Ringkasan ctx={ctx} />} />
          {user.role === 'Manager' && <Route path="direksi" element={<Direksi ctx={ctx} />} />}
          <Route path="outlet" element={<Outlets ctx={ctx} />} />
          <Route path="member" element={<Members ctx={ctx} />} />
          <Route path="voucher" element={<Vouchers ctx={ctx} />} />
          <Route path="rating" element={<Rating ctx={ctx} />} />
          <Route path="antifraud" element={<AntiFraud ctx={ctx} />} />
          <Route path="pengaturan" element={<Settings ctx={ctx} />} />
          <Route path="panduan" element={<Panduan ctx={ctx} />} />
          <Route path="yang-baru" element={<YangBaru ctx={ctx} onChange={() => loadUpd(false)} />} />
          {privileged && <Route path="riwayat" element={<Riwayat ctx={ctx} />} />}
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </main>
      {showUpd && upd && (
        <div data-modal className="fixed inset-0 bg-black/40 z-40 grid place-items-center p-4" onClick={snoozeUpdates}>
          <div className="card w-full max-w-lg max-h-[85vh] flex flex-col gap-3" role="dialog" aria-modal="true" aria-labelledby="updTitle" onClick={(e) => e.stopPropagation()}>
            <div>
              <div id="updTitle" className="font-extrabold text-lg">Yang baru di dashboard</div>
              <div className="text-sm text-charcoal/70">{upd.unread} hal baru sejak terakhir kamu baca.</div>
            </div>
            <div className="overflow-y-auto space-y-4 -mx-1 px-1">
              {upd.items.filter((x) => x.isNew).map((x) => <UpdateItem key={x.key} x={x} onOpen={openUpdate} />)}
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-1 border-t border-line">
              <button className="btn-ghost min-h-[44px]" onClick={snoozeUpdates}>Ingatkan saat masuk berikutnya</button>
              <button className="btn-primary min-h-[44px]" onClick={markAllRead}>Sudah dibaca</button>
            </div>
          </div>
        </div>
      )}
      <Toast msg={toast} />
    </div>
  )
}
