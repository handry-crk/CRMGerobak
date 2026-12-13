import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtTanggal } from '../api.js'
import { adminApi } from './adminApi.js'
import { Field } from './ui.jsx'

const ROLES = ['Manager', 'Marketing Team Leader', 'CRM Lead', 'Area']
export const LINK_OPTIONS = [
  ['', 'Tanpa tautan'], ['/admin', 'Ringkasan'], ['/admin/outlet', 'Outlet & QR'], ['/admin/member', 'Member'], ['/admin/voucher', 'Voucher'],
  ['/admin/rating', 'Rating'], ['/admin/antifraud', 'Anti-fraud'], ['/admin/pengaturan', 'Pengaturan'], ['/admin/riwayat', 'Riwayat'],
  ['/admin/panduan', 'Panduan'], ['/panduan-crew', 'Panduan Crew'], ['/demo/crew', 'Lihat sebagai crew'],
]

/** Tautan "Buka": halaman dashboard lewat router, sisanya (demo, panduan crew) buka biasa. */
export function OpenLink({ to, onClick, className = 'btn-ghost min-h-[40px]' }) {
  if (!to) return null
  return to.startsWith('/admin')
    ? <Link className={className} to={to} onClick={onClick}>Buka</Link>
    : <a className={className} href={to} onClick={onClick}>Buka</a>
}

export function UpdateItem({ x, onOpen }) {
  return (
    <div className={`border-l-4 pl-3 ${x.isNew ? 'border-brand' : 'border-line'}`}>
      <div className="text-xs text-charcoal/70">
        {fmtTanggal(x.date)}{x.kind === 'pengumuman' ? ` · Pengumuman dari ${x.by || 'Manager'}` : ''}
        {x.isNew && <span className="ml-2 font-bold text-brand uppercase">Baru</span>}
      </div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-bold">{x.title}</div>
          {x.items?.length > 0 && <ul className="list-disc pl-5 text-sm text-charcoal/80 mt-1 space-y-0.5">{x.items.map((i) => <li key={i}>{i}</li>)}</ul>}
        </div>
        <OpenLink to={x.link} onClick={() => onOpen?.(x)} />
      </div>
    </div>
  )
}

export default function YangBaru({ ctx, onChange }) {
  const [data, setData] = useState(null)
  const [form, setForm] = useState({ title: '', body: '', link: '', roles: [] })
  const [busy, setBusy] = useState(false)
  const load = () => adminApi('/api/admin/updates').then(setData).catch((e) => ctx.notify(e.message))
  useEffect(() => { load() }, [])

  async function markAll() {
    await adminApi('/api/admin/updates/seen', { method: 'POST' }).catch(() => {})
    await load(); onChange?.()
  }
  async function markOne(x) {
    if (x.isNew) await adminApi('/api/admin/updates/seen', { method: 'POST', body: { keys: [x.key] } }).catch(() => {})
    onChange?.()
  }
  async function publish(e) {
    e.preventDefault(); setBusy(true)
    try {
      await adminApi('/api/admin/announcements', { method: 'POST', body: { ...form, link: form.link || null } })
      setForm({ title: '', body: '', link: '', roles: [] }); ctx.notify('Pengumuman terbit. Tampil saat penerimanya masuk berikutnya.'); load()
    } catch (err) { ctx.notify(err.message) } finally { setBusy(false) }
  }
  async function remove(x) {
    if (!confirm(`Hapus pengumuman "${x.title}"? Pengumuman ini tidak akan tampil lagi untuk siapa pun.`)) return
    try { await adminApi(`/api/admin/announcements/${x.id}`, { method: 'DELETE' }); ctx.notify('Pengumuman dihapus'); load() } catch (err) { ctx.notify(err.message) }
  }
  const toggleRole = (r) => setForm((f) => ({ ...f, roles: f.roles.includes(r) ? f.roles.filter((x) => x !== r) : [...f.roles, r] }))

  if (!data) return <div className="text-sm text-charcoal/70">Memuat…</div>
  const mine = data.announcements || []
  return (
    <div className="space-y-4 max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <div><h1 className="font-extrabold text-lg">Yang baru</h1><p className="text-sm text-charcoal/70">Pembaruan dashboard dan pengumuman untuk role kamu.</p></div>
        {data.unread > 0 && <button className="btn-ghost min-h-[40px]" onClick={markAll}>Tandai semua sudah dibaca</button>}
      </div>

      {ctx.manager && (
        <form className="card space-y-3" onSubmit={publish}>
          <div className="font-extrabold">Buat pengumuman</div>
          <p className="text-xs text-charcoal/70">Tampil sebagai pop-up saat penerimanya masuk berikutnya, dan tercatat di Riwayat.</p>
          <Field label="Judul"><input className="input" required minLength={3} maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Pilot mulai Senin di 3 gerobak" /></Field>
          <Field label="Isi (opsional)" hint="Satu baris = satu poin."><textarea className="input min-h-[88px]" maxLength={600} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
          <div className="grid md:grid-cols-2 gap-3">
            <Field label="Tautan tombol Buka"><select className="input" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })}>{LINK_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <div className="text-sm">
              <div className="font-bold">Untuk</div>
              <div className="mt-1 flex flex-wrap gap-2">
                <button type="button" className={`chip min-h-[40px] ${form.roles.length === 0 ? 'chip-on' : ''}`} onClick={() => setForm({ ...form, roles: [] })}>Semua role</button>
                {ROLES.map((r) => <button type="button" key={r} className={`chip min-h-[40px] ${form.roles.includes(r) ? 'chip-on' : ''}`} onClick={() => toggleRole(r)}>{r}</button>)}
              </div>
            </div>
          </div>
          <button className="btn-primary" disabled={busy || form.title.trim().length < 3}>{busy ? 'Menerbitkan…' : 'Terbitkan pengumuman'}</button>
          {mine.length > 0 && (
            <div className="border-t border-line pt-3 space-y-2">
              <div className="text-sm font-bold">Pengumuman aktif</div>
              {mine.map((x) => (
                <div key={x.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate"><b>{x.title}</b> <span className="text-charcoal/70">· {fmtTanggal(x.date)} · {(x.roles?.length ? x.roles : ['Semua role']).join(', ')}</span></span>
                  <button type="button" className="btn-ghost min-h-[40px] !text-brand shrink-0" onClick={() => remove(x)}>Hapus pengumuman</button>
                </div>
              ))}
            </div>
          )}
        </form>
      )}

      <div className="card space-y-4">
        {data.items.length === 0 ? <div className="text-sm text-charcoal/70">Belum ada pembaruan untuk role kamu.</div> : data.items.map((x) => <UpdateItem key={x.key} x={x} onOpen={markOne} />)}
      </div>
    </div>
  )
}
