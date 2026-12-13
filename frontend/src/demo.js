// Data dummy untuk mode Pratinjau Customer. Tidak ada request ke server, tidak ada yang disimpan.
import { ApiError, demoState } from './api.js'

export const SCENARIOS = [
  ['baru', 'Member baru', 'Form daftar → stamp pertama + voucher Balik Lagi'],
  ['kedua', 'Kunjungan ke-2', 'Wajib nilai kunjungan lalu + tanya "tahu dari mana"'],
  ['voucher', 'Pakai potongan', 'Voucher Balik Lagi aktif, ditunjukkan sebelum bayar'],
  ['reward', 'Stamp penuh', 'Stamp terakhir → hadiah + layar penukaran'],
  ['sudah', 'Scan ulang', 'Stamp hari ini sudah masuk'],
  ['jauh', 'Scan dari jauh', 'QR difoto lalu di-scan dari luar gerobak → stamp ditolak'],
  ['crew', 'Nomor crew', 'Stamp tercatat tanpa voucher'],
]

const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })
const rp = (n) => new Intl.NumberFormat('id-ID').format(n)
const scenario = () => (location.pathname.match(/\/demo\/s\/([^/?]+)/) || [])[1] || 'saya'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

let mem = { name: 'Dina', optIn: true, used: {} } // state sesi pratinjau
export function resetDemo(k) { mem = { name: 'Dina', optIn: true, used: {} }; demoState.device = k === 'baru' ? null : 'demo-device' }

const cfg = () => demoState.config?.settings || { stampsPerReward: 5, rewardTitle: 'Cimol Bojot kecil gratis', rewardValueRp: 6000, rewardRedeemAfterDays: 1, rewardVoucherValidDays: 30, redeemCountdownSec: 180, feedbackPrompt: true, feedbackRequired: true, welcomeVoucher: { enabled: true, title: 'Potongan 3.000', valueRp: 3000, minSpendRp: 15000, startAfterDays: 3, validDays: 7 } }

const outlet = () => {
  const s = cfg()
  return { id: 'demo', code: 'DEMO-01', name: 'Gerobak AA – Contoh', area: 'Bandung', city: 'Bandung', stampsPerReward: s.stampsPerReward, rewardTitle: s.rewardTitle,
    promoCode: s.activePromoCode || null, promoQuestion: s.activePromoQuestion || null, feedbackPrompt: s.feedbackPrompt, redeemCountdownSec: s.redeemCountdownSec, welcomeVoucher: s.welcomeVoucher, joinGift: s.joinGift?.enabled ? { ...s.joinGift } : null, rewardTiers: s.rewardTiers || null, locationCheck: (s.geofenceMode || 'tolak') === 'tolak' }
}

function member(active, total, visits, extra = {}) {
  return { id: 'mbr_demo', maskedPhone: '0812****890', name: mem.name, stampsActive: active, stampsTotal: total, visits, joinedAt: new Date(Date.now() - 20 * 86400000).toISOString(),
    city: 'Bandung', rewardsEarned: 0, memberNo: 'SB-DEMO01', optIn: mem.optIn, isStaff: false, profileDone: false, ...extra }
}

function voucher(id, type, status) {
  const s = cfg(); const w = s.welcomeVoucher
  const g = s.joinGift || {}
  if (type === 'gabung') {
    const prod = g.kind === 'product'
    const base = { title: g.title || (prod ? 'Produk gratis' : 'Potongan gabung'), valueRp: g.valueRp, minSpendRp: prod ? 0 : g.minSpendRp, options: prod ? (g.options || []) : [], validFrom: day(0), validTo: day(0), onlyOutletName: outlet().name,
      isDiscount: !prod && g.minSpendRp > 0, crewInstruction: !prod && g.minSpendRp ? `Kurangi total belanja Rp${rp(g.valueRp)} (min. belanja Rp${rp(g.minSpendRp)})` : `Berikan ${g.title}`, description: '' }
    const used = mem.used[id]
    return { id, type, status: used ? 'used' : status, usedAt: used || null, usedOutletName: used ? outlet().name : null, redeemCode: used ? 'DEMO' : null, campaignCode: null, ...base }
  }
  const base = type === 'stamp_reward'
    ? { title: s.rewardTitle, valueRp: s.rewardValueRp, options: (s.rewardTiers || []).slice(-1)[0]?.options || [], minSpendRp: 0, validFrom: day(status === 'scheduled' ? 1 : 0), validTo: day(s.rewardVoucherValidDays), isDiscount: false, crewInstruction: `Berikan ${s.rewardTitle}`, description: '' }
    : { title: w.minSpendRp ? 'Potongan Balik Lagi' : `Balik Lagi: ${w.title}`, valueRp: w.valueRp, minSpendRp: w.minSpendRp, validFrom: day(status === 'scheduled' ? w.startAfterDays : -1), validTo: day((status === 'scheduled' ? w.startAfterDays : -1) + w.validDays),
      isDiscount: w.minSpendRp > 0, crewInstruction: w.minSpendRp ? `Kurangi total belanja Rp${rp(w.valueRp)} (min. belanja Rp${rp(w.minSpendRp)})` : `Berikan ${w.title}`, description: w.minSpendRp ? `Min. belanja Rp${rp(w.minSpendRp)}` : '' }
  const used = mem.used[id]
  return { id, type, status: used ? 'used' : status, usedAt: used || null, usedOutletName: used ? outlet().name : null, redeemCode: used ? 'DEMO' : null, campaignCode: null, ...base }
}

function stampResponse(k) {
  const s = cfg(); const per = s.stampsPerReward; const o = outlet()
  const common = { needPhone: false, granted: true, reason: null, isNewMember: false, rewardIssued: false, stampId: 'stp_demo_now', stampsPerReward: per, deviceToken: 'demo-device', outlet: o,
    welcomeVoucher: null, askProfile: false, askFeedback: s.feedbackPrompt, feedbackRequired: s.feedbackRequired, pendingReview: null, vouchers: [] }
  const prev = { stampId: 'stp_demo_prev', outletName: 'Gerobak AA – Braga', day: day(-1), whenText: 'kemarin', needTaste: true, needService: true }
  const rewardStatus = s.rewardRedeemAfterDays > 0 ? 'scheduled' : 'active'
  if (k === 'baru') {
    const wv = s.welcomeVoucher.enabled ? voucher('vch_demo_w', 'balik_lagi', s.welcomeVoucher.startAfterDays > 0 ? 'scheduled' : 'active') : null
    const jg = s.joinGift?.enabled ? voucher('vch_demo_g', 'gabung', 'active') : null
    return { ...common, isNewMember: true, headline: jg ? 'Stamp pertama masuk! Ini hadiah gabung buat Kakak.' : 'Stamp pertama dapet, Kak! Makasih udah gabung.', stampsActive: 1, stampsTotal: 1, member: member(1, 1, 1), welcomeVoucher: wv, joinGift: jg, vouchers: [jg, wv].filter(Boolean) }
  }
  if (k === 'kedua') return { ...common, headline: `Stamp ke-2 dapet, Kak! ${per - 2} lagi buat ${s.rewardTitle}.`, stampsActive: 2, stampsTotal: 2, member: member(2, 2, 2), pendingReview: prev, askProfile: true,
    vouchers: [voucher('vch_demo_w', 'balik_lagi', 'scheduled')] }
  if (k === 'voucher') { const a = Math.min(3, per - 1); return { ...common, headline: `Stamp ke-${a} dapet, Kak! ${per - a} lagi buat ${s.rewardTitle}.`, stampsActive: a, stampsTotal: a, member: member(a, a, a), vouchers: [voucher('vch_demo_w', 'balik_lagi', 'active')] } }
  if (k === 'reward') return { ...common, rewardIssued: true, headline: `${per} stamp penuh! ${s.rewardTitle} buat Kakak.` + (rewardStatus === 'scheduled' ? ' Bisa ditukar mulai besok ya.' : ''), stampsActive: 0, stampsTotal: per,
    member: member(0, per, per, { rewardsEarned: 1 }), pendingReview: { ...prev, needService: false }, vouchers: [voucher('vch_demo_r', 'stamp_reward', rewardStatus)] }
  if (k === 'sudah') return { ...common, granted: false, reason: 'already_today', askFeedback: false, feedbackRequired: false, headline: 'Stamp hari ini di gerobak ini udah masuk, Kak. Besok mampir lagi ya 😄', stampsActive: 2, stampsTotal: 2, member: member(2, 2, 2) }
  if (k === 'jauh') return { ...common, granted: false, reason: 'jauh', askFeedback: false, feedbackRequired: false, headline: 'Stamp cuma bisa diambil di gerobak ya, Kak. Scan lagi pas mampir 😄', stampsActive: 2, stampsTotal: 2, member: member(2, 2, 2) }
  if (k === 'crew') return { ...common, askFeedback: false, feedbackRequired: false, headline: 'Stamp tercatat. Nomor ini terdaftar sebagai crew, jadi tanpa voucher ya.', stampsActive: 1, stampsTotal: 1, member: member(1, 1, 1, { isStaff: true }) }
  return stampResponse('kedua')
}

export async function demoApi(path, { method, body } = {}) {
  await wait(250) // sedikit jeda supaya animasi loading terlihat seperti aslinya
  const k = scenario()
  if (path === '/api/meta') return demoState.config?.meta || { sources: [], productTagsByGroup: {}, serviceTagsByGroup: {} }
  if (path.startsWith('/api/outlet/')) return outlet()
  if (path === '/api/stamp') {
    if (k === 'baru' && !demoState.device) {
      if (!body?.phone) return { needPhone: true, outlet: outlet() }
      if (!/^08\d{8,11}$/.test(body.phone)) throw new ApiError(422, { code: 'bad_phone', message: 'Nomor WhatsApp-nya belum pas, Kak. Tulis mulai 08, contoh 081234567890.' })
      mem.name = body.name || 'Dina'
    }
    return stampResponse(k)
  }
  if (path === '/api/feedback') return { ok: true, complete: body?.service != null, tasteDone: body?.rating != null }
  if (path === '/api/profile') { if (body?.name) mem.name = body.name; return { ok: true, member: member(2, 2, 2) } }
  if (/^\/api\/voucher\/.+\/redeem$/.test(path)) {
    const id = path.split('/')[3]; mem.used[id] = new Date().toISOString()
    const used = voucher(id, id === 'vch_demo_r' ? 'stamp_reward' : id === 'vch_demo_g' ? 'gabung' : 'balik_lagi', 'active')
    return body?.choice ? { ...used, choice: body.choice, crewInstruction: `Berikan ${body.choice}` } : used
  }
  if (path === '/api/me') {
    const s = cfg(); const a = Math.min(3, s.stampsPerReward - 1)
    return { member: member(a, s.stampsPerReward + a, s.stampsPerReward + a, { rewardsEarned: 1 }), stampsPerReward: s.stampsPerReward, rewardTitle: s.rewardTitle, rewardTiers: s.rewardTiers || null,
      vouchers: [voucher('vch_demo_r', 'stamp_reward', 'active'), voucher('vch_demo_w', 'balik_lagi', 'scheduled')],
      history: [0, -2, -5, -9].map((d, i) => ({ at: new Date(Date.now() + d * 86400000).toISOString(), day: day(d), outletName: ['Gerobak AA – Contoh', 'Gerobak AA – Braga', 'Gerobak AA – Dago', 'Gerobak AA – Braga'][i] })),
      sources: demoState.config?.meta?.sources || [], pendingReview: { stampId: 'stp_demo_prev', outletName: 'Gerobak AA – Contoh', day: day(0), whenText: 'tadi', needTaste: true, needService: true } }
  }
  if (path === '/api/me/delete') return { ok: true }
  if (path === '/api/me/opt-out') { mem.optIn = !mem.optIn; return { ok: true, optIn: mem.optIn } }
  if (path === '/api/me/switch-device') return { deviceToken: 'demo-device', member: member(3, 3, 3) }
  return { ok: true }
}
