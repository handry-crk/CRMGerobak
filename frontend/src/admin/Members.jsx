import { useEffect, useState } from 'react'
import { fmtTanggal } from '../api.js'
import { adminApi, downloadWithAuth } from './adminApi.js'
import { Field, Table, REASON_LABEL, FLAG_LABEL, VOUCHER_STATUS, RpInput, tgl, MoreMenu } from './ui.jsx'

export default function Members({ ctx }) {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ items: [], total: 0 })
  const [detail, setDetail] = useState(null)
  const [reason, setReason] = useState('')
  const [mv, setMv] = useState(null) // form voucher manual

  const load = () => adminApi(`/api/admin/members?q=${encodeURIComponent(q)}&page=${page}`).then(setData).catch((e) => ctx.notify(e.message))
  useEffect(() => { load() }, [q, page])

  async function open(m) { try { setDetail(await adminApi(`/api/admin/members/${m.id}`)) } catch (e) { ctx.notify(e.message) } }

  async function act(path, body, method = 'POST') {
    if (!reason || reason.length < 3) return ctx.notify('Isi alasan dulu (min. 3 huruf) — dicatat di audit log.')
    try {
      await adminApi(path, { method, body: body ? { ...body, reason } : undefined })
      ctx.notify('Tersimpan'); open(detail.member); load()
    } catch (e) { ctx.notify(e.message) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-end">
        <Field label="Cari nomor / nama"><input className="input" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="0812… atau nama" /></Field>
        <div className="text-sm text-charcoal/70 pb-3">{data.total} member</div>
        {ctx.privileged && <MoreMenu label="Ekspor">
        {ctx.privileged && <button className="btn-ghost" disabled={data.total === 0} title="Nomor WA disamarkan, aman untuk analisis" onClick={() => downloadWithAuth('/api/admin/export/members.csv', 'members.csv')}>Ekspor CSV (nomor disamarkan)</button>}
        {ctx.manager && <button className="btn-ghost" disabled={data.total === 0} onClick={() => {
          if (confirm('File ini berisi nomor WhatsApp lengkap semua member (data pribadi, UU PDP).\n\n• Pakai hanya untuk keperluan resmi, mis. kirim promo ke member yang optIn = True.\n• Jangan dibagikan lewat grup WA atau email.\n• Hapus filenya setelah selesai dipakai.\n\nEkspor ini tercatat di audit log atas nama Anda. Lanjutkan?')) downloadWithAuth('/api/admin/export/members.csv?full=1', 'members-NOMOR-LENGKAP-RAHASIA.csv')
        }}>Ekspor nomor lengkap…</button>}
        </MoreMenu>}
      </div>
      <Table
        cols={[
          { key: 'phone', label: 'Nomor' }, { key: 'name', label: 'Nama' }, { key: 'city', label: 'Kota' },
          { key: 'joinedDay', label: 'Gabung', render: (m) => tgl(m.joinedDay) }, { key: 'visits', label: 'Kunjungan', align: 'right' },
          { key: 'stampsActive', label: 'Stamp aktif', align: 'right' }, { key: 'lastVisitAt', label: 'Terakhir', render: (m) => tgl(m.lastVisitAt) },
          { key: 'blocked', label: 'Status', render: (m) => (m.blocked ? 'Diblokir' : m.optIn ? 'Aktif' : 'Opt-out') },
        ]}
        rows={data.items}
        onRow={open}
        empty={q ? 'Tidak ada member yang cocok.' : 'Belum ada member. Member muncul setelah customer scan QR di gerobak — unduh dan tempel stiker dari tab Outlet & QR.'}
      />
      <div className="flex gap-2 justify-center text-sm">
        <button className="btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
        <span className="py-3">Hal. {page}</span>
        <button className="btn-ghost" disabled={page * 50 >= data.total} onClick={() => setPage(page + 1)}>›</button>
      </div>

      {detail && (
        <div data-modal className="fixed inset-0 bg-black/40 z-40 grid place-items-center p-4" onClick={() => setDetail(null)}>
          <div className="card w-full max-w-4xl space-y-3 max-h-[90vh] overflow-auto" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-start">
              <div><div className="font-extrabold text-lg">{detail.member.name || 'Tanpa nama'} · {detail.member.phone}</div>
                <div className="text-xs text-charcoal/70">Gabung {fmtTanggal(detail.member.joinedAt)} · {detail.member.visits} kunjungan · {detail.member.stampsTotal} stamp total · {detail.member.rewardsEarned} reward · sumber: {detail.member.source || '–'} · {detail.member.devices} perangkat</div></div>
              <button className="btn-ghost" onClick={() => setDetail(null)}>Tutup</button>
            </div>
            {ctx.lead && (
              <div className="card bg-tint/40 space-y-2">
                <Field label="Alasan tindakan (wajib, masuk audit log)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <div className="flex flex-wrap gap-2 text-sm">
                  <button className="btn-ghost" onClick={() => act(`/api/admin/members/${detail.member.id}/adjust-stamps`, { delta: 1 })}>+1 stamp</button>
                  <button className="btn-ghost" onClick={() => act(`/api/admin/members/${detail.member.id}/adjust-stamps`, { delta: -1 })}>−1 stamp</button>
                  <button className="btn-ghost" onClick={() => setMv({ title: 'Voucher permintaan maaf: Cimol Bojot kecil gratis', valueRp: 6000, minSpendRp: 0, validDays: 14 })}>Voucher manual</button>
                </div>
                <div className="border-t border-line pt-2 mt-1">
                  <div className="text-xs font-bold text-brand">Tindakan berisiko</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <button className="btn-ghost !border-brand !text-brand" onClick={() => act(`/api/admin/members/${detail.member.id}/block`, {})}>{detail.member.blocked ? 'Buka blokir' : 'Blokir'}</button>
                    <button className="btn bg-brand text-white sm:ml-auto" onClick={() => confirm('Hapus member ini? Nomor dan nama dihapus permanen, voucher hangus. Tidak bisa dibatalkan.') && act(`/api/admin/members/${detail.member.id}?reason=${encodeURIComponent(reason)}`, null, 'DELETE')}>Hapus (anonimkan)</button>
                  </div>
                  <div className="text-xs text-charcoal/70 mt-1">Hapus tidak bisa dibatalkan: nomor dan nama hilang permanen, voucher hangus.</div>
                </div>
              </div>
            )}
            {mv && (
              <form className="card space-y-2" onSubmit={(e) => { e.preventDefault(); act(`/api/admin/members/${detail.member.id}/voucher`, { ...mv, valueRp: Number(mv.valueRp), minSpendRp: Number(mv.minSpendRp), validDays: Number(mv.validDays) }); setMv(null) }}>
                <div className="font-bold text-sm">Voucher manual untuk {detail.member.name || detail.member.phone}</div>
                <Field label="Judul (tampil ke member & crew)"><input className="input" required minLength={3} value={mv.title} onChange={(e) => setMv({ ...mv, title: e.target.value })} /></Field>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="Nilai (Rp)"><RpInput value={mv.valueRp} onChange={(v) => setMv({ ...mv, valueRp: v })} /></Field>
                  <Field label="Min. belanja (0 = gratis)"><RpInput value={mv.minSpendRp} onChange={(v) => setMv({ ...mv, minSpendRp: v })} /></Field>
                  <Field label="Berlaku (hari)"><input className="input" inputMode="numeric" value={mv.validDays} onChange={(e) => setMv({ ...mv, validDays: e.target.value })} /></Field>
                </div>
                <div className="flex gap-2"><button type="button" className="btn-ghost" onClick={() => setMv(null)}>Batal</button><button className="btn-primary">Terbitkan</button></div>
              </form>
            )}
            <div className="grid md:grid-cols-2 gap-3 text-sm">
              <div><div className="font-bold mb-1">Stamp</div>
                {detail.stamps.map((s, i) => <div key={i} className="border-b border-line py-1 flex justify-between gap-2"><span>{fmtTanggal(s.at)} · {s.outlet}</span><span className={s.granted ? 'text-okgreen' : 'text-charcoal/70'}>{s.granted ? '✓ Stamp masuk' : `Ditolak: ${REASON_LABEL[s.reason] || s.reason}`}{s.flags?.length ? ` · ${s.flags.map((f) => FLAG_LABEL[f] || f).join(', ')}` : ''}{s.promoCode ? ` · ${s.promoCode}` : ''}</span></div>)}
              </div>
              <div><div className="font-bold mb-1">Voucher</div>
                {detail.vouchers.map((v) => <div key={v.id} className="border-b border-line py-1 flex justify-between gap-2"><span>{v.title}</span>
                  <span className="text-charcoal/70 flex gap-2">{VOUCHER_STATUS[v.status] || v.status}{v.usedOutletName ? ` · ${v.usedOutletName}` : ''}
                    {ctx.lead && ['active', 'scheduled'].includes(v.status) && <button className="underline text-brand" onClick={() => act(`/api/admin/vouchers/${v.id}/void`, {})}>Hanguskan</button>}
                  </span></div>)}
                {detail.vouchers.length === 0 && <div className="text-charcoal/70">Belum ada.</div>}
                <div className="font-bold mt-3 mb-1">Feedback</div>
                {detail.feedback.map((f, i) => <div key={i} className="border-b border-line py-1">{'★'.repeat(f.rating)} {f.outlet} {f.tag || ''} {f.comment ? `— “${f.comment}”` : ''}</div>)}
                {detail.feedback.length === 0 && <div className="text-charcoal/70">Belum ada.</div>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
