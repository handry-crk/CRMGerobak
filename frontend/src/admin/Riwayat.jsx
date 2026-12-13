import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fmtTanggal } from '../api.js'
import { adminApi, downloadWithAuth } from './adminApi.js'
import { describeAudit } from './audit.js'
import { DateField, Field, Table } from './ui.jsx'

const TYPE_TEXT = { login: 'Masuk', login_failed: 'Gagal masuk', logout: 'Keluar', pin_change: 'Ganti PIN', page: 'Buka halaman' }
const PAGE_TEXT = { '/admin': 'Ringkasan', '/admin/direksi': 'Report Direksi', '/admin/outlet': 'Outlet & QR', '/admin/member': 'Member', '/admin/voucher': 'Voucher', '/admin/rating': 'Rating',
  '/admin/antifraud': 'Anti-fraud', '/admin/pengaturan': 'Pengaturan', '/admin/panduan': 'Panduan', '/admin/riwayat': 'Riwayat', '/admin/yang-baru': 'Yang baru' }
const when = (iso) => (iso ? fmtTanggal(iso, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–')
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString()

function Perubahan({ ctx, users }) {
  const [f, setF] = useState({ from: '', to: '', who: '', q: '' })
  const [rows, setRows] = useState(null)
  const load = () => adminApi(`/api/admin/audit?${qs({ ...f, limit: 500 })}`).then(setRows).catch((e) => ctx.notify(e.message))
  useEffect(() => { load() }, [f.from, f.to, f.who])
  return (
    <div className="space-y-3">
      <div className="card grid md:grid-cols-5 gap-3 items-end">
        <Field label="Dari"><DateField value={f.from} onChange={(v) => setF({ ...f, from: v })} /></Field>
        <Field label="Sampai"><DateField value={f.to} onChange={(v) => setF({ ...f, to: v })} /></Field>
        <Field label="Siapa"><select className="input" value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })}><option value="">Semua orang</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Cari"><input className="input" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && load()} placeholder="mis. voucher, crew, PIN" /></Field>
        <div className="flex gap-2"><button className="btn-ghost min-h-[44px]" onClick={load}>Terapkan</button>
          <button className="btn-ghost min-h-[44px]" onClick={() => downloadWithAuth(`/api/admin/audit.csv?${qs(f)}`, 'riwayat-perubahan.csv')}>Unduh CSV</button></div>
      </div>
      {rows && <div className="text-xs text-charcoal/70">{rows.length >= 500 ? 'Menampilkan 500 terbaru. Persempit tanggal atau unduh CSV untuk semuanya.' : `${rows.length} perubahan.`}</div>}
      <Table cols={[{ key: 'at', label: 'Waktu (WIB)', render: (a) => when(a.at) }, { key: 'who', label: 'Siapa' }, { key: 'text', label: 'Apa yang terjadi', render: describeAudit }]}
        rows={rows || []} empty={rows ? 'Tidak ada perubahan yang cocok. Ubah filter atau kosongkan tanggal.' : 'Memuat…'} />
    </div>
  )
}

function Aktivitas({ ctx }) {
  const [f, setF] = useState({ type: '', user: '', from: '', to: '' })
  const [d, setD] = useState(null)
  const [show, setShow] = useState(50)
  useEffect(() => { adminApi(`/api/admin/activity?${qs(f)}`).then(setD).catch((e) => ctx.notify(e.message)) }, [f.type, f.user, f.from, f.to])
  return (
    <div className="space-y-3">
      <div className="card grid md:grid-cols-5 gap-3 items-end">
        <Field label="Jenis"><select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">Semua jenis</option>{Object.entries(TYPE_TEXT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Orang"><select className="input" value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })}><option value="">Semua orang</option>{(d?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label="Dari"><DateField value={f.from} onChange={(v) => setF({ ...f, from: v })} /></Field>
        <Field label="Sampai"><DateField value={f.to} onChange={(v) => setF({ ...f, to: v })} /></Field>
        <button className="btn-ghost min-h-[44px]" onClick={() => downloadWithAuth(`/api/admin/activity.csv?${qs(f)}`, 'log-aktivitas.csv')}>Unduh CSV</button>
      </div>
      {d && (
        <>
          <div className="text-xs text-charcoal/70">Periode {fmtTanggal(d.from)} – {fmtTanggal(d.to)} · {d.rows.length} catatan</div>
          <div className="card">
            <div className="font-extrabold mb-2">Rekap per orang</div>
            <Table cols={[
              { key: 'name', label: 'Nama', render: (r) => <span><b>{r.name}</b>{r.role ? <span className="text-charcoal/70"> · {r.role}</span> : ''}</span> },
              { key: 'lastActive', label: 'Terakhir aktif', render: (r) => when(r.lastActive) },
              { key: 'logins', label: 'Masuk', align: 'right' }, { key: 'activeDays', label: 'Hari aktif', align: 'right' },
              { key: 'failed', label: 'Gagal masuk', align: 'right', render: (r) => <span className={r.failed >= 5 ? 'font-bold text-brand' : ''}>{r.failed}</span> },
              { key: 'topPage', label: 'Halaman tersering', render: (r) => PAGE_TEXT[r.topPage] || r.topPage || '–' },
            ]} rows={d.recap} empty="Belum ada aktivitas di periode ini." />
          </div>
          <Table cols={[
            { key: 'at', label: 'Waktu (WIB)', render: (r) => when(r.at) },
            { key: 'name', label: 'Nama', render: (r) => <span>{r.name || '–'}{r.role ? <span className="text-charcoal/70"> · {r.role}</span> : ''}</span> },
            { key: 'type', label: 'Aktivitas', render: (r) => <span className={r.type === 'login_failed' ? 'font-bold text-brand' : ''}>{TYPE_TEXT[r.type] || r.type}{r.page ? `: ${PAGE_TEXT[r.page] || r.page}` : ''}{r.detail ? ` (${r.detail})` : ''}</span> },
            { key: 'device', label: 'Perangkat' }, { key: 'ip', label: 'IP' },
          ]} rows={d.rows.slice(0, show)} empty="Tidak ada aktivitas yang cocok. Ubah filter atau rentang tanggal." />
          {d.rows.length > show && <button className="btn-ghost w-full" onClick={() => setShow(show + 100)}>Tampilkan 100 lagi ({d.rows.length - show} tersisa)</button>}
          <p className="text-xs text-charcoal/70">Log disimpan {d.keepDays} hari. Catatan mulai terisi sejak fitur ini dipasang (14 Des 2026); halaman yang sama oleh orang yang sama dicatat sekali per 30 menit.</p>
        </>
      )}
    </div>
  )
}

export default function Riwayat({ ctx }) {
  const [sp, setSp] = useSearchParams()
  const tab = ctx.manager && sp.get('tab') === 'aktivitas' ? 'aktivitas' : 'perubahan'
  const [users, setUsers] = useState([])
  useEffect(() => { if (ctx.manager) adminApi('/api/admin/users').then((u) => setUsers(u.map((x) => ({ id: x.id, name: x.name })))).catch(() => {}) }, [])
  return (
    <div className="space-y-4">
      <div><h1 className="font-extrabold text-lg">Riwayat</h1><p className="text-sm text-charcoal/70">{ctx.manager ? 'Perubahan data dan aktivitas masuk tim.' : 'Siapa mengubah apa di dashboard.'}</p></div>
      {ctx.manager && (
        <div className="flex gap-2" role="tablist">
          {[['perubahan', 'Perubahan data'], ['aktivitas', 'Aktivitas login']].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`chip min-h-[40px] ${tab === k ? 'chip-on' : ''}`} onClick={() => setSp(k === 'perubahan' ? {} : { tab: k })}>{l}</button>
          ))}
        </div>
      )}
      {tab === 'aktivitas' ? <Aktivitas ctx={ctx} /> : <Perubahan ctx={ctx} users={users} />}
    </div>
  )
}
