import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtTanggal, getDevice, isDemo, lastQr, setDevice } from '../api.js'
import { Dots, Header, PhoneForm, RedeemFlow, VoucherCard } from '../components/Shared.jsx'
import { FeedbackBlock, useFeedbackMeta } from '../components/Feedback.jsx'
import MemberCard from '../components/MemberCard.jsx'

export default function Me() {
  const [data, setData] = useState(null)
  const [phase, setPhase] = useState(getDevice() ? 'loading' : 'phone')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [redeem, setRedeem] = useState(null)
  const [showHistory, setShowHistory] = useState(false)
  const [del, setDel] = useState(null) // null | 'ask' | 'busy'
  const qr = lastQr()
  const meta = useFeedbackMeta()

  async function load() {
    try {
      const d = await api('/api/me')
      setData(d)
      setPhase('ok')
    } catch (e) {
      if (e.status === 401) { setDevice(null); setPhase('phone') } else setErr(e.message)
    }
  }
  useEffect(() => { if (phase === 'loading') load() }, [phase])

  async function switchDevice(phone, _optIn, name) {
    setBusy(true); setErr('')
    try {
      const r = await api('/api/me/switch-device', { method: 'POST', device: false, body: { phone, name } })
      setDevice(r.deviceToken)
      setPhase('loading')
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  async function toggleOptIn() {
    const r = await api('/api/me/opt-out', { method: 'POST' })
    setData((d) => ({ ...d, member: { ...d.member, optIn: r.optIn } }))
  }

  async function deleteAccount() {
    setDel('busy')
    try {
      await api('/api/me/delete', { method: 'POST', body: { confirm: true } })
      setDevice(null); setDel(null); setPhase('deleted')
    } catch (e) { setErr(e.message); setDel(null) }
  }

  if (phase === 'deleted') {
    return (
      <main className="cust">
        <Header title="Stamp Bojot" subtitle="Akun dihapus" />
        <div className="px-4 pt-6"><div className="card"><div className="font-extrabold">Akun Kakak sudah dihapus.</div>
          <p className="mt-1 text-sm text-charcoal/80">Nomor, nama, stamp dan voucher sudah tidak tersimpan. Makasih udah pernah mampir. Kalau mau gabung lagi, tinggal scan QR di gerobak ya.</p></div></div>
      </main>
    )
  }

  if (phase === 'phone') {
    return (
      <main className="cust">
        <Header title="Stamp Bojot" subtitle="Stamp & voucher saya" />
        <PhoneForm onSubmit={switchDevice} busy={busy} error={err} headline="Lanjutin stamp di HP ini" sub="Masukkan nama panggilan dan nomor WhatsApp yang dipakai saat gabung." submitLabel="Lanjutkan" requireName />
        <p className="px-4 mt-4 text-xs text-charcoal/60">Belum pernah gabung? Scan QR di gerobak Cimol Bojot AA terdekat ya, Kak.</p>
        {!isDemo() && <p className="px-4"><Link className="tap-link text-xs" to="/privasi">Kebijakan Privasi</Link></p>}
      </main>
    )
  }
  if (phase === 'loading') return <main className="cust p-6 text-center text-sm">Memuat…</main>

  const { member, vouchers, history, stampsPerReward, rewardTitle } = data
  const active = vouchers.filter((v) => v.status === 'active')
  const scheduled = vouchers.filter((v) => v.status === 'scheduled')
  const past = vouchers.filter((v) => ['used', 'expired'].includes(v.status))
  return (
    <main className="cust">
      <Header title={member.name ? `Hai, ${member.name}!` : 'Stamp Bojot'} subtitle={member.maskedPhone} />
      <section className="px-4 pt-3 text-center">
        <MemberCard member={member} active={member.stampsActive} total={stampsPerReward} rewardTitle={rewardTitle} editable
          onNameSaved={(m) => setData((d) => ({ ...d, member: { ...d.member, ...m } }))} />
        <div className="text-xs text-charcoal/60 mt-3">Ketuk kartu untuk lihat & ubah data diri · {member.visits} kunjungan</div>
      </section>

      {data.pendingReview && (
        <section className="px-4 mt-6">
          <div className="card border-brand space-y-5">
            {data.pendingReview.needTaste && (
              <FeedbackBlock kind="taste" stampId={data.pendingReview.stampId} meta={meta} onDone={() => setTimeout(load, 1500)}
                title={`Cimol dari ${data.pendingReview.outletName} ${data.pendingReview.whenText}, rasanya gimana?`} />
            )}
            {data.pendingReview.needService && (
              <FeedbackBlock kind="service" stampId={data.pendingReview.stampId} meta={meta} onDone={() => setTimeout(load, 1500)}
                title={`Pelayanan crew di ${data.pendingReview.outletName} ${data.pendingReview.whenText} gimana?`} />
            )}
          </div>
        </section>
      )}
      {active.length > 0 && (
        <section className="px-4 mt-6 space-y-3">
          <div className="font-extrabold">Voucher aktif</div>
          {active.map((v) => <VoucherCard key={v.id} v={v} canRedeem={!!qr} onRedeem={setRedeem} hint="Scan QR gerobak dulu ya, Kak." />)}
        </section>
      )}
      {scheduled.length > 0 && (
        <section className="px-4 mt-4 space-y-3">
          <div className="font-extrabold">Segera berlaku</div>
          {scheduled.map((v) => <VoucherCard key={v.id} v={v} canRedeem={false} />)}
        </section>
      )}
      {active.length === 0 && scheduled.length === 0 && (
        <section className="px-4 mt-6"><div className="card text-sm text-charcoal/70">Belum ada voucher. Kumpulin stamp dulu ya, Kak!</div></section>
      )}

      <section className="px-4 mt-6">
        <button className="btn-ghost w-full" onClick={() => setShowHistory(!showHistory)}>{showHistory ? 'Tutup riwayat' : 'Riwayat kunjungan & voucher'}</button>
        {showHistory && (
          <div className="mt-3 space-y-2 text-sm">
            {history.map((h, i) => <div key={i} className="flex justify-between border-b border-line py-2"><span>{h.outletName}</span><span className="text-charcoal/60">{fmtTanggal(h.at)}</span></div>)}
            {past.map((v) => <div key={v.id} className="flex justify-between border-b border-line py-2 text-charcoal/60"><span>{v.title}</span><span>{v.status === 'used' ? 'Ditukar' : 'Hangus'}</span></div>)}
            {history.length === 0 && past.length === 0 && <div className="text-charcoal/60">Belum ada riwayat.</div>}
          </div>
        )}
      </section>

      <section className="px-4 mt-6 space-y-3 text-sm">
        <label className="flex items-center justify-between card">
          <span>Terima info promo via WA</span>
          <input type="checkbox" checked={member.optIn} onChange={toggleOptIn} className="w-5 h-5" />
        </label>
        <button className="tap-link" onClick={() => { setDevice(null); setPhase('phone') }}>Ganti nomor / pakai HP lain</button>
        <div className="border-t border-line pt-3 flex items-center justify-between text-xs">
          {isDemo() ? <span className="text-charcoal/60">Kebijakan Privasi</span> : <Link className="tap-link" to="/privasi">Kebijakan Privasi</Link>}
          <button className="tap-link !text-charcoal/60" onClick={() => setDel('ask')}>Hapus akun saya</button>
        </div>
        {err && <div className="text-sm text-brand font-bold">{err}</div>}
      </section>

      {del && (
        <div className="cust-overlay bg-black/50 items-end" onClick={() => del === 'ask' && setDel(null)}>
          <div className="cust-sheet bg-white rounded-t-2xl p-5" style={{ paddingBottom: 'calc(20px + env(safe-area-inset-bottom))' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Hapus akun">
            <div className="font-extrabold text-lg">Hapus akun Stamp Bojot?</div>
            <p className="mt-2 text-sm text-charcoal/80">Nomor WhatsApp dan nama Kakak dihapus dari sistem kami. <b>{member.stampsActive} stamp</b>{active.length + scheduled.length > 0 ? <> dan <b>{active.length + scheduled.length} voucher</b></> : null} ikut hangus dan tidak bisa dikembalikan.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button className="btn-ghost" disabled={del === 'busy'} onClick={() => setDel(null)}>Batal</button>
              <button className="btn bg-brand text-white" disabled={del === 'busy'} onClick={deleteAccount}>{del === 'busy' ? 'Menghapus…' : 'Ya, hapus akun'}</button>
            </div>
          </div>
        </div>
      )}

      {redeem && qr && (
        <RedeemFlow voucher={redeem} qrToken={qr} countdownSec={180} onClose={() => { setRedeem(null); load() }} />
      )}
    </main>
  )
}
