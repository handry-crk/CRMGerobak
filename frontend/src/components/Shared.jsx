import { useEffect, useState } from 'react'
import { api, fmtRp, fmtTanggal } from '../api.js'

export function Header({ title, subtitle }) {
  return (
    <header className="flex items-center gap-3 px-4 pt-4 pb-2">
      <div className="w-10 h-10 rounded-xl bg-brand grid place-items-center shrink-0" aria-hidden>
        <div className="w-5 h-5 rounded-full bg-white grid place-items-center"><div className="w-2 h-2 rounded-full bg-brand" /></div>
      </div>
      <div className="min-w-0">
        <div className="text-xs font-bold text-deep uppercase tracking-wide">Cimol Bojot AA</div>
        <div className="font-extrabold leading-tight line-clamp-2">{title}</div>
        {subtitle && <div className="text-xs text-charcoal/60 truncate">{subtitle}</div>}
      </div>
    </header>
  )
}

export function Dots({ active, total, pop }) {
  return (
    <div className="dots" aria-label={`${active} dari ${total} stamp`}>
      {Array.from({ length: total }).map((_, i) => (
        <div key={i} className={`dot ${i < active ? 'on' : ''} ${pop && i === active - 1 ? 'stamp-pop' : ''}`} />
      ))}
    </div>
  )
}

export function Confetti() {
  const colors = ['#D7191F', '#F7D4D5', '#B32E26', '#FFC857', '#1E8E3E']
  return (
    <div className="confetti pointer-events-none absolute inset-x-0 top-0 h-64 overflow-hidden" aria-hidden>
      {Array.from({ length: 24 }).map((_, i) => (
        <span key={i} style={{ left: `${(i * 37) % 100}%`, background: colors[i % colors.length], animationDelay: `${(i % 6) * 0.08}s` }} />
      ))}
    </div>
  )
}

export function VoucherCard({ v, canRedeem, onRedeem, hint }) {
  const scheduled = v.status === 'scheduled'
  return (
    <div className={`card ${v.status === 'active' ? 'border-brand bg-tint/40' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {v.type === 'gabung' && <div className="text-[11px] font-extrabold uppercase tracking-wide text-brand">Hadiah gabung</div>}
          <div className="font-extrabold leading-tight">{v.title}</div>
          <div className="text-[13px] text-charcoal/70 mt-1">
            {v.type === 'gabung'
              ? [v.minSpendRp > 0 ? `Min. belanja Rp${fmtRp(v.minSpendRp)}` : '', v.status === 'active' ? `Berlaku hari ini saja di ${v.onlyOutletName || 'gerobak ini'}` : ''].filter(Boolean).join(' · ')
              : <>{scheduled ? `Berlaku ${fmtTanggal(v.validFrom, { year: undefined })}–${fmtTanggal(v.validTo)}` : `Berlaku sampai ${fmtTanggal(v.validTo)}`}{v.description ? ` · ${v.description}` : ''}</>}
          </div>
        </div>
        {v.valueRp > 0 && <div className="text-brand font-extrabold whitespace-nowrap">Rp{fmtRp(v.valueRp)}</div>}
      </div>
      {v.status === 'active' && (
        <div className="mt-3">
          {v.options?.length > 0 && <div className="text-xs text-charcoal/80 mb-2">Bebas pilih satu: <b>{v.options.join(' · ')}</b></div>}
          {v.isDiscount && <div className="text-xs text-deep font-bold mb-2">Tukar <u>sebelum bayar</u> ya, Kak.</div>}
          <button className="btn-primary w-full" disabled={!canRedeem} onClick={() => onRedeem(v)}>Tukar sekarang di gerobak</button>
          {!canRedeem && <div className="text-xs text-center mt-2 text-charcoal/70">{hint || 'Scan QR gerobak dulu ya, Kak.'}</div>}
        </div>
      )}
      {scheduled && <div className="text-xs mt-2 text-deep font-bold">Bisa dipakai mulai {fmtTanggal(v.validFrom, { year: undefined })}. Tinggal scan QR di gerobak, lalu tekan Tukar.</div>}
      {v.status === 'used' && <div className="text-xs mt-2 text-charcoal/60">Sudah ditukar {v.usedOutletName ? `di ${v.usedOutletName}` : ''} · {fmtTanggal(v.usedAt)}</div>}
    </div>
  )
}

/** Bottom sheet konfirmasi + layar penukaran merah bata (tone CRK). Crew hanya melihat, tidak menyentuh perangkat. */
export function RedeemFlow({ voucher, qrToken, outletName, countdownSec = 180, onClose, onUsed }) {
  const [step, setStep] = useState('confirm') // confirm | busy | green | done | error
  const [err, setErr] = useState('')
  const [data, setData] = useState(null)
  const [left, setLeft] = useState(countdownSec)
  const [clock, setClock] = useState('')
  const [choice, setChoice] = useState('')   // pilihan menu untuk hadiah yang punya pilihan
  const needChoice = voucher.options?.length > 0

  useEffect(() => {
    if (step !== 'green') return
    const end = Date.now() + countdownSec * 1000
    const tick = () => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000))
      setLeft(s)
      setClock(new Date().toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false }))
      if (s <= 0) { clearInterval(t); setStep('done') }
    }
    const t = setInterval(tick, 250)
    tick() // jam langsung tampil, tidak menunggu detak pertama
    return () => clearInterval(t)
  }, [step, countdownSec])

  async function doRedeem() {
    setStep('busy')
    try {
      const d = await api(`/api/voucher/${voucher.id}/redeem`, { method: 'POST', body: { qrToken, ...(needChoice ? { choice } : {}) } })
      setData(d)
      onUsed?.(d)
      setStep('green')
    } catch (e) {
      setErr(e.message)
      setStep('error')
    }
  }

  if (step === 'confirm' || step === 'busy' || step === 'error') {
    return (
      <div className="cust-overlay bg-black/50 items-end" onClick={onClose}>
        <div className="cust-sheet bg-white rounded-t-3xl p-5" style={{ paddingBottom: 'calc(24px + env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()}>
          <div className="font-extrabold text-lg">{voucher.title}</div>
          <p className="mt-2 text-sm">{voucher.isDiscount ? 'Pakai sebelum bayar. ' : ''}Tekan <b>Tukar</b> di depan crew, lalu tunjukkan layar merahnya. Setelah ditekan, voucher langsung terpakai.</p>
          {needChoice && (
            <div className="mt-4" role="radiogroup" aria-label="Pilih menu">
              <div className="text-sm font-bold">Mau yang mana, Kak?</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {voucher.options.map((o) => <button type="button" key={o} role="radio" aria-checked={choice === o} className={`chip min-h-[44px] px-4 ${choice === o ? 'chip-on' : ''}`} onClick={() => setChoice(o)}>{o}</button>)}
              </div>
            </div>
          )}
          {step === 'error' && <div className="mt-3 text-sm text-brand font-bold">{err}</div>}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button className="btn-ghost" onClick={onClose}>Nanti dulu</button>
            <button className="btn-primary" disabled={step === 'busy' || (needChoice && !choice)} onClick={doRedeem}>{step === 'busy' ? 'Sebentar…' : 'Tukar'}</button>
          </div>
        </div>
      </div>
    )
  }

  const pct = Math.round((left / countdownSec) * 100)
  const green = step === 'green'
  return (
    <div className="cust-overlay bg-black/70">
    <div className={`cust-sheet flex flex-col ${green ? 'bg-bata text-cream' : 'bg-cream text-charcoal/70'}`} style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center min-h-0">
        <div className="text-sm font-bold uppercase tracking-widest opacity-90">{green ? 'Voucher ditukar' : 'Sudah ditukar'}</div>
        <div className="mt-3 text-[clamp(26px,8.5vw,36px)] font-extrabold leading-tight">{voucher.title}</div>
        {(data?.crewInstruction || voucher.crewInstruction) && <div className={`mt-3 inline-block rounded-xl px-4 py-2 text-base font-bold ${green ? 'bg-cream/20' : 'bg-charcoal/10'}`}>Crew: {data?.crewInstruction || voucher.crewInstruction}</div>}
        <div className="mt-5 text-lg font-bold">{outletName || data?.usedOutletName}</div>
        {green ? (
          <>
            <div className="mt-1 text-[clamp(34px,11vw,48px)] font-extrabold tabular-nums"><span className="live-dot" aria-hidden />{clock}</div>
            <div className="mt-5 rounded-2xl bg-cream text-bata px-5 py-1 text-[clamp(44px,15vw,60px)] font-extrabold tracking-[0.3em] pl-[calc(1.25rem+0.3em)]">{data?.redeemCode}</div>
            <div className="mt-8 w-full max-w-xs h-3 rounded-full bg-cream/30 overflow-hidden"><div className="h-full bg-cream transition-all" style={{ width: `${pct}%` }} /></div>
            <div className="mt-2 text-sm opacity-90">Berlaku {left} detik lagi</div>
          </>
        ) : (
          <div className="mt-4 text-lg">Sudah ditukar {data?.usedAt ? fmtTanggal(data.usedAt) : ''}</div>
        )}
      </div>
      <div className="p-5">
        <button className={`btn w-full ${green ? 'bg-cream/20 text-cream' : 'bg-charcoal/10 text-charcoal'}`} onClick={onClose}>{green ? (voucher.isDiscount ? 'Selesai, potongan sudah dipakai' : 'Selesai, hadiah sudah diterima') : 'Tutup'}</button>
      </div>
    </div>
    </div>
  )
}

/** Nomor diseragamkan ke 08xxxxxxxx: hanya angka, +62/62 di depan otomatis jadi 0. */
export function tidyPhone(raw) {
  let d = (raw || '').replace(/\D/g, '')
  if (d.startsWith('62')) d = '0' + d.slice(2)
  else if (d.startsWith('8')) d = '0' + d
  return d.slice(0, 13)
}
export const phoneOk = (p) => /^08\d{8,11}$/.test(p)

export function PhoneForm({ onSubmit, busy, error, headline, sub, offer, requireName = false, submitLabel = 'Ambil stamp', locationNote = false, returning = false }) {
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [optIn, setOptIn] = useState(true)
  const ready = phoneOk(phone) && (!requireName || name.trim().length >= 2)
  return (
    <form className="px-4 pt-2" onSubmit={(e) => { e.preventDefault(); if (ready) onSubmit(phone, optIn, name.trim()) }}>
      <h1 className="text-2xl font-extrabold leading-tight">{headline || 'Scan, dapet stamp.'}</h1>
      {offer && (
        <div className="mt-3 rounded-2xl border-2 border-brand bg-tint/50 px-4 py-3">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-brand">Hadiah gabung</div>
          <div className="font-extrabold leading-snug">{offer.main}</div>
          {offer.note && <div className="text-xs text-charcoal/80 mt-0.5">{offer.note}</div>}
        </div>
      )}
      <p className="mt-3 text-charcoal/80">{sub}</p>
      {requireName && (
        <>
          <label className="block mt-5 text-sm font-bold" htmlFor="name">Nama panggilan</label>
          <input id="name" className="input mt-1" autoComplete="given-name" placeholder="Contoh: Dina" maxLength={40} value={name}
            onChange={(e) => setName(e.target.value)} autoFocus required />
        </>
      )}
      <label className={`block ${requireName ? 'mt-3' : 'mt-5'} text-sm font-bold`} htmlFor="phone">No. WhatsApp</label>
      <input id="phone" className="input mt-1" inputMode="numeric" autoComplete="tel-national" placeholder="081234567890" value={phone}
        onChange={(e) => setPhone(tidyPhone(e.target.value))} autoFocus={!requireName} required />
      {phone && !phoneOk(phone) && <div className="mt-1 text-xs text-charcoal/60">Tulis mulai 08, 10–13 angka.</div>}
      {error && <div className="mt-2 text-sm text-brand font-bold">{error}</div>}
      <button className="btn-primary w-full mt-4" disabled={busy || !ready}>{busy ? 'Sebentar…' : submitLabel}</button>
      {returning
        ? <p className="mt-3 text-xs text-charcoal/70">Nama dan nomor cuma dipakai buat mencocokkan akun Kakak. <a className="underline font-bold text-deep" href="/privasi" target="_blank" rel="noopener">Kebijakan Privasi</a></p>
        : <p className="mt-3 text-xs text-charcoal/70">Nomor cuma dipakai buat stamp, voucher &amp; info promo. Nggak ada spam.{locationNote ? ' Izin lokasi cuma buat mastiin Kakak lagi di gerobak.' : ''} Dengan lanjut, Kakak setuju dengan <a className="underline font-bold text-deep" href="/privasi" target="_blank" rel="noopener">Kebijakan Privasi</a>.</p>}
      {/* Pilihan promo hanya saat daftar; member lama mengaturnya di halaman "Stamp & voucher saya" */}
      {!returning && <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /> Boleh kirim info promo via WhatsApp</label>}
    </form>
  )
}
