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

function StampMark() {
  // Cap tinta: cakram merah, cincin putus-putus, centang
  return (
    <svg viewBox="0 0 48 48" className="w-full h-full" aria-hidden>
      <circle cx="24" cy="24" r="22" fill="#D7191F" />
      <circle cx="24" cy="24" r="17.5" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="1.4" strokeDasharray="2.6 3" />
      <path d="M16.5 24.5l5.2 5.2 10.2-11" fill="none" stroke="#fff" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Gift({ className = '' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3.5" y="10" width="17" height="10.5" rx="2" /><path d="M2.5 6.8h19V10h-19zM12 6.8v13.7M12 6.8c-1.2-3.6-5.6-3.4-5.2-.9.3 1.5 3 1.2 5.2.9zm0 0c1.2-3.6 5.6-3.4 5.2-.9-.3 1.5-3 1.2-5.2.9z" />
    </svg>
  )
}

/**
 * Kartu member digital.
 * - Depan: nama, nomor (dimasker), slot stamp yang "dicap" + hitungan.
 * - Belakang (tap untuk balik): data diri; nama bisa diubah bila `editable`.
 * justStamped=true → cap terakhir mendarat dengan animasi + cincin tinta.
 */
export default function MemberCard({ member, active, total, rewardTitle, tiers, justStamped = false, celebrate = false, editable = false, onNameSaved }) {
  const [flipped, setFlipped] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(member.name || '')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const count = useCountUp(active, justStamped && active > 0)
  // Tangga hadiah: tiap tingkat ditandai ikon kado di slotnya; teks bawah menunjuk hadiah berikutnya
  const ladder = tiers?.length ? tiers : [{ stamps: total, title: rewardTitle }]
  const giftAt = new Set(ladder.map((t) => t.stamps))
  const next = ladder.find((t) => t.stamps > active) || ladder[ladder.length - 1]
  const left = Math.max(0, next.stamps - active)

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
    ['No. member', member.memberNo || '–'],
    ['No. WhatsApp', member.maskedPhone],
    ['Kota', member.city || '–'],
    ['Member sejak', fmtTanggal(member.joinedAt)],
    ['Kunjungan', `${member.visits}×`],
    ['Total stamp', member.stampsTotal],
  ]

  const cols = Math.min(total, 5)
  return (
    <div className={`mcard ${flipped ? 'is-flipped' : ''}`}>
      <div className="mcard-inner">
        {/* ---------- DEPAN ---------- */}
        <div className="mcard-face mcard-front" role="button" tabIndex={0} aria-label="Kartu member. Ketuk untuk lihat data diri."
          onClick={() => setFlipped(true)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setFlipped(true)}>
          <div className="mcard-top">
            <div className="mcard-shine" aria-hidden />
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="mcard-logo" aria-hidden><i /></span>
                <div className="min-w-0 text-left leading-tight">
                  <div className="text-[11px] font-bold uppercase tracking-[0.16em] opacity-85">Cimol Bojot AA</div>
                  <div className="text-[15px] font-extrabold">Stamp Bojot</div>
                </div>
              </div>
              <span className="mcard-chip">{member.isStaff ? 'CREW' : 'MEMBER'}</span>
            </div>
            <div className="mt-4 flex items-end justify-between gap-3">
              <div className="min-w-0 text-left">
                <div className="text-[22px] font-extrabold leading-tight truncate">{member.name || 'Kak Member'}</div>
                <div className="text-[13px] opacity-85 tabular-nums mt-0.5">{member.maskedPhone} · {member.memberNo || ''}</div>
              </div>
              <div className="text-right shrink-0 leading-none" aria-live="polite">
                <span className={`text-[40px] font-extrabold tabular-nums inline-block ${justStamped ? 'count-bump' : ''}`}>{count}</span>
                <span className="text-[15px] font-bold opacity-85">/{total}</span>
                <div className="text-[11px] font-bold uppercase tracking-widest opacity-80 mt-1">stamp</div>
              </div>
            </div>
          </div>

          <div className="mcard-perf" aria-hidden />

          <div className="mcard-bottom">
            <div className="slots" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} aria-label={`${active} dari ${total} stamp`}>
              {Array.from({ length: total }).map((_, i) => {
                const filled = i < active
                const newest = justStamped && i === active - 1
                const last = giftAt.has(i + 1)
                return (
                  <div key={i} className={`slot ${last && !filled ? 'slot-gift' : ''}`}>
                    {filled ? (
                      <div className={`stamp ${newest ? 'stamp-new' : justStamped || celebrate ? 'stamp-in' : ''}`}
                        style={{ '--tilt': `${TILT[i % TILT.length]}deg`, animationDelay: newest ? '380ms' : `${i * 70}ms` }}>
                        <StampMark />
                      </div>
                    ) : last ? <Gift className="w-[46%] h-[46%]" /> : <span className="slot-num">{i + 1}</span>}
                    {newest && <span className="ink-ring" aria-hidden />}
                  </div>
                )
              })}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-[13px] font-bold text-left leading-snug">
                {left === 0 ? <>Penuh! <span className="text-brand">{next.title}</span></> : <>{left} stamp lagi <span className="text-charcoal/50">→</span> <span className="text-brand">{next.title}</span></>}
              </span>
              <span className="mcard-more">Data diri ›</span>
            </div>
          </div>
        </div>

        {/* ---------- BELAKANG ---------- */}
        <div className="mcard-face mcard-back" onClick={() => !editing && setFlipped(false)}>
          <div className="flex items-center justify-between">
            <div className="text-[12px] font-extrabold uppercase tracking-widest text-deep">Data diri</div>
            <button className="mcard-more" onClick={(e) => { e.stopPropagation(); setEditing(false); setFlipped(false) }}>‹ Lihat kartu</button>
          </div>
          {editing ? (
            <form className="mt-3 text-left" onSubmit={saveName} onClick={(e) => e.stopPropagation()}>
              <label className="text-[13px] font-bold block" htmlFor="mc-name">Nama panggilan</label>
              <div className="mt-1 flex gap-2">
                <input id="mc-name" className="input min-h-[44px]" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                <button className="btn-primary min-h-[44px] px-4" disabled={saving}>{saving ? '…' : 'Simpan'}</button>
              </div>
              {err && <div className="text-[13px] text-brand font-bold mt-1">{err}</div>}
            </form>
          ) : (
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="text-[20px] font-extrabold truncate text-left">{member.name || 'Belum ada nama'}</div>
              {editable && <button className="chip min-h-[44px] px-4 text-[13px]" onClick={(e) => { e.stopPropagation(); setName(member.name || ''); setEditing(true) }}>Ubah nama</button>}
            </div>
          )}
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-left">
            {rows.map(([k, v], i) => (
              <div key={k} className="data-row" style={{ animationDelay: `${120 + i * 45}ms` }}>
                <dt className="text-[11px] uppercase tracking-wide text-charcoal/55">{k}</dt>
                <dd className="text-[15px] font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  )
}
