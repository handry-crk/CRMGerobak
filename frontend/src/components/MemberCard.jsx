import { useEffect, useState } from 'react'
import { api, fmtTanggal } from '../api.js'

// Sudut kecil per slot supaya cap terasa "dicap tangan", bukan dicetak mesin
const TILT = [-7, 5, -3, 8, -5, 4, -8, 6, -4, 7]

function useCountUp(target, run) {
  const [n, setN] = useState(run ? Math.max(0, target - 1) : target)
  useEffect(() => {
    if (!run) { setN(target); return }
    const t = setTimeout(() => setN(target), 650) // naik tepat saat cap terakhir mendarat
    return () => clearTimeout(t)
  }, [target, run])
  return n
}

function Cimol() {
  // Cap: bulatan cimol dengan kilau kecil
  return (
    <svg viewBox="0 0 40 40" className="w-full h-full" aria-hidden>
      <circle cx="20" cy="20" r="17" fill="#fff" />
      <circle cx="20" cy="20" r="12.5" fill="#D7191F" />
      <path d="M13.5 20.5l4.2 4.2 8.8-9.4" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * Kartu member digital.
 * - Depan: nama, nomor (dimasker), slot stamp yang "dicap" + hitungan.
 * - Belakang (tap untuk balik): data diri; nama bisa diubah bila `editable`.
 * justStamped=true → cap terakhir mendarat dengan animasi + cincin tinta.
 */
export default function MemberCard({ member, active, total, rewardTitle, justStamped = false, celebrate = false, editable = false, onNameSaved }) {
  const [flipped, setFlipped] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(member.name || '')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const count = useCountUp(active, justStamped && active > 0)
  const left = Math.max(0, total - active)

  async function saveName(e) {
    e.preventDefault(); e.stopPropagation()
    if (name.trim().length < 2) { setErr('Minimal 2 huruf ya, Kak.'); return }
    setSaving(true); setErr('')
    try {
      const r = await api('/api/profile', { method: 'POST', body: { name: name.trim() } })
      setEditing(false)
      onNameSaved?.(r.member)
    } catch (e2) { setErr(e2.message) } finally { setSaving(false) }
  }

  const rows = [
    ['Nomor WA', member.maskedPhone],
    ['Kota', member.city || '–'],
    ['Member sejak', fmtTanggal(member.joinedAt)],
    ['Kunjungan', `${member.visits}×`],
    ['Total stamp', member.stampsTotal],
    ['Hadiah didapat', `${member.rewardsEarned || 0}×`],
  ]

  return (
    <div className={`mcard ${flipped ? 'is-flipped' : ''}`}>
      <div className="mcard-inner">
        {/* ---------- DEPAN ---------- */}
        <div className="mcard-face mcard-front" role="button" tabIndex={0} aria-label="Kartu member. Ketuk untuk lihat data diri."
          onClick={() => setFlipped(true)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setFlipped(true)}>
          <div className="mcard-shine" aria-hidden />
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] opacity-80">Cimol Bojot AA</div>
              <div className="text-lg font-extrabold leading-tight">Stamp Bojot</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-widest opacity-70">No. member</div>
              <div className="font-bold tabular-nums tracking-wider text-sm">{member.memberNo || '——'}</div>
            </div>
          </div>

          <div className="mt-4 flex items-end justify-between gap-3">
            <div className="min-w-0 text-left">
              <div className="text-xl font-extrabold truncate">{member.name || 'Kak Member'}</div>
              <div className="text-xs opacity-80 tabular-nums">{member.maskedPhone}</div>
            </div>
            <div className="text-right shrink-0" aria-live="polite">
              <span className={`text-3xl font-extrabold tabular-nums inline-block ${justStamped ? 'count-bump' : ''}`}>{count}</span>
              <span className="text-sm font-bold opacity-80">/{total} stamp</span>
            </div>
          </div>

          <div className="mt-3 flex justify-between gap-2" aria-label={`${active} dari ${total} stamp`}>
            {Array.from({ length: total }).map((_, i) => {
              const filled = i < active
              const newest = justStamped && i === active - 1
              return (
                <div key={i} className="slot">
                  {filled && (
                    <div className={`stamp ${newest ? 'stamp-new' : justStamped || celebrate ? 'stamp-in' : ''}`}
                      style={{ '--tilt': `${TILT[i % TILT.length]}deg`, animationDelay: newest ? '380ms' : `${i * 70}ms` }}>
                      <Cimol />
                    </div>
                  )}
                  {newest && <span className="ink-ring" aria-hidden />}
                  {!filled && i === total - 1 && <span className="text-[9px] font-bold leading-none text-center opacity-80">GRATIS</span>}
                </div>
              )
            })}
          </div>

          <div className="mt-3 flex items-center justify-between text-xs">
            <span className="font-bold">{left === 0 ? `Penuh! ${rewardTitle}` : `${left} lagi → ${rewardTitle}`}</span>
            <span className="opacity-70">Data diri ›</span>
          </div>
        </div>

        {/* ---------- BELAKANG ---------- */}
        <div className="mcard-face mcard-back" onClick={() => !editing && setFlipped(false)}>
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold uppercase tracking-widest text-deep">Data diri</div>
            <button className="text-xs font-bold text-deep underline" onClick={(e) => { e.stopPropagation(); setEditing(false); setFlipped(false) }}>‹ Kartu</button>
          </div>
          {editing ? (
            <form className="mt-2 text-left" onSubmit={saveName} onClick={(e) => e.stopPropagation()}>
              <label className="text-xs font-bold block" htmlFor="mc-name">Nama panggilan</label>
              <div className="mt-1 flex gap-2">
                <input id="mc-name" className="input min-h-[40px]" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                <button className="btn-primary min-h-[40px] px-4" disabled={saving}>{saving ? '…' : 'Simpan'}</button>
              </div>
              {err && <div className="text-xs text-brand font-bold mt-1">{err}</div>}
            </form>
          ) : (
            <div className="mt-1 flex items-center justify-between gap-2">
              <div className="text-lg font-extrabold truncate text-left">{member.name || 'Belum ada nama'}</div>
              {editable && <button className="chip min-h-[32px] px-3 text-xs" onClick={(e) => { e.stopPropagation(); setName(member.name || ''); setEditing(true) }}>Ubah nama</button>}
            </div>
          )}
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-left">
            {rows.map(([k, v], i) => (
              <div key={k} className="data-row" style={{ animationDelay: `${120 + i * 45}ms` }}>
                <dt className="text-[10px] uppercase tracking-wide text-charcoal/50">{k}</dt>
                <dd className="text-sm font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  )
}
