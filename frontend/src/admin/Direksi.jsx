import { useCallback, useEffect, useRef, useState } from 'react'
import { adminApi } from './adminApi.js'
import { tgl } from './ui.jsx'

const TOTAL = 6
const PRINT_CSS = `@media print {
  @page { size: A4 landscape; margin: 9mm }
  html, body { background: white !important }
  header, nav, .no-print, .fixed, .sticky, [data-modal] { display: none !important }
  .min-h-screen > button, .min-h-screen > .bg-tint { display: none !important }
  main, .min-h-screen { padding: 0 !important; max-width: none !important; min-height: 0 !important; background: white !important }
  .dk-slide { break-after: page; break-inside: avoid; border: 0 !important; background: white !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important }
  .dk-slide:last-of-type { break-after: auto }
  .dk-slide .overflow-x-auto { overflow: visible !important }
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact }
}`
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const monthLabel = (m) => (m ? `${BULAN[+m.slice(5) - 1]} ${m.slice(0, 4)}` : '')
const shiftMonth = (m, n) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const thisMonth = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }).slice(0, 7)
const dec = (v, d = 1) => v.toLocaleString('id-ID', { maximumFractionDigits: d })
const num = (v) => (v == null ? '–' : Math.round(v).toLocaleString('id-ID'))
const val = (m, v = m.value) => (v == null ? '–' : m.unit === '%' ? `${dec(v)}%` : m.unit === 'bintang' ? dec(v, 2) : num(v))
const POINT_UNITS = ['%', 'bintang']

/** Naik/turun dibanding bulan sebelumnya; selalu dengan teks, warna hanya bila arah baik/buruknya jelas. */
function Delta({ m, prevLabel }) {
  const c = 'text-xs text-charcoal/70'
  if (m.value == null) return <span className={c}>{m.note && m.key !== 'activeMembers30d' ? 'Belum bisa dihitung' : 'Belum ada data'}</span>
  if (m.prev == null) return <span className={c}>{m.agg === 'last' ? 'Posisi saat ini' : `${prevLabel}: belum ada data`}</span>
  // Bulan berjalan belum sebanding dengan bulan penuh; persen terhadap nol menyesatkan: tampilkan angka pembanding saja.
  if (m.partial || (!POINT_UNITS.includes(m.unit) && m.prev <= 0)) return <span className={c}>{prevLabel}: {val(m, m.prev)}{m.partial ? ' (sebulan penuh)' : ''}</span>
  const diff = m.value - m.prev
  if (diff === 0) return <span className={c}>Sama dengan {prevLabel}</span>
  const up = diff > 0
  const size = m.unit === '%' ? `${dec(Math.abs(diff))} poin` : m.unit === 'bintang' ? dec(Math.abs(diff), 2) : `${dec(Math.abs(diff) / Math.abs(m.prev) * 100)}%`
  const good = m.better === 'none' ? null : up === (m.better === 'up')
  return (
    <span className={`text-xs font-bold ${good === true ? 'text-okgreen' : good === false ? 'text-brand' : 'text-charcoal'}`}>
      {up ? '▲ Naik' : '▼ Turun'} {size} <span className="font-normal text-charcoal/70">vs {prevLabel} ({val(m, m.prev)})</span>
    </span>
  )
}

function Slide({ n, active, showAll, kicker, title, children }) {
  return (
    <section data-testid={`slide-${n}`} aria-hidden={!active && !showAll}
      className={`dk-slide card flex-col !p-5 sm:!p-8 ${active || showAll ? 'flex' : 'hidden print:flex'} ${showAll ? 'mb-5' : 'min-h-[calc(100dvh-360px)] sm:min-h-[calc(100dvh-320px)]'}`}>
      <div className="mb-5 flex items-end justify-between gap-4 border-b-2 border-brand pb-3">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-[.12em] text-charcoal/70">{kicker}</div>
          <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight text-deep">{title}</h2>
        </div>
        <div className="whitespace-nowrap text-xs tabular-nums text-charcoal/70">{n} / {TOTAL}</div>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  )
}

const Tag = ({ children }) => <span className="inline-flex rounded-full border border-line bg-white px-2.5 py-0.5 text-xs font-bold">{children}</span>

function Big({ m, prevLabel }) {
  return (
    <div className="rounded-xl border border-line bg-[#FAF7F7] p-4" data-testid={`big-${m.key}`}>
      <div className="text-xs sm:text-sm font-bold text-charcoal/70">{m.label}</div>
      <div className={`my-2 whitespace-nowrap text-[clamp(1.4rem,3vw,2.3rem)] font-extrabold leading-none tabular-nums ${m.value == null ? 'text-charcoal/40' : 'text-charcoal'}`}>{val(m)}</div>
      <Delta m={m} prevLabel={prevLabel} />
    </div>
  )
}

/** Batang sederhana tanpa library grafik supaya hasil cetak sama dengan layar. */
function DayBars({ data }) {
  const max = Math.max(1, ...data.map((d) => d.stamps))
  const best = data.reduce((a, d) => (d.stamps > (a?.stamps ?? 0) ? d : a), null)
  return (
    <div>
      <div className="flex h-40 items-end gap-[2px] border-b border-line sm:h-52" role="img" aria-label="Stamp per hari">
        {data.map((d) => <div key={d.day} className="min-w-0 flex-1 rounded-t-sm bg-brand" style={{ height: `${d.stamps ? Math.max(2, Math.round(d.stamps / max * 100)) : 0}%` }} title={`${tgl(d.day, false)}: ${d.stamps} stamp`} />)}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-charcoal/70"><span>{tgl(data[0].day, false)}</span><span>{tgl(data[data.length - 1].day, false)}</span></div>
      <p className="mt-2 text-sm">{best ? `Hari tertinggi ${tgl(best.day)} dengan ${num(best.stamps)} stamp.` : 'Belum ada stamp pada periode ini.'}</p>
    </div>
  )
}

function WeekBars({ data }) {
  const max = Math.max(1, ...data.map((w) => w.new + w.returning))
  return (
    <div>
      <div className="space-y-2">
        {data.map((w) => (
          <div key={w.week} className="flex items-center gap-2 text-xs">
            <span className="w-16 shrink-0 tabular-nums text-charcoal/70">{w.week.slice(5)}</span>
            <div className="flex h-5 min-w-0 flex-1 overflow-hidden rounded bg-[#FAF7F7]">
              <div className="bg-brand" style={{ width: `${w.new / max * 100}%` }} />
              <div className="bg-[#2F6DB5]" style={{ width: `${w.returning / max * 100}%` }} />
            </div>
            <span className="w-24 shrink-0 text-right tabular-nums">{num(w.new)} baru · {num(w.returning)} kembali</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-charcoal/70">
        <span><span className="mr-1.5 inline-block h-3 w-3 bg-brand align-middle" />Stamp pertama member baru</span>
        <span><span className="mr-1.5 inline-block h-3 w-3 bg-[#2F6DB5] align-middle" />Stamp member yang kembali</span>
      </div>
    </div>
  )
}

function Notes({ month, notes, onSaved, notify }) {
  const [f, setF] = useState(notes)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { setF(notes); setErr('') }, [notes, month])
  const dirty = ['highlights', 'issues', 'decisions'].some((k) => (f[k] || '') !== (notes[k] || ''))
  const save = async () => {
    setBusy(true); setErr('')
    try { onSaved(await adminApi(`/api/admin/direksi/notes?month=${month}`, { method: 'PUT', body: { highlights: f.highlights, issues: f.issues, decisions: f.decisions } })); notify('Catatan meeting tersimpan') }
    catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const box = (k, label, hint) => (
    <div className="min-w-0">
      <label className="mb-1 block text-sm font-bold" htmlFor={`note-${k}`}>{label}</label>
      <textarea id={`note-${k}`} className="input min-h-[150px] py-3 print:hidden" maxLength={4000} placeholder={hint} value={f[k] || ''} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} />
      <div className="hidden min-h-[60px] whitespace-pre-wrap break-words text-sm print:block">{f[k] || '–'}</div>
    </div>
  )
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-3 print:grid-cols-3">
        {box('highlights', 'Sorotan', 'Hal utama yang disampaikan ke direksi')}
        {box('issues', 'Kendala', 'Hambatan dan support yang dibutuhkan')}
        {box('decisions', 'Keputusan', 'Keputusan direksi, pemilik, dan tenggat')}
      </div>
      {err && <div className="mt-2 text-sm font-bold text-brand">{err}</div>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-charcoal/70">{notes.updatedAt ? `Terakhir disimpan ${new Date(notes.updatedAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} WIB oleh ${notes.updatedBy}.` : 'Belum ada catatan untuk bulan ini.'}</span>
        <button className="btn-primary no-print" onClick={save} disabled={busy || !dirty}>{busy ? 'Menyimpan…' : dirty ? 'Simpan catatan' : 'Tersimpan'}</button>
      </div>
    </div>
  )
}

export default function Direksi({ ctx }) {
  const [month, setMonth] = useState(thisMonth())
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [idx, setIdx] = useState(0)
  const [showAll, setShowAll] = useState(false)
  const [isFull, setIsFull] = useState(false)
  const root = useRef(null)

  useEffect(() => {
    let live = true; setError('')
    adminApi(`/api/admin/direksi/report?month=${month}`).then((x) => { if (live) setD(x) }).catch((e) => { if (live) setError(e.message) })
    return () => { live = false }
  }, [month])

  const go = useCallback((n) => setIdx((i) => Math.max(0, Math.min(TOTAL - 1, typeof n === 'function' ? n(i) : n))), [])
  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
      if (['ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); go((i) => i + 1) }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go((i) => i - 1) }
    }
    const onFs = () => setIsFull(!!document.fullscreenElement)
    window.addEventListener('keydown', onKey); document.addEventListener('fullscreenchange', onFs)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs) }
  }, [go])
  const toggleFull = () => { try { document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen?.() } catch { /* browser tidak mendukung */ } }

  const ready = d && d.month === month
  const slide = (n) => ({ n, active: idx === n - 1, showAll })
  const prevLabel = ready ? monthLabel(d.prevMonth) : ''
  const M = ready ? Object.fromEntries(d.metrics.map((m) => [m.key, m])) : {}
  const LVL = { bad: ['border-brand', 'Perlu tindakan'], warn: ['border-[#E8A317]', 'Perlu dicek'] }
  const pill = 'inline-flex h-11 items-center rounded-xl border border-line bg-white'
  const th = 'px-2 sm:px-3 py-2 text-left font-bold whitespace-nowrap'
  const OutletTable = ({ rows }) => (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full text-sm">
        <thead><tr className="bg-deep text-white"><th className={th}>Outlet</th><th className={`${th} hidden sm:table-cell print:table-cell`}>Area</th><th className={`${th} text-right`}>Stamp</th><th className={`${th} text-right`}>Member</th><th className={`${th} text-right`}>/hari buka</th></tr></thead>
        <tbody>{rows.map((o) => <tr key={o.name} className="border-b border-line"><td className="px-3 py-2 font-bold">{o.name}<div className="text-xs font-normal text-charcoal/70 sm:hidden print:hidden">{o.area}</div></td><td className="hidden px-3 py-2 sm:table-cell print:table-cell">{o.area}</td><td className="px-3 py-2 text-right tabular-nums">{num(o.stamps)}</td><td className="px-3 py-2 text-right tabular-nums">{num(o.members)}</td><td className="px-3 py-2 text-right tabular-nums">{dec(o.perOpenDay)}</td></tr>)}</tbody>
      </table>
    </div>
  )
  const sat = ready ? d.satisfaction : null
  const satTotal = sat ? sat.puas + sat.biasa + sat.tidak_puas : 0

  return (
    <div ref={root} className={isFull ? 'overflow-y-auto bg-[#FAF7F7] p-4' : ''}>
      <style>{PRINT_CSS}</style>
      <div className="no-print">
        <h1 className="text-xl font-extrabold">Report Direksi</h1>
        <p className="mb-3 text-sm text-charcoal/70">Bahan meeting direksi per bulan. Semua angka sama dengan halaman Ringkasan untuk rentang tanggal yang sama; tanpa nomor HP atau nama member.</p>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className={pill}>
            <button className="h-11 w-11 text-lg" onClick={() => { setMonth(shiftMonth(month, -1)); go(0) }} aria-label="Bulan sebelumnya">‹</button>
            <span className="min-w-[124px] px-1 text-center text-sm font-bold">{monthLabel(month)}</span>
            <button className="h-11 w-11 text-lg" onClick={() => { setMonth(shiftMonth(month, 1)); go(0) }} aria-label="Bulan berikutnya">›</button>
          </div>
          <div className={pill}>
            <button className="h-11 w-11 text-lg disabled:opacity-40" onClick={() => go((i) => i - 1)} disabled={showAll || idx === 0} aria-label="Slide sebelumnya">‹</button>
            <span className="w-14 text-center text-xs tabular-nums" data-testid="slide-pos">{showAll ? 'semua' : `${idx + 1} / ${TOTAL}`}</span>
            <button className="h-11 w-11 text-lg disabled:opacity-40" onClick={() => go((i) => i + 1)} disabled={showAll || idx === TOTAL - 1} aria-label="Slide berikutnya">›</button>
          </div>
          <button className="btn-ghost !min-h-[44px]" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Mode slide' : 'Lihat semua'}</button>
          <button className="btn-ghost !min-h-[44px] !hidden md:!inline-flex" onClick={toggleFull}>{isFull ? 'Keluar layar penuh' : 'Layar penuh'}</button>
          <button className="btn-primary !min-h-[44px]" onClick={() => window.print()} disabled={!ready}>Cetak / PDF</button>
        </div>
      </div>
      {!ready ? (error ? <div className="card text-brand">{error}</div> : <div className="text-sm">Memuat…</div>) : (
        <>
          <Slide {...slide(1)} kicker="Cimol Bojot AA · Stamp Bojot" title="Ringkasan Periode">
            <div className="mb-4 flex flex-wrap gap-2">
              <Tag>Periode: {monthLabel(d.month)}</Tag>
              <Tag>Pembanding: {prevLabel}</Tag>
              <Tag>Data per {d.today.split('-').reverse().join('/')}</Tag>
              {d.isCurrent && <Tag>Bulan berjalan</Tag>}
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 print:grid-cols-3" data-testid="direksi-tiles">
              {['newMembers', 'stamps', d.isCurrent ? 'activeMembers30d' : 'uniqueMembers', 'scanRatePct', 'repeat30dPct', 'csatPct'].map((k) => M[k] && <Big key={k} m={M[k]} prevLabel={prevLabel} />)}
            </div>
            <p className="mt-4 text-sm text-charcoal/70">
              {d.outletActive} dari {d.outletCount} outlet punya stamp di periode ini · Member yang stamp <b className="text-charcoal">{val(M.uniqueMembers)}</b> · Rating rata-rata <b className="text-charcoal">{val(M.avgRating)}</b> dari {val(M.ratings)} rating.
              {' '}Tingkat scan = stamp dibanding transaksi harian yang diinput outlet{d.transactions ? ` (${num(d.transactions)} transaksi)` : '; belum ada transaksi yang diinput'}. Kembali dalam 30 hari dihitung dari member yang sudah berumur 30 hari{d.repeat.cohort ? ` (${num(d.repeat.repeat)} dari ${num(d.repeat.cohort)})` : ''}.
            </p>
          </Slide>

          <Slide {...slide(2)} kicker="Tren" title="Stamp Harian & Member Kembali">
            <div className="grid gap-8 lg:grid-cols-2 print:grid-cols-2">
              <div className="min-w-0"><h3 className="mb-2 text-sm font-bold">Stamp per hari</h3><DayBars data={d.perDay} /></div>
              <div className="min-w-0"><h3 className="mb-2 text-sm font-bold">Per minggu: member baru vs kembali</h3>{d.weekly.length ? <WeekBars data={d.weekly} /> : <p className="text-sm text-charcoal/70">Belum ada stamp pada periode ini.</p>}</div>
            </div>
          </Slide>

          <Slide {...slide(3)} kicker="Rincian" title="Per Outlet">
            {!d.outletActive ? <p className="text-sm text-charcoal/70">Belum ada outlet dengan stamp di periode ini.</p> : (
              <div className={`grid gap-6 ${d.bottomOutlets.length ? 'lg:grid-cols-2 print:grid-cols-2' : ''}`}>
                <div className="min-w-0"><h3 className="mb-2 text-sm font-bold">{d.bottomOutlets.length ? 'Stamp terbanyak' : 'Stamp per outlet'}</h3><OutletTable rows={d.topOutlets.filter((o) => o.stamps)} /></div>
                {d.bottomOutlets.length > 0 && <div className="min-w-0"><h3 className="mb-2 text-sm font-bold">Stamp paling sedikit (di antara outlet yang aktif)</h3><OutletTable rows={d.bottomOutlets} /></div>}
              </div>
            )}
            <p className="mt-2 text-xs text-charcoal/70">Stamp per hari buka = stamp dibagi jumlah hari outlet itu punya minimal 1 stamp.</p>
          </Slide>

          <Slide {...slide(4)} kicker="Rincian" title="Reward & Kepuasan">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4">
              {['redemptionPct', 'balikLagiPct', 'avgRating', 'csatPct'].map((k) => <Big key={k} m={M[k]} prevLabel={prevLabel} />)}
            </div>
            <div className="mt-5 grid gap-6 md:grid-cols-2 print:grid-cols-2">
              <div className="text-sm">
                <h3 className="mb-2 font-bold">Voucher</h3>
                <div className="flex justify-between border-b border-line py-1.5"><span>Reward stamp diterbitkan</span><b className="tabular-nums">{num(d.rewards.issued)}</b></div>
                <div className="flex justify-between border-b border-line py-1.5"><span>Reward stamp ditukar</span><b className="tabular-nums">{num(d.rewards.used)}</b></div>
                <div className="flex justify-between border-b border-line py-1.5"><span>Voucher Balik Lagi diterbitkan</span><b className="tabular-nums">{num(d.rewards.blIssued)}</b></div>
                <div className="flex justify-between border-b border-line py-1.5"><span>Voucher Balik Lagi dipakai</span><b className="tabular-nums">{num(d.rewards.blUsed)}</b></div>
              </div>
              <div className="text-sm">
                <h3 className="mb-2 font-bold">Rating customer</h3>
                {!satTotal ? <p className="text-charcoal/70">Belum ada rating pada periode ini.</p> : [['Puas (4-5)', sat.puas, 'bg-okgreen'], ['Biasa (3)', sat.biasa, 'bg-[#E8A317]'], ['Tidak puas (1-2)', sat.tidak_puas, 'bg-brand']].map(([label, n, bg]) => (
                  <div key={label} className="flex items-center gap-2 py-1">
                    <span className="w-28 shrink-0">{label}</span>
                    <div className="h-4 min-w-0 flex-1 overflow-hidden rounded bg-[#FAF7F7]"><div className={bg} style={{ width: `${n / satTotal * 100}%`, height: '100%' }} /></div>
                    <b className="w-20 shrink-0 text-right tabular-nums">{num(n)} · {dec(n / satTotal * 100, 0)}%</b>
                  </div>
                ))}
              </div>
            </div>
          </Slide>

          <Slide {...slide(5)} kicker="Tindak lanjut" title="Perlu Perhatian">
            {!d.attention.length ? <p className="text-sm">Tidak ada selisih hadiah, member yang perlu dicek, atau outlet tanpa stamp di periode ini.</p> : (
              <ul className="grid gap-2 lg:grid-cols-2 print:grid-cols-2" data-testid="direksi-attention">
                {d.attention.map((a, i) => (
                  <li key={i} className={`rounded-r-lg border-l-4 bg-[#FAF7F7] px-3 py-2 ${LVL[a.level]?.[0] || 'border-line'}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm font-bold">{a.title}</span><span className="text-[11px] font-bold text-charcoal/70">{LVL[a.level]?.[1]}</span></div>
                    <div className="text-sm">{a.detail}</div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-charcoal/70">Rincian member dan selisih per outlet ada di menu Anti-fraud.</p>
          </Slide>

          <Slide {...slide(6)} kicker="Penutup" title="Catatan & Keputusan Meeting">
            <Notes month={d.month} notes={d.notes} notify={ctx.notify} onSaved={(n) => setD({ ...d, notes: n })} />
          </Slide>

          {!showAll && (
            <div className="no-print mt-3 flex justify-center gap-1.5" role="tablist" aria-label="Pilih slide">
              {Array.from({ length: TOTAL }, (_, i) => (
                <button key={i} role="tab" aria-selected={i === idx} aria-label={`Slide ${i + 1}`} onClick={() => go(i)} className="flex h-6 items-center px-1">
                  <span className={`block h-2.5 rounded-full transition-all ${i === idx ? 'w-7 bg-brand' : 'w-2.5 bg-line'}`} />
                </button>
              ))}
            </div>
          )}
          <p className="no-print mt-2 hidden text-center text-[11px] text-charcoal/70 md:block">Tombol panah ← → di keyboard untuk pindah slide.</p>
        </>
      )}
    </div>
  )
}
