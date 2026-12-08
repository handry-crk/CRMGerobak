import { useEffect, useState } from 'react'
import { fmtTanggal } from '../api.js'
import { adminApi, daysAgo, downloadWithAuth, openWithAuth, today } from './adminApi.js'
import { DateField, Field, Table, tgl, MoreMenu, useNarrow, RpInput } from './ui.jsx'

const EMPTY = { code: '', name: '', area: 'Bandung', city: '', address: '', lat: '', lng: '', priceZone: 'bandung', active: true }

export default function Outlets({ ctx }) {
  const narrow = useNarrow()
  const [list, setList] = useState([])
  const [editing, setEditing] = useState(null)
  const [detail, setDetail] = useState(null)
  const [tx, setTx] = useState({ day: today(), transactions: '', revenue: '', rewardsGiven: '' })
  const [filterArea, setFilterArea] = useState('')
  const [q, setQ] = useState('')

  const load = () => adminApi('/api/admin/outlets').then(setList).catch((e) => ctx.notify(e.message))
  useEffect(() => { load() }, [])

  async function save(e) {
    e.preventDefault()
    const body = { ...editing, lat: editing.lat === '' ? null : Number(editing.lat), lng: editing.lng === '' ? null : Number(editing.lng) }
    try {
      if (editing.id) await adminApi(`/api/admin/outlets/${editing.id}`, { method: 'PUT', body })
      else await adminApi('/api/admin/outlets', { method: 'POST', body })
      ctx.notify('Outlet tersimpan'); setEditing(null); load()
    } catch (e) { ctx.notify(e.message) }
  }

  async function openDetail(o) {
    try { setDetail(await adminApi(`/api/admin/outlets/${o.id}?from=${daysAgo(29)}&to=${today()}`)) } catch (e) { ctx.notify(e.message) }
  }

  async function rotate(o) {
    const typed = prompt(`GANTI QR untuk ${o.name} (${o.code})?\n\nSemua stiker yang sudah dicetak untuk gerobak ini akan BERHENTI BERFUNGSI dan harus dicetak ulang. Member tidak kehilangan apa pun.\n\nKetik kode outlet (${o.code}) untuk konfirmasi:`)
    if (!typed || typed.trim().toUpperCase() !== o.code) { if (typed !== null) ctx.notify('Kode tidak cocok, QR tidak diganti'); return }
    try { await adminApi(`/api/admin/outlets/${o.id}/rotate-qr`, { method: 'POST' }); ctx.notify('QR diganti; cetak stiker baru'); load(); if (detail) openDetail(o) } catch (e) { ctx.notify(e.message) }
  }

  async function saveTx(e) {
    e.preventDefault()
    try {
      const num = (v) => (v === '' ? null : Number(v))
      await adminApi(`/api/admin/outlets/${detail.outlet.id}/transactions`, { method: 'POST', body: { day: tx.day, transactions: num(tx.transactions), revenue: num(tx.revenue), rewardsGiven: num(tx.rewardsGiven) } })
      ctx.notify('Transaksi tersimpan'); openDetail(detail.outlet)
    } catch (e) { ctx.notify(e.message) }
  }

  async function importCsv(file) {
    const fd = new FormData(); fd.append('file', file)
    const a = JSON.parse(localStorage.getItem('sb_admin'))
    const res = await fetch('/api/admin/outlets/import', { method: 'POST', body: fd, headers: { Authorization: `Bearer ${a.token}` } })
    const d = await res.json()
    if (!res.ok) return ctx.notify(d.detail?.message || 'Gagal impor')
    ctx.notify(`Impor: ${d.created} baru, ${d.updated} diperbarui${d.errors.length ? `, ${d.errors.length} error` : ''}`)
    load()
  }

  const rows = list.filter((o) => (!filterArea || o.area === filterArea) && (!q || `${o.code} ${o.name}`.toLowerCase().includes(q.toLowerCase())))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-end">
        <Field label="Cari"><input className="input" placeholder="Kode / nama" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Area"><select className="input" value={filterArea} onChange={(e) => setFilterArea(e.target.value)}><option value="">Semua</option>{(ctx.user.role === 'Area' ? ctx.user.areas : ctx.meta.areas).map((a) => <option key={a}>{a}</option>)}</select></Field>
        {ctx.privileged && <button className="btn-primary" onClick={() => setEditing({ ...EMPTY })}>+ Outlet</button>}
        <MoreMenu>
          {ctx.privileged && <label className="btn-ghost cursor-pointer">Impor CSV<input type="file" accept=".csv" hidden onChange={(e) => e.target.files[0] && importCsv(e.target.files[0])} /></label>}
          <button className="btn-ghost" onClick={() => downloadWithAuth(`/api/admin/stickers.zip${filterArea ? `?area=${filterArea}` : ''}`, `stiker-${filterArea || 'semua'}.zip`)}>Unduh semua stiker (ZIP)</button>
          {ctx.privileged && narrow && <p className="text-xs text-charcoal/70 px-1">Format CSV: <code className="break-all">code;name;area;city;address;lat;lng;priceZone</code>. Kode yang sudah ada akan diperbarui.</p>}
        </MoreMenu>
      </div>
      {ctx.privileged && !narrow && <p className="text-xs text-charcoal/70">Format CSV impor: <code>code;name;area;city;address;lat;lng;priceZone</code> (pemisah koma atau titik koma). Kode yang sudah ada akan diperbarui.</p>}

      <Table
        cols={[
          { key: 'code', label: 'Kode' }, { key: 'name', label: 'Nama' }, { key: 'area', label: 'Area' },
          { key: 'active', label: 'Status', render: (o) => (o.active ? 'Aktif' : 'Nonaktif') },
          { key: 'url', label: 'QR', render: (o) => <span className="flex gap-2 flex-wrap">
            <button className="text-deep font-bold underline" onClick={(e) => { e.stopPropagation(); openWithAuth(`/api/admin/outlets/${o.id}/sticker.pdf`) }}>Stiker A6</button>
            <button className="text-deep font-bold underline" onClick={(e) => { e.stopPropagation(); openWithAuth(`/api/admin/outlets/${o.id}/sticker.pdf?variant=tent`) }}>Tent card</button>
          </span> },
        ]}
        rows={rows}
        onRow={openDetail}
        empty="Belum ada outlet. Tambahkan lewat + Outlet atau Impor CSV (kode, nama, area, koordinat), lalu unduh stikernya."
      />

      {editing && (
        <div data-modal className="fixed inset-0 bg-black/40 z-40 grid place-items-center p-4" onClick={() => setEditing(null)}>
          <form className="card w-full max-w-lg space-y-3 max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()} onSubmit={save}>
            <div className="font-extrabold">{editing.id ? 'Edit outlet' : 'Outlet baru'}</div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Kode"><input className="input" required value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} placeholder="BDG-BRG-01" /></Field>
              <Field label="Area"><select className="input" value={editing.area} onChange={(e) => setEditing({ ...editing, area: e.target.value, priceZone: e.target.value === 'Bandung' ? 'bandung' : 'jabodetabek' })}>{ctx.meta.areas.map((a) => <option key={a}>{a}</option>)}</select></Field>
            </div>
            <Field label="Nama"><input className="input" required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Gerobak AA – Braga" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Kota"><input className="input" value={editing.city || ''} onChange={(e) => setEditing({ ...editing, city: e.target.value })} /></Field>
              <Field label="Zona harga"><select className="input" value={editing.priceZone} onChange={(e) => setEditing({ ...editing, priceZone: e.target.value })}><option value="bandung">Bandung</option><option value="jabodetabek">Jabodetabek</option></select></Field>
            </div>
            <Field label="Alamat / patokan"><input className="input" value={editing.address || ''} onChange={(e) => setEditing({ ...editing, address: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Lat"><input className="input" value={editing.lat ?? ''} onChange={(e) => setEditing({ ...editing, lat: e.target.value })} placeholder="-6.9175" /></Field>
              <Field label="Lng"><input className="input" value={editing.lng ?? ''} onChange={(e) => setEditing({ ...editing, lng: e.target.value })} placeholder="107.6098" /></Field>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-charcoal/70">
              <span>{editing.lat === '' || editing.lat == null ? '⚠ Tanpa koordinat, scan dari jauh tidak bisa dicegah di gerobak ini.' : 'Dipakai untuk menolak scan dari luar radius.'}</span>
              <button type="button" className="underline text-deep font-bold whitespace-nowrap" onClick={() => navigator.geolocation?.getCurrentPosition(
                (p) => setEditing((e) => ({ ...e, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
                () => ctx.notify('Lokasi tidak terbaca. Izinkan akses lokasi di browser.'), { enableHighAccuracy: true, timeout: 15000 })}>Pakai lokasi saya sekarang</button>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.active} onChange={(e) => setEditing({ ...editing, active: e.target.checked })} /> Aktif</label>
            <div className="grid grid-cols-2 gap-2"><button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Batal</button><button className="btn-primary">Simpan</button></div>
          </form>
        </div>
      )}

      {detail && (
        <div data-modal className="fixed inset-0 bg-black/40 z-40 grid place-items-center p-4" onClick={() => setDetail(null)}>
          <div className="card w-full max-w-4xl space-y-3 max-h-[90vh] overflow-auto" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-start gap-3">
              <div><div className="font-extrabold text-lg">{detail.outlet.name}</div><div className="text-xs text-charcoal/70">{detail.outlet.code} · {detail.outlet.area} · 30 hari terakhir</div>
                <div className="text-xs mt-1 flex flex-wrap items-center gap-2">
                  <button type="button" className="underline font-bold text-deep" title={detail.outlet.url} onClick={() => { navigator.clipboard?.writeText(detail.outlet.url); ctx.notify('Tautan QR disalin') }}>Salin tautan QR</button>
                  <span className="text-charcoal/70 truncate max-w-[260px]">{detail.outlet.url.replace(/^https?:\/\//, '')}</span>
                  {detail.outlet.qrRotatedAt && <span className="text-charcoal/70">· QR diganti {tgl(detail.outlet.qrRotatedAt)}</span>}
                </div></div>
              <div className="flex gap-2">
                {ctx.privileged && <button className="btn-ghost" onClick={() => { setEditing({ ...detail.outlet }); setDetail(null) }}>Edit</button>}
                <button className="btn-ghost" onClick={() => setDetail(null)}>Tutup</button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="card"><div className="text-xs text-charcoal/70">Stamp</div><div className="text-xl font-extrabold text-brand">{detail.stamps}</div></div>
              <div className="card"><div className="text-xs text-charcoal/70">Member unik</div><div className="text-xl font-extrabold text-brand">{detail.members}</div></div>
              <div className="card"><div className="text-xs text-charcoal/70">Rating</div><div className="text-xl font-extrabold text-brand">{detail.avgRating ?? '–'}</div></div>
            </div>
            <div>
              <div className="text-sm font-bold mb-1">Heatmap hari × jam <span className="font-normal text-xs text-charcoal/70">· jam ramai stamp (WIB)</span></div>
              <div className="overflow-x-auto"><table className="text-[11px]">
                {detail.heatmap.length > 0 && <thead><tr><th />{Array.from({ length: 24 }).map((_, h) => <th key={h} className="font-normal text-charcoal/70 text-center w-4">{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</th>)}</tr></thead>}
                <tbody>
                {detail.heatmap.map((r) => <tr key={r.day}><td className="pr-2 whitespace-nowrap">{tgl(r.day, false)}</td>{r.hours.map((n, h) => <td key={h} title={`${h}.00: ${n}`} style={{ background: n ? `rgba(215,25,31,${Math.min(1, 0.15 + n / 10)})` : '#F3EEEE' }} className="w-4 h-4 border border-white" />)}</tr>)}
                {detail.heatmap.length === 0 && <tr><td className="text-charcoal/70">Belum ada stamp.</td></tr>}
              </tbody></table></div>
              {detail.heatmap.length > 0 && <div className="mt-1 flex items-center gap-1.5 text-[11px] text-charcoal/70">Sepi{[0, 0.25, 0.5, 0.8, 1].map((a) => <i key={a} className="inline-block w-4 h-3 border border-white" style={{ background: a ? `rgba(215,25,31,${a})` : '#F3EEEE' }} />)}Ramai · arahkan kursor ke kotak untuk jumlahnya</div>}
            </div>
            {(
              <form onSubmit={saveTx} className="flex flex-wrap gap-2 items-end">
                <Field label="Tanggal"><DateField value={tx.day} onChange={(v) => setTx({ ...tx, day: v })} /></Field>
                <Field label="Transaksi (POS)"><input className="input" inputMode="numeric" value={tx.transactions} onChange={(e) => setTx({ ...tx, transactions: e.target.value })} /></Field>
                <Field label="Omzet (Rp)"><RpInput value={tx.revenue} onChange={(v) => setTx({ ...tx, revenue: v })} /></Field>
                <Field label="Hadiah gratis keluar"><input className="input" inputMode="numeric" value={tx.rewardsGiven} onChange={(e) => setTx({ ...tx, rewardsGiven: e.target.value })} placeholder="laporan Ops" /></Field>
                <button className="btn-primary">Simpan laporan hari ini</button>
              </form>
            )}
            {ctx.privileged && (
              <div className="border-t border-line pt-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="text-xs text-charcoal/70">Stiker gerobak ini bocor/disalahgunakan? Ganti QR membuat stiker lama mati — perlu cetak ulang.</div>
                <button className="btn-ghost text-brand border-brand" onClick={() => rotate(detail.outlet)}>Ganti QR gerobak ini…</button>
              </div>
            )}
            {detail.transactions.length > 0 && <div className="text-xs text-charcoal/70">Transaksi tercatat: {detail.transactions.map((t) => `${tgl(t.day, false)}: ${t.transactions ?? '–'} trx / ${t.rewardsGiven ?? '–'} hadiah`).join(' · ')}</div>}
            <div>
              <div className="text-sm font-bold mb-1">Feedback terbaru</div>
              {detail.feedback.length === 0 && <div className="text-sm text-charcoal/70">Belum ada.</div>}
              {detail.feedback.slice(0, 10).map((f, i) => <div key={i} className="text-sm border-b border-line py-1">{'★'.repeat(f.rating)}{'☆'.repeat(5 - f.rating)} {f.tag || ''} {f.comment ? `— “${f.comment}”` : ''}</div>)}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
