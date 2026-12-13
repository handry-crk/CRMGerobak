import { useEffect, useState } from 'react'
import { fmtRp, fmtTanggal } from '../api.js'
import { adminApi } from './adminApi.js'
import { Field, Table, RpInput } from './ui.jsx'

const ACTION_TEXT = {
  'outlet.create': (a) => `membuat outlet ${a.targetName}`, 'outlet.update': (a) => `mengubah outlet ${a.targetName}`,
  'outlet.rotate_qr': (a) => `mengganti QR outlet ${a.targetName} (stiker lama tidak berlaku)`, 'outlet.import': (a) => `mengimpor outlet: ${a.detail.created} baru, ${a.detail.updated} diperbarui`,
  'member.adjust_stamps': (a) => `${a.detail.delta > 0 ? 'menambah' : 'mengurangi'} ${Math.abs(a.detail.delta)} stamp ${a.targetName}${a.detail.reward ? ' (reward terbit)' : ''} — ${a.detail.reason}`,
  'member.manual_voucher': (a) => `menerbitkan voucher manual "${a.detail.title}" untuk ${a.targetName} — ${a.detail.reason}`,
  'member.block': (a) => `memblokir ${a.targetName} — ${a.detail.reason}`, 'member.unblock': (a) => `membuka blokir ${a.targetName} — ${a.detail.reason}`,
  'member.delete': (a) => `menghapus (anonimkan) member ${a.targetName} — ${a.detail.reason}`,
  'campaign.create': (a) => `membuat campaign ${a.detail.code}: ${a.detail.issued} voucher terbit (segmen ${a.detail.segment || '-'})`,
  'campaign.revoke': (a) => `menarik campaign ${a.detail.code}: ${a.detail.revoked} voucher dihanguskan — ${a.detail.reason}`,
  'campaign.delete': (a) => `menghapus campaign ${a.detail.code} (${a.detail.deleted} voucher) — ${a.detail.reason}`,
  'voucher.void': (a) => `menghanguskan voucher "${a.detail.title}" — ${a.detail.reason}`,
  'staff.add': (a) => `menambah nomor crew ${a.detail.phone}${a.detail.name ? ` (${a.detail.name})` : ''}`, 'staff.remove': (a) => `menghapus nomor crew ${a.detail.phone}`,
  'user.create': (a) => `membuat akun ${a.detail.name} (${a.detail.role})`, 'user.update': (a) => `mengubah akun ${a.targetName} (${a.detail.role})${a.detail.pinReset ? ', PIN direset' : ''}`,
  'user.reset_pin': (a) => `mereset PIN ${a.detail.name}`, 'user.change_own_pin': () => 'mengganti PIN sendiri', 'user.toggle_active': (a) => `mengaktifkan/menonaktifkan akun ${a.targetName}`,
  'settings.set_official': (a) => 'menetapkan program resmi baru' + (a.detail?.program ? `: ${a.detail.program}` : ''),
  'settings.restore_program': (a) => 'mengembalikan pengaturan ke program resmi' + (a.detail?.changes?.length ? ': ' + a.detail.changes.map((c) => `${c.label} ${fmtVal(c.from)} → ${fmtVal(c.to)}`).join(', ') : ''),
  'data.wipe_test': (a) => `menghapus data uji: ${a.detail.members} member, ${a.detail.stamps} stamp, ${a.detail.vouchers} voucher`,
  'seed': () => 'mengisi outlet contoh', 'member.self_delete': () => 'menghapus akunnya sendiri dari halaman customer',
  'export.members': (a) => `mengekspor ${a.detail?.baris ?? ''} member (CSV, ${a.detail?.nomorLengkap ? 'NOMOR LENGKAP' : 'nomor disamarkan'})`, 'export.stamps': () => 'mengekspor stamp (CSV)', 'export.feedback': () => 'mengekspor rating (CSV)', 'export.vouchers': () => 'mengekspor voucher (CSV)',
}
const fmtVal = (v) => (typeof v === 'boolean' ? (v ? 'aktif' : 'nonaktif') : typeof v === 'number' && v >= 1000 ? fmtRp(v) : v === null || v === undefined || v === '' ? '(kosong)' : String(v))
function describeAudit(a) {
  if (a.action === 'settings.update') {
    const ch = a.detail?.changes
    if (!ch) return 'mengubah pengaturan'
    if (ch.length === 0) return 'menyimpan pengaturan tanpa perubahan'
    return 'mengubah ' + ch.map((c) => `${c.label} ${fmtVal(c.from)} → ${fmtVal(c.to)}`).join(', ')
  }
  const f = ACTION_TEXT[a.action]
  try { return f ? f(a) : `${a.action}${a.targetName ? ` ${a.targetName}` : ''}` } catch { return a.action }
}

const NUM = ['stampsPerReward', 'rewardValueRp', 'maxStampsPerOutletPerDay', 'maxStampsPerDay', 'minMinutesBetweenStamps', 'geofenceM', 'noLocationStampsPer7d', 'retentionInactiveMonths', 'rewardVoucherValidDays', 'redeemCountdownSec', 'rewardRedeemAfterDays', 'maxRedemptionsPerOutletPerDay']

export default function Settings({ ctx }) {
  const [s, setS] = useState(null)
  const [base, setBase] = useState('')   // salinan pengaturan terakhir dari server
  // Pilihan menu diedit sebagai teks berkoma; server menerima teks maupun daftar
  const fromServer = (raw) => { const v = { ...raw, joinGift: { ...(raw.joinGift || {}), options: (raw.joinGift?.options || []).join(', ') }, rewardTiers: (raw.rewardTiers || []).map((t) => ({ ...t, options: (t.options || []).join(', ') })) }; setS(v); setBase(JSON.stringify(v)) }
  const [users, setUsers] = useState([])
  const [u, setU] = useState(null)
  const [audit, setAudit] = useState([])
  const [jobOut, setJobOut] = useState('')
  const [tempPin, setTempPin] = useState(null)
  const [wipe, setWipe] = useState('')
  const [myPin, setMyPin] = useState({ oldPin: '', newPin: '' })

  const load = () => {
    if (!ctx.privileged) { setS({ rewardTiers: [], joinGift: {} }); return }
    adminApi('/api/admin/settings').then(fromServer).catch((e) => ctx.notify(e.message))
    adminApi('/api/admin/users').then(setUsers).catch(() => {})
    adminApi('/api/admin/audit').then(setAudit).catch(() => {})
  }
  useEffect(() => { load() }, [])

  async function save(e) {
    e.preventDefault()
    const body = { ...s }
    NUM.forEach((k) => (body[k] = Number(body[k])))
    if (body.joinGift) body.joinGift = { ...body.joinGift, valueRp: Number(body.joinGift.valueRp || 0), minSpendRp: Number(body.joinGift.minSpendRp || 0), perOutletPerDay: Number(body.joinGift.perOutletPerDay || 0) }
    body.rewardTiers = s.rewardTiers.map((t) => ({ stamps: Number(t.stamps), title: t.title, options: t.options, valueRp: Number(t.valueRp || 0) }))
    body.welcomeVoucher = { ...s.welcomeVoucher, valueRp: Number(s.welcomeVoucher.valueRp), minSpendRp: Number(s.welcomeVoucher.minSpendRp), startAfterDays: Number(s.welcomeVoucher.startAfterDays), validDays: Number(s.welcomeVoucher.validDays) }
    try { fromServer(await adminApi('/api/admin/settings', { method: 'PUT', body })); ctx.notify('Pengaturan tersimpan'); load() } catch (e) { ctx.notify(e.message) }
  }

  async function saveUser(e) {
    e.preventDefault()
    try {
      if (u.id) await adminApi(`/api/admin/users/${u.id}`, { method: 'PUT', body: { ...u, pin: undefined } })
      else await adminApi('/api/admin/users', { method: 'POST', body: u })
      ctx.notify('User tersimpan'); setU(null); load()
    } catch (e) { ctx.notify(e.message) }
  }

  async function resetPin(x) {
    if (!confirm(`Reset PIN ${x.name}? PIN lama tidak berlaku lagi dan sesi loginnya ditutup.`)) return
    try { const r = await adminApi(`/api/admin/users/${x.id}/reset-pin`, { method: 'POST' }); setTempPin(r); load() } catch (e) { ctx.notify(e.message) }
  }

  async function changeMyPin(e) {
    e.preventDefault()
    try { await adminApi('/api/admin/me/pin', { method: 'POST', body: myPin }); ctx.notify('PIN kamu diganti'); setMyPin({ oldPin: '', newPin: '' }) } catch (e) { ctx.notify(e.message) }
  }

  async function runJob(j) {
    try { const r = await adminApi(`/api/admin/jobs/${j}/run`, { method: 'POST' }); setJobOut(JSON.stringify(r)); ctx.notify(`Job ${j} dijalankan`) } catch (e) { ctx.notify(e.message) }
  }

  async function wipeTest() {
    try { const r = await adminApi('/api/admin/wipe-test-data', { method: 'POST', body: { confirm: wipe } }); setWipe(''); ctx.notify(`Data uji dihapus: ${r.removed.members} member, ${r.removed.stamps} stamp, ${r.removed.vouchers} voucher`); load() } catch (e) { ctx.notify(e.message) }
  }


  async function seed() {
    try { await adminApi('/api/admin/seed', { method: 'POST' }); ctx.notify('Outlet contoh dibuat') } catch (e) { ctx.notify(e.message) }
  }

  if (!s) return <div className="text-sm">Memuat…</div>
  if (!ctx.privileged) {
    return (
      <form onSubmit={changeMyPin} className="card space-y-3 max-w-xl">
        <div className="font-extrabold">Ganti PIN saya ({ctx.user.name})</div>
        {ctx.user.mustChangePin && <div className="text-sm text-brand font-bold">PIN kamu masih PIN sementara dari Manager — ganti sekarang ya.</div>}
        <Field label="PIN lama"><input className="input" type="password" inputMode="numeric" maxLength={8} required value={myPin.oldPin} onChange={(e) => setMyPin({ ...myPin, oldPin: e.target.value })} /></Field>
        <Field label="PIN baru (6–8 angka)"><input className="input" type="password" inputMode="numeric" maxLength={8} required value={myPin.newPin} onChange={(e) => setMyPin({ ...myPin, newPin: e.target.value })} /></Field>
        <button className="btn-primary">Simpan PIN baru</button>
      </form>
    )
  }
  const ro = !ctx.lead
  const dirty = !!base && JSON.stringify(s) !== base
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const setJ = (k, v) => setS({ ...s, joinGift: { ...s.joinGift, [k]: v,
    // Ganti bentuk: nama bawaan bentuk lama tidak ikut terbawa (mis. "Potongan gabung" sebagai nama produk)
    ...(k === 'kind' && ['', 'Potongan gabung', 'Produk gratis'].includes(s.joinGift.title || '') ? { title: v === 'discount' ? 'Potongan gabung' : '' } : {}) } })
  const setTier = (i, k) => (e) => setS({ ...s, rewardTiers: s.rewardTiers.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)) })
  const setW = (k) => (e) => setS({ ...s, welcomeVoucher: { ...s.welcomeVoucher, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } })

  return (
    <div className="space-y-6">
      {s._program && (
        <div className="rounded-xl px-4 py-3 text-sm bg-white border border-line">
          <span className="font-bold">Program aktif: </span>{s._program.text}
        </div>
      )}
      <form onSubmit={save} id="settings-form" className="card space-y-3">
        <div className="font-extrabold">Tangga hadiah</div>
        <p className="text-xs text-charcoal/70">Atur hadiah di tiap jumlah stamp dalam satu kartu. Tingkat terakhir menentukan panjang kartu; setelah itu kartu mulai lagi dari 0. Isi “Pilihan menu” (pisahkan dengan koma) bila customer boleh memilih, atau kosongkan.</p>
        <div className="space-y-2">
          {s.rewardTiers.map((t, i) => (
            <div key={i} className="grid grid-cols-2 md:grid-cols-[90px_minmax(0,1.2fr)_minmax(0,1.6fr)_130px_auto] gap-2 items-end border border-line rounded-xl p-2 md:border-0 md:p-0">
              <Field label={i === 0 ? 'Stamp ke-' : <span className="md:hidden">Stamp ke-</span>}><input className="input" inputMode="numeric" disabled={ro} aria-label={`Jumlah stamp tingkat ${i + 1}`} value={t.stamps} onChange={setTier(i, 'stamps')} /></Field>
              <Field label={i === 0 ? 'Hadiah' : <span className="md:hidden">Hadiah</span>}><input className="input" disabled={ro} aria-label={`Hadiah tingkat ${i + 1}`} maxLength={60} value={t.title} onChange={setTier(i, 'title')} placeholder="Cimol Bojot kecil gratis" /></Field>
              <div className="col-span-2 md:col-span-1"><Field label={i === 0 ? 'Pilihan menu (opsional)' : <span className="md:hidden">Pilihan menu (opsional)</span>}><input className="input" disabled={ro} aria-label={`Pilihan menu tingkat ${i + 1}`} value={t.options} onChange={setTier(i, 'options')} placeholder="Keju, Balado, Pedas" /></Field></div>
              <Field label={i === 0 ? 'Nilai (Rp)' : <span className="md:hidden">Nilai (Rp)</span>}><RpInput disabled={ro} aria-label={`Nilai hadiah tingkat ${i + 1}`} value={t.valueRp} onChange={(v) => setS({ ...s, rewardTiers: s.rewardTiers.map((x, k) => (k === i ? { ...x, valueRp: v } : x)) })} /></Field>
              {!ro && <button type="button" className="btn-ghost min-h-[44px] !text-brand" disabled={s.rewardTiers.length === 1} aria-label={`Hapus tingkat ${i + 1}`} onClick={() => setS({ ...s, rewardTiers: s.rewardTiers.filter((_, k) => k !== i) })}>Hapus</button>}
            </div>
          ))}
        </div>
        {!ro && s.rewardTiers.length < 6 && <button type="button" className="btn-ghost" onClick={() => setS({ ...s, rewardTiers: [...s.rewardTiers, { stamps: Number(s.rewardTiers[s.rewardTiers.length - 1].stamps || 0) + 2, title: '', options: '', valueRp: 0 }] })}>+ Tambah tingkat</button>}
        <div className="font-extrabold pt-2">Program stamp</div>
        <div className="grid md:grid-cols-4 gap-3">
          <Field label="Voucher reward berlaku (hari)"><input className="input" disabled={ro} value={s.rewardVoucherValidDays} onChange={set('rewardVoucherValidDays')} /></Field>
        </div>
        <div className="font-extrabold pt-2">Anti-abuse</div>
        <div className="grid md:grid-cols-4 gap-3">
          <Field label="Maks. stamp / outlet / hari"><input className="input" disabled={ro} value={s.maxStampsPerOutletPerDay} onChange={set('maxStampsPerOutletPerDay')} /></Field>
          <Field label="Maks. stamp / hari"><input className="input" disabled={ro} value={s.maxStampsPerDay} onChange={set('maxStampsPerDay')} /></Field>
          <Field label="Jeda minimal (menit)"><input className="input" disabled={ro} value={s.minMinutesBetweenStamps} onChange={set('minMinutesBetweenStamps')} /></Field>
          <Field label="Scan dari luar radius"><select className="input" disabled={ro} value={s.geofenceMode || 'tolak'} onChange={set('geofenceMode')}><option value="tolak">Tolak stamp (disarankan)</option><option value="tandai">Tetap beri stamp, hanya ditandai</option></select></Field>
          <Field label="Radius lokasi (meter)"><input className="input" disabled={ro} value={s.geofenceM} onChange={set('geofenceM')} /></Field>
          <Field label="Stamp tanpa lokasi / 7 hari" hint="Per member. 0 = lokasi wajib."><input className="input" disabled={ro} value={s.noLocationStampsPer7d ?? 1} onChange={set('noLocationStampsPer7d')} /></Field>
          <Field label="Reward ditukar setelah (hari)" hint="0 = hari yang sama."><input className="input" disabled={ro} value={s.rewardRedeemAfterDays} onChange={set('rewardRedeemAfterDays')} /></Field>
          <Field label="Kuota penukaran / gerobak / hari" hint="0 = tanpa batas."><input className="input" disabled={ro} value={s.maxRedemptionsPerOutletPerDay} onChange={set('maxRedemptionsPerOutletPerDay')} /></Field>
        </div>
        <div className="font-extrabold pt-2">Hadiah gabung (langsung saat scan pertama)</div>
        <p className="text-xs text-charcoal/70">Terbit saat stamp pertama masuk di gerobak, dan hanya bisa ditukar hari itu di gerobak tempat gabung. Satu per HP; nomor crew tidak dapat.</p>
        <div className="grid md:grid-cols-4 gap-3">
          <label className="flex items-center gap-2 text-sm md:pt-6"><input type="checkbox" disabled={ro} checked={!!s.joinGift.enabled} onChange={(e) => setJ('enabled', e.target.checked)} /> Aktif</label>
          <Field label="Bentuk hadiah"><select className="input" disabled={ro} value={s.joinGift.kind} onChange={(e) => setJ('kind', e.target.value)}><option value="discount">Potongan harga</option><option value="product">Gratis produk</option></select></Field>
          <Field label={s.joinGift.kind === 'product' ? 'Nama produk' : 'Nama voucher'} hint={s.joinGift.kind === 'product' ? 'Tampil ke customer, mis. Es teh gratis.' : 'Tampil ke customer.'}><input className="input" disabled={ro} maxLength={60} value={s.joinGift.title || ''} onChange={(e) => setJ('title', e.target.value)} placeholder={s.joinGift.kind === 'product' ? 'Es teh gratis' : 'Potongan gabung'} /></Field>
          <Field label="Kuota tukar / gerobak / hari" hint="0 = tanpa batas."><input className="input" inputMode="numeric" disabled={ro} value={s.joinGift.perOutletPerDay} onChange={(e) => setJ('perOutletPerDay', e.target.value)} /></Field>
          {s.joinGift.kind === 'product' ? (
            <>
              <div className="md:col-span-2"><Field label="Pilihan menu (opsional)" hint="Pisahkan dengan koma, atau kosongkan."><input className="input" disabled={ro} value={s.joinGift.options} onChange={(e) => setJ('options', e.target.value)} placeholder="Manis, Tawar" /></Field></div>
              <Field label="Nilai produk (Rp)" hint="Untuk perhitungan biaya."><RpInput disabled={ro} value={s.joinGift.valueRp} onChange={(v) => setJ('valueRp', v)} /></Field>
            </>
          ) : (
            <>
              <Field label="Nilai potongan (Rp)"><RpInput disabled={ro} value={s.joinGift.valueRp} onChange={(v) => setJ('valueRp', v)} /></Field>
              <Field label="Min. belanja (Rp)" hint="0 = tanpa minimal."><RpInput disabled={ro} value={s.joinGift.minSpendRp} onChange={(v) => setJ('minSpendRp', v)} /></Field>
            </>
          )}
        </div>
        <div className="font-extrabold pt-2">Voucher Balik Lagi (kunjungan kedua)</div>
        <div className="grid md:grid-cols-5 gap-3">
          <label className="flex items-center gap-2 text-sm pt-6"><input type="checkbox" disabled={ro} checked={s.welcomeVoucher.enabled} onChange={setW('enabled')} /> Aktif</label>
          <Field label="Judul"><input className="input" disabled={ro} value={s.welcomeVoucher.title} onChange={setW('title')} /></Field>
          <Field label="Nilai (Rp)"><RpInput disabled={ro} value={s.welcomeVoucher.valueRp} onChange={(v) => setS({ ...s, welcomeVoucher: { ...s.welcomeVoucher, valueRp: v } })} /></Field>
          <Field label="Min. belanja (Rp)"><RpInput disabled={ro} value={s.welcomeVoucher.minSpendRp} onChange={(v) => setS({ ...s, welcomeVoucher: { ...s.welcomeVoucher, minSpendRp: v } })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Mulai (hari)" hint="Setelah daftar."><input className="input" disabled={ro} value={s.welcomeVoucher.startAfterDays} onChange={setW('startAfterDays')} /></Field>
            <Field label="Berlaku (hari)"><input className="input" disabled={ro} value={s.welcomeVoucher.validDays} onChange={setW('validDays')} /></Field>
          </div>
        </div>
        <div className="font-extrabold pt-2">Halaman customer</div>
        <div className="grid md:grid-cols-4 gap-3">
          <Field label="Hitung mundur tukar (detik)"><input className="input" disabled={ro} value={s.redeemCountdownSec} onChange={set('redeemCountdownSec')} /></Field>
          <label className="flex items-center gap-2 text-sm pt-6"><input type="checkbox" disabled={ro} checked={s.feedbackPrompt} onChange={set('feedbackPrompt')} /> Tanya rating</label>
          <label className="flex items-center gap-2 text-sm pt-6"><input type="checkbox" disabled={ro} checked={s.feedbackRequired} onChange={set('feedbackRequired')} /> Rating wajib sebelum voucher bisa ditukar</label>
          <Field label="Kode promo aktif"><input className="input" disabled={ro} value={s.activePromoCode || ''} onChange={set('activePromoCode')} placeholder="MOZZA-DUO" /></Field>
          <Field label="Pertanyaan promo"><input className="input" disabled={ro} value={s.activePromoQuestion || ''} onChange={set('activePromoQuestion')} placeholder="Beli Mozza Duo hari ini?" /></Field>
        </div>
        <div className="font-extrabold pt-2">Data pribadi (UU PDP)</div>
        <div className="grid md:grid-cols-3 gap-3">
          <Field label="Pengendali data" hint="Tampil di Kebijakan Privasi."><input className="input" disabled={ro} value={s.privacyController || ''} onChange={set('privacyController')} /></Field>
          <Field label="Kontak permintaan data" hint="WA atau email resmi."><input className="input" disabled={ro} value={s.privacyContact || ''} onChange={set('privacyContact')} placeholder="Wajib diisi sebelum pilot" /></Field>
          <Field label="Hapus akun tidak aktif (bulan)" hint="Otomatis. 0 = tidak dihapus."><input className="input" disabled={ro} value={s.retentionInactiveMonths ?? 24} onChange={set('retentionInactiveMonths')} /></Field>
        </div>
        {!s.privacyContact && <div className="text-sm text-brand font-bold">Kontak permintaan data masih kosong. Isi dulu supaya customer tahu ke mana bertanya soal datanya.</div>}
        <p className="text-xs text-charcoal/70">Kebijakan Privasi untuk customer: <a className="underline" href="/privasi" target="_blank" rel="noopener">buka halamannya</a>. Customer bisa menghapus akunnya sendiri dari halaman “Stamp &amp; voucher saya”.</p>
        <Field label="Email digest/rekap"><input className="input" disabled={ro} value={s.adminEmail || ''} onChange={set('adminEmail')} /></Field>
        {!ro && <button className="btn-primary">Simpan pengaturan</button>}
      </form>
      {/* Bilah simpan menempel di bawah layar selama ada perubahan yang belum disimpan */}
      {!ro && dirty && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-line shadow-[0_-6px_20px_rgba(31,26,26,.12)]" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} role="status">
          <div className="max-w-6xl mx-auto px-4 py-2 flex items-center justify-between gap-3">
            <span className="text-sm font-bold min-w-0"><span className="sm:hidden">Belum disimpan</span><span className="hidden sm:inline">Ada perubahan yang belum disimpan</span></span>
            <span className="flex gap-2 shrink-0">
              <button type="button" className="btn-ghost min-h-[44px] whitespace-nowrap" onClick={() => setS(JSON.parse(base))}>Batalkan</button>
              <button type="submit" form="settings-form" className="btn-primary min-h-[44px] whitespace-nowrap">Simpan<span className="hidden sm:inline">&nbsp;perubahan</span></button>
            </span>
          </div>
        </div>
      )}

      <form onSubmit={changeMyPin} className="card space-y-3">
        <div className="font-extrabold">Ganti PIN saya ({ctx.user.name})</div>
        {ctx.user.mustChangePin && <div className="text-sm text-brand font-bold">PIN kamu masih PIN sementara dari Manager — ganti sekarang ya.</div>}
        <div className="grid md:grid-cols-3 gap-3 items-end">
          <Field label="PIN lama"><input className="input" type="password" inputMode="numeric" maxLength={8} required value={myPin.oldPin} onChange={(e) => setMyPin({ ...myPin, oldPin: e.target.value })} /></Field>
          <Field label="PIN baru (6–8 angka)"><input className="input" type="password" inputMode="numeric" maxLength={8} required value={myPin.newPin} onChange={(e) => setMyPin({ ...myPin, newPin: e.target.value })} /></Field>
          <button className="btn-primary">Simpan PIN baru</button>
        </div>
      </form>

      <div className="card space-y-3">
        <div className="font-extrabold">Admin</div>
        <Table cols={[{ key: 'name', label: 'Nama' }, { key: 'title', label: 'Jabatan' }, { key: 'role', label: 'Role akses', render: (x) => (x.role === 'Viewer' ? 'Viewer (dihapus, pilih role baru)' : x.role) }, { key: 'areas', label: 'Area', render: (x) => x.areas?.join(', ') || '–' }, { key: 'email', label: 'Email (login)', render: (x) => x.email || <span className="font-bold text-brand">Belum diisi</span> }, { key: 'active', label: 'Status', render: (x) => (x.active ? 'Aktif' : 'Nonaktif') },
          { key: 'act', label: '', render: (x) => ctx.manager && <span className="flex gap-2 flex-wrap"><button className="underline text-deep" onClick={() => setU({ ...x, pin: '', role: ctx.meta.roles.includes(x.role) ? x.role : 'Area' })}>Edit</button>
            <button className="underline text-deep" onClick={() => resetPin(x)}>Reset PIN</button>
            {x.id !== ctx.user.id && <button className="underline text-brand" onClick={async () => { await adminApi(`/api/admin/users/${x.id}/toggle-active`, { method: 'POST' }); load() }}>{x.active ? 'Nonaktifkan' : 'Aktifkan'}</button>}</span> }]} rows={users} />
        {ctx.manager && <button className="btn-ghost" onClick={() => setU({ name: '', role: 'Area', areas: [], pin: '', email: '' })}>+ Admin</button>}
        {!ctx.manager && <p className="text-xs text-charcoal/70">Hanya Manager yang bisa menambah/mengubah akun admin.</p>}
      </div>

      {ctx.manager && (
        <div className="card space-y-3">
          <div className="font-extrabold">Job & data</div>
          <div className="flex flex-wrap gap-2">
            {['activate', 'expire', 'digest', 'weekly', 'backup', 'retention'].map((j) => <button key={j} className="btn-ghost" onClick={() => runJob(j)}>Jalankan {j}</button>)}
            <button className="btn-ghost" onClick={seed} title="Hanya bisa saat belum ada outlet sama sekali">Isi outlet contoh (DB kosong)</button>
          </div>
          {jobOut && <pre className="text-xs bg-tint/40 p-2 rounded-lg overflow-auto">{jobOut}</pre>}
          <div className="border-t border-line pt-3">
            <div className="font-bold text-sm text-brand">Hapus data uji (sebelum pilot)</div>
            <p className="text-xs text-charcoal/70 mt-1">Menghapus semua member, stamp, voucher, rating, campaign, alert, dan laporan transaksi. Outlet, akun admin, nomor crew, dan pengaturan tetap. Tidak bisa dibatalkan.</p>
            <div className="mt-2 flex gap-2 items-end">
              <Field label="Ketik HAPUS untuk konfirmasi"><input className="input" value={wipe} onChange={(e) => setWipe(e.target.value)} /></Field>
              <button className="btn bg-brand text-white" disabled={wipe.trim().toUpperCase() !== 'HAPUS'} onClick={wipeTest}>Hapus data uji</button>
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="font-extrabold mb-2">Audit log (200 terakhir)</div>
        <Table cols={[{ key: 'at', label: 'Waktu (WIB)', render: (a) => fmtTanggal(a.at, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }, { key: 'who', label: 'Siapa' }, { key: 'text', label: 'Apa yang terjadi', render: describeAudit }]} rows={audit} empty="Belum ada aktivitas." />
      </div>

      {tempPin && (
        <div data-modal className="fixed inset-0 bg-black/40 z-40 grid place-items-center p-4" onClick={() => setTempPin(null)}>
          <div className="card w-full max-w-sm text-center space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="font-extrabold">PIN sementara untuk {tempPin.name}</div>
            <div className="text-4xl font-extrabold tracking-[0.3em] text-brand">{tempPin.pin}</div>
            <p className="text-sm text-charcoal/70">Kirim ke orangnya lewat jalur pribadi. PIN ini hanya ditampilkan sekali; dia akan diminta menggantinya di menu Pengaturan → Ganti PIN saya.</p>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-ghost" onClick={() => { navigator.clipboard?.writeText(tempPin.pin); ctx.notify('PIN disalin') }}>Salin</button>
              <button className="btn-primary" onClick={() => setTempPin(null)}>Selesai</button>
            </div>
          </div>
        </div>
      )}

      {u && (
        <div data-modal className="fixed inset-0 bg-black/40 z-40 grid place-items-center p-4" onClick={() => setU(null)}>
          <form className="card w-full max-w-md space-y-3" onClick={(e) => e.stopPropagation()} onSubmit={saveUser}>
            <div className="font-extrabold">{u.id ? 'Edit admin' : 'Admin baru'}</div>
            <Field label="Nama"><input className="input" required value={u.name} onChange={(e) => setU({ ...u, name: e.target.value })} /></Field>
            <Field label="Jabatan" hint="Label saja, mis. Marketing Manager. Hak akses ditentukan Role."><input className="input" maxLength={60} value={u.title || ''} onChange={(e) => setU({ ...u, title: e.target.value })} /></Field>
            <Field label="Role akses"><select className="input" value={u.role} onChange={(e) => setU({ ...u, role: e.target.value })}>{ctx.meta.roles.map((r) => <option key={r}>{r}</option>)}</select></Field>
            {u.role === 'Area' && u.areas.length === 0 && <div className="text-xs text-brand font-bold">Role Area wajib memilih minimal satu area.</div>}
            {u.role === 'Area' && <Field label="Area"><div className="flex flex-wrap gap-2">{ctx.meta.areas.map((a) => <button type="button" key={a} className={`chip ${u.areas.includes(a) ? 'chip-on' : ''}`} onClick={() => setU({ ...u, areas: u.areas.includes(a) ? u.areas.filter((x) => x !== a) : [...u.areas, a] })}>{a}</button>)}</div></Field>}
            <Field label="Email" hint="Dipakai untuk login dan menerima rekap."><input className="input" type="email" required autoCapitalize="none" value={u.email || ''} onChange={(e) => setU({ ...u, email: e.target.value })} placeholder="nama@perusahaan.com" /></Field>
            {!u.id && <Field label="PIN awal (6–8 angka)"><input className="input" inputMode="numeric" maxLength={8} required value={u.pin} onChange={(e) => setU({ ...u, pin: e.target.value })} /></Field>}
            {u.id && <p className="text-xs text-charcoal/70">Ganti PIN lewat tombol <b>Reset PIN</b> di daftar admin.</p>}
            <div className="grid grid-cols-2 gap-2"><button type="button" className="btn-ghost" onClick={() => setU(null)}>Batal</button><button className="btn-primary" disabled={u.role === 'Area' && u.areas.length === 0}>Simpan</button></div>
          </form>
        </div>
      )}
    </div>
  )
}
