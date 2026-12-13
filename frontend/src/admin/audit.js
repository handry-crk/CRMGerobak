import { fmtRp } from '../api.js'

// Kalimat "apa yang terjadi" untuk tiap baris riwayat perubahan data
const ACTION_TEXT = {
  'announcement.create': (a) => `membuat pengumuman "${a.detail.title}" untuk ${(a.detail.roles || ['semua']).join(', ')}`, 'announcement.delete': (a) => `menghapus pengumuman "${a.detail.title}"`,
  'export.activity': (a) => `mengunduh log aktivitas (${a.detail?.baris ?? ''} baris)`,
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
export function describeAudit(a) {
  if (a.action === 'settings.update') {
    const ch = a.detail?.changes
    if (!ch) return 'mengubah pengaturan'
    if (ch.length === 0) return 'menyimpan pengaturan tanpa perubahan'
    return 'mengubah ' + ch.map((c) => `${c.label} ${fmtVal(c.from)} → ${fmtVal(c.to)}`).join(', ')
  }
  const f = ACTION_TEXT[a.action]
  try { return f ? f(a) : `${a.action}${a.targetName ? ` ${a.targetName}` : ''}` } catch { return a.action }
}

