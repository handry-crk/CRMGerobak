import { fmtTanggal } from '../api.js'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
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

const NAV = [
  ['', 'Ringkasan'], ['direksi', 'Report Direksi'], ['outlet', 'Outlet & QR'], ['member', 'Member'], ['voucher', 'Voucher'], ['rating', 'Rating'], ['antifraud', 'Anti-fraud'], ['pengaturan', 'Pengaturan'], ['panduan', 'Panduan'],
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
  const [upd, setUpd] = useState(null)       // riwayat pembaruan sistem
  const [showUpd, setShowUpd] = useState(false)

  useEffect(() => {
    if (!user) return
    adminApi('/api/admin/me').then(setUser).catch(() => { setAdmin(null); setUser(null) })
    adminApi('/api/admin/meta').then((m) => setMeta({ ...FALLBACK_META, ...m })).catch(() => {})
    adminApi('/api/admin/updates').then(setUpd).catch(() => {})
  }, [user?.id])

  function notify(msg) { setToast(msg); setTimeout(() => setToast(''), 2500) }

  function closeUpdates() {
    setShowUpd(false)
    if (upd?.unread) adminApi('/api/admin/updates/seen', { method: 'POST' }).then(() => setUpd((u) => ({ ...u, unread: 0, items: u.items.map((i) => ({ ...i, isNew: false })) }))).catch(() => {})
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
          <button className="hbtn" onClick={() => setShowUpd(true)} aria-label={`Pembaruan sistem${upd?.unread ? `, ${upd.unread} baru` : ''}`}><Icon name="bell" className="mr-1.5" />Pembaruan{upd?.unread ? <span className="ml-1 bg-white text-brand rounded-full px-1.5 font-extrabold">{upd.unread}</span> : null}</button>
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
            {NAV.filter(([p]) => p !== 'direksi' || user.role === 'Manager').map(([p, label]) => (
              <NavLink key={p} to={p ? `/admin/${p}` : '/admin'} aria-current={isOn(p) ? 'page' : undefined} className={`whitespace-nowrap px-3 py-2.5 text-sm font-bold rounded-t-lg ${isOn(p) ? 'bg-white text-brand' : 'text-white'}`}>{label}</NavLink>
            ))}
            <span className="shrink-0 w-6 md:hidden" aria-hidden />
          </nav>
          {/* tanda menu bisa digeser (hanya layar sempit) */}
          <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 bg-gradient-to-l from-brand to-transparent md:hidden flex items-center justify-end pr-1 text-white/90 text-lg" aria-hidden>›</div>
        </div>
      </header>
      {upd?.unread > 0 && !showUpd && (
        <button className="block w-full bg-charcoal text-white text-sm text-center py-2 px-3" onClick={() => setShowUpd(true)}>
          <Icon name="bell" className="mr-1.5 -mt-0.5" /><b>{upd.unread} pembaruan sistem baru</b>: {upd.items[0].title}. <u>Lihat</u>
        </button>
      )}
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
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </main>
      {showUpd && upd && (
        <div data-modal className="fixed inset-0 bg-black/40 z-40 grid place-items-center p-4" onClick={closeUpdates}>
          <div className="card w-full max-w-lg max-h-[85vh] overflow-y-auto space-y-4" role="dialog" aria-modal="true" aria-label="Pembaruan sistem" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><div className="font-extrabold text-lg">Pembaruan sistem</div><button className="btn-ghost min-h-[40px]" onClick={closeUpdates}>Tutup</button></div>
            {upd.items.map((e) => (
              <div key={e.id} className={`border-l-4 pl-3 ${e.isNew ? 'border-brand' : 'border-line'}`}>
                <div className="text-xs text-charcoal/70">{fmtTanggal(e.date)}{e.isNew && <span className="ml-2 font-bold text-brand uppercase">Baru</span>}</div>
                <div className="font-bold">{e.title}</div>
                <ul className="list-disc pl-5 text-sm text-charcoal/80 mt-1 space-y-0.5">{e.items.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      )}
      <Toast msg={toast} />
    </div>
  )
}
