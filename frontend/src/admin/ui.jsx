import { useEffect, useState } from 'react'
import { fmtRp } from '../api.js'

export function Tile({ label, value, sub, suffix = '' }) {
  const empty = value === null || value === undefined
  const show = empty ? '–' : typeof value === 'number' ? fmtRp(value) + suffix : value
  return (
    <div className="card">
      <div className="text-xs text-charcoal/70 font-bold">{label}</div>
      <div className={`text-2xl font-extrabold mt-1 ${empty ? 'text-charcoal/40' : 'text-brand'}`}>{show}</div>
      {sub && <div className="text-xs text-charcoal/70 mt-1">{sub}</div>}
    </div>
  )
}

export function Bars({ data, xKey, yKey, label, height = 120, color = '#D7191F', formatX = (x) => x }) {
  const max = Math.max(1, ...data.map((d) => d[yKey] || 0))
  const total = data.reduce((a, d) => a + (d[yKey] || 0), 0)
  const peak = data.findIndex((d) => (d[yKey] || 0) === max)
  return (
    <div>
      {label && <div className="text-sm font-bold mb-2">{label}</div>}
      {total === 0 ? (
        <div className="grid place-items-center text-sm text-charcoal/70 bg-[#FAF7F7] rounded-lg" style={{ height }}>Belum ada data di periode ini.</div>
      ) : (
        <div className="flex items-end gap-[2px] pt-4" style={{ height }}>
          {data.map((d, i) => (
            <div key={i} className="relative flex-1 flex flex-col items-center justify-end h-full" title={`${formatX(d[xKey])}: ${d[yKey]}`}>
              {i === peak && <span className="absolute -top-4 text-[11px] font-bold whitespace-nowrap" style={{ color }}>{d[yKey]}</span>}
              <div className="w-full rounded-t" style={{ height: `${((d[yKey] || 0) / max) * 100}%`, background: color, minHeight: d[yKey] ? 2 : 0 }} />
            </div>
          ))}
        </div>
      )}
      <div className="flex justify-between text-[11px] text-charcoal/70 mt-1">
        <span>{data.length ? formatX(data[0][xKey]) : ''}</span><span>{data.length ? formatX(data[data.length - 1][xKey]) : ''}</span>
      </div>
    </div>
  )
}

export function StackedBars({ data, label }) {
  const max = Math.max(1, ...data.map((d) => d.new + d.returning))
  const total = data.reduce((a, d) => a + d.new + d.returning, 0)
  return (
    <div>
      {label && <div className="text-sm font-bold mb-2">{label}</div>}
      {total === 0 ? (
        <div className="grid place-items-center text-sm text-charcoal/70 bg-[#FAF7F7] rounded-lg h-[120px]">Belum ada data di periode ini.</div>
      ) : (
        <div className="flex items-end justify-center gap-1 h-[136px] pt-4">
          {data.map((d) => (
            <div key={d.week} className="relative flex-1 max-w-[56px] flex flex-col justify-end h-full" title={`${d.week}: baru ${d.new}, kembali ${d.returning}`}>
              {data.length <= 8 && <span className="absolute -top-4 inset-x-0 text-center text-[11px] font-bold text-deep">{d.new + d.returning}</span>}
              <div style={{ height: `${(d.returning / max) * 100}%`, background: '#B32E26' }} />
              <div style={{ height: `${(d.new / max) * 100}%`, background: '#F7D4D5' }} />
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-3 text-[11px] text-charcoal/70 mt-1"><span><i className="inline-block w-2 h-2 bg-tint mr-1" />Member baru</span><span><i className="inline-block w-2 h-2 bg-deep mr-1" />Member kembali</span></div>
      {total > 0 && data.length < 3 && <div className="text-[11px] text-charcoal/70 mt-1">Baru {data.length} minggu data; tren terlihat setelah beberapa minggu.</div>}
    </div>
  )
}

export function Table({ cols, rows, empty = 'Belum ada data', onRow }) {
  return (
    <>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="bg-deep text-white">{cols.map((c) => <th key={c.key} className={`px-3 py-2 text-left font-bold ${c.align === 'right' ? 'text-right' : ''}`}>{c.label}</th>)}{onRow && <th className="px-3 py-2"><span className="sr-only">Buka detail</span></th>}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id || i} className={`border-b border-line ${onRow ? 'cursor-pointer hover:bg-tint/40 focus-visible:bg-tint/40' : ''}`} onClick={() => onRow?.(r)}
                {...(onRow ? { tabIndex: 0, role: 'button', onKeyDown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onRow(r) } } } : {})}>
                {cols.map((c) => <td key={c.key} className={`px-3 py-2 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>{c.render ? c.render(r) : r[c.key] ?? '–'}</td>)}
                {onRow && <td className="px-3 py-2 text-right whitespace-nowrap font-bold text-deep">Detail ›</td>}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={cols.length + (onRow ? 1 : 0)} className="px-3 py-6 text-center text-charcoal/70">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="md:hidden space-y-2">
        {rows.map((r, i) => (
          <div key={r.id || i} className={`card text-sm ${onRow ? 'cursor-pointer' : ''}`} onClick={() => onRow?.(r)}
            {...(onRow ? { tabIndex: 0, role: 'button', onKeyDown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onRow(r) } } : {})}>
            {cols.map((c) => <div key={c.key} className="flex justify-between gap-3 py-0.5"><span className="text-charcoal/70">{c.label}</span><span className="font-bold text-right">{c.render ? c.render(r) : r[c.key] ?? '–'}</span></div>)}
            {onRow && <div className="text-right font-bold text-deep pt-1">Detail ›</div>}
          </div>
        ))}
        {rows.length === 0 && <div className="card text-center text-charcoal/70 text-sm">{empty}</div>}
      </div>
    </>
  )
}

export function Field({ label, hint, children }) {
  return <label className="block text-sm"><span className="font-bold">{label}</span><div className="mt-1">{children}</div>{hint && <span className="block mt-1 text-xs text-charcoal/70">{hint}</span>}</label>
}

export function Toast({ msg }) {
  if (!msg) return null
  return <div className="fixed bottom-4 inset-x-0 flex justify-center z-50 px-4"><div className="bg-charcoal text-white text-sm px-4 py-3 rounded-xl shadow-lg">{msg}</div></div>
}

/** Tanggal format Indonesia dd/mm/yyyy; nilai internal tetap ISO yyyy-mm-dd. */
export function DateField({ value, onChange, placeholder = 'hh/bb/tttt' }) {
  const toText = (iso) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso || '')
  const [text, setText] = useState(toText(value))
  useEffect(() => { setText(toText(value)) }, [value])
  function handle(e) {
    let d = e.target.value.replace(/\D/g, '').slice(0, 8)
    let t = d
    if (d.length > 4) t = `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`
    else if (d.length > 2) t = `${d.slice(0, 2)}/${d.slice(2)}`
    setText(t)
    if (d.length === 8) {
      const iso = `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}`
      const dt = new Date(iso + 'T00:00:00')
      if (!isNaN(dt) && dt.toISOString().slice(0, 10) === iso) onChange(iso)
    }
  }
  const valid = text === '' || /^\d{2}\/\d{2}\/\d{4}$/.test(text)
  return <input className={`input ${valid ? '' : 'border-brand'}`} inputMode="numeric" placeholder={placeholder} value={text} onChange={handle} />
}

export function RangePicker({ from, to, setFrom, setTo, area, setArea, areas }) {
  return (
    <div className="flex flex-wrap gap-2 items-end">
      <Field label="Dari"><DateField value={from} onChange={setFrom} /></Field>
      <Field label="Sampai"><DateField value={to} onChange={setTo} /></Field>
      {areas && (
        <Field label="Area">
          <select className="input" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">Semua area</option>
            {areas.map((a) => <option key={a}>{a}</option>)}
          </select>
        </Field>
      )}
    </div>
  )
}


// ---- Label ramah untuk kode internal ----
export const REASON_LABEL = { already_today: 'Sudah stamp hari ini', over_limit: 'Melebihi batas harian', too_fast: 'Terlalu cepat dari stamp sebelumnya', blocked: 'Akun diblokir', jauh: 'Di luar radius gerobak', need_location: 'Perlu izin lokasi', lokasi_tidak_wajar: 'Lokasi tidak wajar' }
export const FLAG_LABEL = { jauh: 'jauh dari gerobak', tanpa_lokasi: 'tanpa lokasi', device_baru: 'HP baru', cepat: 'terlalu cepat', over_limit: 'lewat batas harian', gps_curiga: 'GPS tidak wajar', lokasi_tanpa_akurasi: 'lokasi tanpa akurasi' }
export const VOUCHER_STATUS = { active: 'Aktif', scheduled: 'Terjadwal', used: 'Ditukar', expired: 'Hangus' }
// Tanggal ringkas untuk tabel & grafik: "8 Des 2026" / "8 Des"
export const tgl = (d, withYear = true) => (d ? new Date(d.length === 10 ? d + 'T00:00:00+07:00' : d).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }) : '–')

/** Input rupiah: tampil dengan titik ribuan (6.000), nilai yang disimpan tetap angka polos. */
export function RpInput({ value, onChange, ...rest }) {
  const shown = value === '' || value === null || value === undefined ? '' : new Intl.NumberFormat('id-ID').format(Number(String(value).replace(/\D/g, '')) || 0)
  return <input className="input" inputMode="numeric" {...rest} value={shown} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
}


// ---- Ikon garis (pengganti emoji) ----
const ICONS = {
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>,
  cart: <><path d="M3 9h18l-1.5 9h-15Z" /><path d="M7 9V6a5 5 0 0 1 10 0v3" /><circle cx="8" cy="20.5" r="1.2" /><circle cx="16" cy="20.5" r="1.2" /></>,
  more: <><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></>,
}
export function Icon({ name, size = 16, className = '' }) {
  return <svg className={`inline-block shrink-0 ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>
}

export function useNarrow(query = '(max-width: 767px)') {
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query); const on = () => setNarrow(m.matches)
    m.addEventListener('change', on); return () => m.removeEventListener('change', on)
  }, [query])
  return narrow
}

/** Aksi sekunder: sejajar di layar lebar, dilipat ke satu tombol menu di HP supaya daftar tidak terdorong ke bawah. */
export function MoreMenu({ label = 'Lainnya', children }) {
  const narrow = useNarrow()
  if (!narrow) return <>{children}</>
  return (
    <details className="relative">
      <summary className="btn-ghost cursor-pointer list-none [&::-webkit-details-marker]:hidden"><Icon name="more" className="mr-1" />{label}</summary>
      <div className="absolute left-0 z-20 mt-1 w-[min(86vw,320px)] card !p-2 shadow-lg flex flex-col gap-2 [&>*]:w-full [&>*]:justify-start">{children}</div>
    </details>
  )
}
