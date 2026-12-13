import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, cpath, getDevice, isDemo, rememberQr, requestId, setDevice, fmtRp } from '../api.js'
import { Confetti, Dots, Header, PhoneForm, RedeemFlow, VoucherCard } from '../components/Shared.jsx'
import { FeedbackBlock, useFeedbackMeta } from '../components/Feedback.jsx'
import MemberCard from '../components/MemberCard.jsx'


// Lokasi hanya dipakai server untuk menghitung jarak ke gerobak. precise = GPS akurat (dipakai saat coba lagi).
function getPosition(timeoutMs = 1500, precise = false) {
  return new Promise((resolve) => {
    if (isDemo() || !('geolocation' in navigator)) return resolve(null)
    const t = setTimeout(() => resolve(null), timeoutMs + 300)
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(t); resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) }) },
      () => { clearTimeout(t); resolve(null) },
      { maximumAge: precise ? 0 : 120000, timeout: timeoutMs, enableHighAccuracy: precise },
    )
  })
}
// Scan otomatis: tunggu lebih lama hanya bila izin lokasi sudah pernah diberikan, supaya halaman tetap cepat
async function quickPosition() {
  let ms = 1500
  try {
    const st = await navigator.permissions?.query({ name: 'geolocation' })
    if (st?.state === 'granted') ms = 4000
    if (st?.state === 'denied') return null
  } catch { /* browser lama */ }
  return getPosition(ms)
}
const LOCATION_REASONS = ['jauh', 'need_location']
// Judul halaman error mengikuti masalahnya; isi pesannya dari server
const ERROR_TITLE = { qr_unknown: 'QR ini nggak dikenali', qr_replaced: 'QR ini sudah diganti', rate_limited: 'Lagi rame, tunggu sebentar ya', jauh: 'Lagi nggak di gerobak?', name_mismatch: 'Nama panggilannya beda', claim_locked: 'Terlalu banyak percobaan' }

export default function Scan() {
  const { token } = useParams()
  const [state, setState] = useState({ phase: 'loading' }) // loading | phone | result | error
  const [outlet, setOutlet] = useState(null)
  const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState('')
  const meta = useFeedbackMeta()
  const [reviewDone, setReviewDone] = useState({ taste: false, service: false })
  const [promoOn, setPromoOn] = useState(false)
  const [profile, setProfile] = useState({ name: '', source: '' })
  const [profileDone, setProfileDone] = useState(false)
  const [sources, setSources] = useState([])
  const [redeem, setRedeem] = useState(null)
  const reqId = useRef(requestId())
  const farOnce = useRef(false)
  const [loc, setLoc] = useState({ busy: false, msg: '' })

  useEffect(() => {
    rememberQr(token)
    let alive = true
    ;(async () => {
      const dev = getDevice()
      try {
        if (!dev) {
          const o = await api(`/api/outlet/${token}`, { device: false })
          if (!alive) return
          setOutlet(o)
          setState({ phase: 'phone' })
          return
        }
        const pos = await quickPosition()
        const res = await api('/api/stamp', { method: 'POST', device: false, body: { qrToken: token, requestId: reqId.current, deviceToken: dev, ...(pos || {}) } })
        if (!alive) return
        if (res.needPhone) { setDevice(null); setOutlet(res.outlet); setState({ phase: 'phone' }); return }
        apply(res)
      } catch (e) {
        if (alive) setState({ phase: 'error', message: e.message, code: e.code })
      }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  useEffect(() => { if (meta.sources?.length) setSources(meta.sources) }, [meta])

  function apply(res) {
    if (res.deviceToken) setDevice(res.deviceToken)
    setOutlet(res.outlet)
    setState({ phase: 'result', res })
  }

  async function submitPhone(phone, optIn, name) {
    setBusy(true); setFormErr('')
    try {
      // Tombol ditekan customer → boleh menunggu jawaban izin lokasi lebih lama
      const pos = await getPosition(outlet?.locationCheck ? 6000 : 1000, farOnce.current)
      const res = await api('/api/stamp', { method: 'POST', device: false, body: { qrToken: token, requestId: reqId.current, phone, name, optIn, deviceToken: getDevice(), ...(pos || {}) } })
      apply(res)
    } catch (e) {
      if (e.code === 'jauh') farOnce.current = true
      setFormErr(e.message)
    } finally { setBusy(false) }
  }

  // Stamp ditolak karena lokasi → baca GPS akurat lalu coba lagi (requestId baru)
  async function retryWithLocation() {
    setLoc({ busy: true, msg: '' })
    const pos = await getPosition(15000, true)
    if (!pos) { setLoc({ busy: false, msg: 'Lokasi belum terbaca. Izinkan akses Lokasi untuk situs ini di pengaturan browser, lalu coba lagi ya, Kak.' }); return }
    reqId.current = requestId()
    try {
      const res = await api('/api/stamp', { method: 'POST', device: false, body: { qrToken: token, requestId: reqId.current, deviceToken: getDevice(), ...pos } })
      apply(res)
      setLoc({ busy: false, msg: '' })
    } catch (e) { setLoc({ busy: false, msg: e.message }) }
  }

  async function togglePromo() {
    const next = !promoOn
    setPromoOn(next)
    try {
      // Kirim ulang stamp dengan requestId yang sama → idempoten; promoCode dicatat di stamp yang ada
      await api('/api/stamp', { method: 'POST', device: false, body: { qrToken: token, requestId: reqId.current, deviceToken: getDevice(), promoCode: next ? outlet.promoCode : '' } })
    } catch { /* abaikan */ }
  }

  async function saveProfile(skip = false) {
    try {
      await api('/api/profile', { method: 'POST', body: skip ? { skipped: true } : { name: profile.name || null, source: profile.source || null } })
    } catch { /* abaikan */ }
    setProfileDone(true)
  }

  function onUsed(d) {
    setState((s) => ({ ...s, res: { ...s.res, vouchers: s.res.vouchers.map((v) => (v.id === d.id ? d : v)) } }))
  }

  if (state.phase === 'loading') {
    return (
      <main className="cust">
        <Header title="Stamp Bojot" />
        <div className="px-4 pt-10 text-center">
          <div className="dots"><div className="dot" /><div className="dot" /><div className="dot" /><div className="dot" /><div className="dot" /></div>
          <div className="mt-4 text-sm text-charcoal/60">Ngecek stamp Kakak…</div>
        </div>
      </main>
    )
  }

  if (state.phase === 'error') {
    return (
      <main className="cust">
        <Header title="Stamp Bojot" />
        <div className="px-4 pt-6">
          <div className="card border-brand"><div className="font-extrabold">{ERROR_TITLE[state.code] || 'Stamp belum bisa diambil'}</div><p className="mt-1 text-sm">{state.message}</p></div>
          {state.code !== 'qr_replaced' && <button className="btn-ghost w-full mt-4" onClick={() => location.reload()}>Coba lagi</button>}
          <Link to={cpath('/saya')} className="tap-link block text-center text-sm mt-2">Lihat stamp &amp; voucher saya</Link>
        </div>
      </main>
    )
  }

  const jg = outlet?.joinGift

  if (state.phase === 'phone') {
    return (
      <main className="cust">
        <Header title={outlet?.name || 'Gerobak AA'} subtitle={outlet?.area} />
        <PhoneForm onSubmit={submitPhone} busy={busy} error={formErr} requireName locationNote={!!outlet?.locationCheck}
          headline={jg ? 'Gabung, langsung dapet hadiah.' : undefined}
          offer={jg ? { main: jg.kind === 'product' ? `${jg.title} buat Kakak, hari ini.` : `Potongan Rp${fmtRp(jg.valueRp)} buat belanja hari ini.`, note: [jg.kind !== 'product' && jg.minSpendRp > 0 ? `Min. belanja Rp${fmtRp(jg.minSpendRp)}` : '', 'Dipakai di gerobak ini sebelum bayar'].filter(Boolean).join(' · ') + '.' } : null}
          submitLabel={jg ? 'Gabung & ambil hadiah' : 'Ambil stamp'}
          sub={'Kumpulin stamp: ' + (outlet?.rewardTiers?.length ? outlet.rewardTiers : [{ stamps: outlet?.stampsPerReward || 5, title: outlet?.rewardTitle || 'Cimol Bojot kecil gratis' }]).map((t) => `${t.stamps} stamp = ${t.title}`).join(' · ') + '.'} />
        <div className="px-4 mt-6 text-xs text-charcoal/60">Udah pernah gabung tapi ganti HP? <Link className="tap-link" to={cpath('/saya')}>Masukkan nomor di sini</Link>.</div>
      </main>
    )
  }

  const { res } = state
  const pr = res.pendingReview
  const reviewPending = !!pr && ((pr.needTaste && !reviewDone.taste) || (pr.needService && !reviewDone.service))
  const gate = !!res.feedbackRequired && reviewPending // yang wajib: penilaian kunjungan SEBELUMNYA (sudah dilayani & dimakan)
  const canRedeem = !gate // sesi outlet aktif karena baru saja scan di sini
  const welcomeId = res.isNewMember ? res.welcomeVoucher?.id : null
  const shownAbove = (v) => v.id === welcomeId || v.id === res.joinGift?.id
  const activeVouchers = res.vouchers.filter((v) => v.status === 'active' && !shownAbove(v))
  const otherVouchers = res.vouchers.filter((v) => v.status !== 'active' && !shownAbove(v))

  return (
    <main className="cust relative overflow-hidden">
      {res.rewardIssued && <Confetti />}
      <Header title={outlet.name} subtitle={outlet.area} />

      <section className="px-4 pt-3 text-center">
        <MemberCard member={res.member} tiers={res.rewardTiers || outlet.rewardTiers} active={(res.cardFull ?? (res.rewardIssued && res.stampsActive === 0)) ? res.stampsPerReward : res.stampsActive} total={res.stampsPerReward}
          rewardTitle={outlet.rewardTitle} justStamped={res.granted} celebrate={res.cardFull ?? res.rewardIssued} />
        <h1 className="mt-5 text-2xl font-extrabold leading-tight">{res.headline}</h1>
        {LOCATION_REASONS.includes(res.reason) && (
          <div className="card border-brand mt-4 text-left">
            <div className="text-sm">{res.reason === 'jauh' ? 'Lagi di gerobak tapi tetap ditolak? Coba cek lokasi sekali lagi.' : 'Biar stamp masuk, kami perlu mastiin Kakak lagi di gerobak. Lokasi cuma dipakai buat ngukur jarak, nggak disimpan.'}</div>
            <button className="btn-primary w-full mt-3" disabled={loc.busy} onClick={retryWithLocation}>{loc.busy ? 'Ngecek lokasi…' : res.reason === 'jauh' ? 'Cek lokasi lagi' : 'Izinkan lokasi & ambil stamp'}</button>
            {loc.msg && <div className="mt-2 text-sm text-brand font-bold">{loc.msg}</div>}
          </div>
        )}
        {res.joinGift && (
          <div className="mt-4 text-left">
            <VoucherCard v={res.vouchers.find((v) => v.id === res.joinGift.id) || res.joinGift} canRedeem={canRedeem} onRedeem={setRedeem} hint="Isi penilaian di bawah dulu." />
          </div>
        )}
        {res.isNewMember && res.welcomeVoucher && (
          <div className="mt-4 text-left">
            {res.joinGift && <div className="text-xs font-bold text-charcoal/70 mb-1.5">Bonus kalau balik lagi:</div>}
            <VoucherCard v={res.welcomeVoucher} canRedeem={canRedeem} onRedeem={setRedeem} hint="Isi penilaian di bawah dulu." />
          </div>
        )}
      </section>

      {pr && outlet.feedbackPrompt && (
        <section className="px-4 mt-6">
          <div className={`card space-y-5 ${gate ? 'border-brand' : ''}`}>
            {gate && <div className="text-xs font-bold text-deep">Nilai kunjungan sebelumnya dulu ya, Kak, biar voucher bisa ditukar.</div>}
            {pr.needTaste && (
              <FeedbackBlock kind="taste" stampId={pr.stampId} meta={meta} onDone={() => setReviewDone((d) => ({ ...d, taste: true }))}
                title={`Cimol dari ${pr.outletName} ${pr.whenText}, rasanya gimana?`} />
            )}
            {pr.needService && (
              <FeedbackBlock kind="service" stampId={pr.stampId} meta={meta} onDone={() => setReviewDone((d) => ({ ...d, service: true }))}
                title={`Pelayanan crew di ${pr.outletName} ${pr.whenText} gimana?`} />
            )}
          </div>
        </section>
      )}

      {res.askFeedback && outlet.feedbackPrompt && !pr && (
        <section className="px-4 mt-4">
          <div className="card">
            <FeedbackBlock kind="service" stampId={res.stampId} meta={meta} title="Udah dilayani? Pelayanan crew hari ini gimana?" />
            <div className="mt-2 text-xs text-charcoal/60">Boleh diisi nanti. Rasa cimolnya kita tanya setelah dimakan — pas scan berikutnya atau di halaman “Stamp & voucher saya”.</div>
          </div>
        </section>
      )}

      {activeVouchers.length > 0 && (
        <section className="px-4 mt-6 space-y-3">
          <div className="font-extrabold">Voucher Kakak</div>
          {activeVouchers.map((v) => {
            const elsewhere = v.onlyOutletId && v.onlyOutletId !== outlet.id   // hadiah gabung dari gerobak lain
            return <VoucherCard key={v.id} v={v} canRedeem={canRedeem && !elsewhere} onRedeem={setRedeem}
              hint={elsewhere ? `Hadiah gabung cuma bisa dipakai hari ini di ${v.onlyOutletName}.` : 'Isi penilaian di atas dulu.'} />
          })}
        </section>
      )}
      {otherVouchers.filter((v) => v.status === 'scheduled').length > 0 && (
        <section className="px-4 mt-4 space-y-3">
          {otherVouchers.filter((v) => v.status === 'scheduled').map((v) => <VoucherCard key={v.id} v={v} canRedeem={false} />)}
        </section>
      )}

      {!gate && res.granted && outlet.promoCode && outlet.promoQuestion && (
        <section className="px-4 mt-4">
          <button className={`chip w-full justify-center ${promoOn ? 'chip-on' : ''}`} onClick={togglePromo}>{promoOn ? '✓ ' : ''}{outlet.promoQuestion}</button>
        </section>
      )}

      {!gate && res.askProfile && !profileDone && (
        <section className="px-4 mt-4">
          <div className="card">
            {!res.member.name && (
              <>
                <div className="font-bold text-sm">Boleh tahu nama panggilannya?</div>
                <input className="input mt-2 mb-3" maxLength={40} placeholder="Nama panggilan" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
              </>
            )}
            <div className="font-bold text-sm">Tahu Cimol Bojot AA dari mana?</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {sources.map((s) => <button key={s} className={`chip ${profile.source === s ? 'chip-on' : ''}`} onClick={() => setProfile({ ...profile, source: s })}>{s}</button>)}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button className="btn-ghost" onClick={() => saveProfile(true)}>Lewati</button>
              <button className="btn-primary" onClick={() => saveProfile(false)} disabled={!profile.name && !profile.source}>Simpan</button>
            </div>
          </div>
        </section>
      )}

      <div className="px-4 mt-6 text-center text-sm">
        <Link to={cpath('/saya')} className="tap-link">Lihat stamp &amp; voucher saya</Link>
      </div>

      {redeem && (
        <RedeemFlow voucher={redeem} qrToken={token} outletName={outlet.name} countdownSec={outlet.redeemCountdownSec}
          onClose={() => setRedeem(null)} onUsed={onUsed} />
      )}
    </main>
  )
}

