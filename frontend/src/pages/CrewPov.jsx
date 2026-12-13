import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { fmtRp } from '../api.js'

const OPS = ['Manager', 'Marketing Team Leader', 'CRM Lead']
function getAdminToken() { try { return JSON.parse(localStorage.getItem('sb_admin') || 'null')?.token || null } catch { return null } }
const GIVE = 'Beri sesuai baris “Crew: …”'
const REFUSE = 'Tolak dengan sopan'
const NOTHING = 'Tidak perlu apa-apa, lanjut melayani'
const ASK = 'Minta customer tekan tombol di layarnya'

/** Layar HP customer seperti yang terlihat crew dari balik gerobak. Semua data dummy. */
function Phone({ sc, countdownSec }) {
  const [now, setNow] = useState(Date.now())
  const [start] = useState(Date.now())
  useEffect(() => { if (sc.frozen) return; const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t) }, [sc.frozen])
  const left = sc.frozen ? Math.round(countdownSec * 0.8) : Math.max(0, countdownSec - Math.round((now - start) / 1000))
  const clock = new Date(sc.frozen ? start - 47 * 60000 : now).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour12: false })
  const shell = 'mx-auto w-full max-w-[300px] aspect-[9/17] rounded-[32px] border-[6px] border-charcoal overflow-hidden shadow-xl'
  if (sc.kind === 'stamp') {
    return (
      <div className={`${shell} bg-white p-4 text-center flex flex-col justify-center`} aria-label="Layar HP customer">
        <div className="text-xs font-bold text-deep uppercase">Cimol Bojot AA</div>
        <div className="mx-auto mt-3 flex gap-2">{[1, 2, 3, 4, 5].map((i) => <div key={i} className={`w-8 h-8 rounded-full border-2 ${i <= (sc.far ? 2 : 3) ? 'bg-brand border-brand' : 'border-dashed border-line'}`} />)}</div>
        <div className="mt-4 text-lg font-extrabold leading-tight">{sc.far ? 'Stamp cuma bisa diambil di gerobak ya, Kak. Scan lagi pas mampir 😄' : 'Stamp ke-3 dapet, Kak! 2 lagi buat hadiah.'}</div>
        {sc.far && <div className="mt-4 rounded-xl bg-brand text-white font-bold py-3 text-sm">Cek lokasi lagi</div>}
      </div>
    )
  }
  const green = sc.kind === 'green'
  return (
    <div className={`${shell} flex flex-col items-center justify-center text-center px-4 ${green ? 'bg-bata text-cream' : 'bg-cream text-charcoal/70'}`} aria-label="Layar HP customer">
      <div className="text-[11px] font-bold uppercase tracking-widest opacity-90">{green ? 'Voucher ditukar' : 'Sudah ditukar'}</div>
      <div className="mt-2 text-2xl font-extrabold leading-tight">{sc.title}</div>
      <div className={`mt-2 rounded-xl px-3 py-1.5 text-sm font-bold ${green ? 'bg-cream/20' : 'bg-charcoal/10'}`}>Crew: {sc.instruction}</div>
      <div className="mt-4 font-bold">{sc.outlet}</div>
      {green ? (
        <>
          <div className="mt-1 text-3xl font-extrabold tabular-nums"><span className={sc.frozen ? 'live-dot !animate-none' : 'live-dot'} aria-hidden />{clock}</div>
          <div className="mt-3 rounded-xl bg-cream text-bata px-3 py-0.5 text-4xl font-extrabold tracking-[0.3em] pl-[calc(0.75rem+0.3em)]">{sc.code}</div>
          <div className="mt-5 w-full h-2.5 rounded-full bg-cream/30 overflow-hidden"><div className="h-full bg-cream" style={{ width: `${Math.round((left / countdownSec) * 100)}%` }} /></div>
          <div className="mt-1.5 text-xs opacity-90">Berlaku {left} detik lagi</div>
        </>
      ) : <div className="mt-3">Sudah ditukar kemarin</div>}
    </div>
  )
}

/** POV Crew: simulasi untuk Manager, Marketing Team Leader, CRM Lead. Tidak menyentuh data. */
export default function CrewPov() {
  const [state, setState] = useState('loading')
  const [cfg, setCfg] = useState(null)
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState({})
  const [run, setRun] = useState(0)

  useEffect(() => {
    const t = getAdminToken()
    if (!t) { setState('denied'); return }
    const h = { headers: { Authorization: `Bearer ${t}` } }
    Promise.all([fetch('/api/admin/me', h), fetch('/api/admin/preview-config', h)])
      .then(async ([me, pc]) => {
        if (!me.ok || !pc.ok || !OPS.includes((await me.json()).role)) throw new Error('denied')
        setCfg(await pc.json()); setState('ok')
      }).catch(() => setState('denied'))
  }, [])

  const scenarios = useMemo(() => {
    const s = cfg?.settings || {}
    const w = s.welcomeVoucher || {}
    const reward = s.rewardTitle || 'Cimol Bojot kecil gratis'
    const here = 'Gerobak AA – Braga'
    const cut = w.minSpendRp > 0 ? `Kurangi total belanja Rp${fmtRp(w.valueRp)} (min. belanja Rp${fmtRp(w.minSpendRp)})` : `Berikan ${w.title}`
    return [
      { key: 'reward', label: 'Hadiah sah', say: 'Customer menunjukkan layar ini setelah menekan Tukar.', kind: 'green', title: reward, instruction: `Berikan ${reward}`, outlet: here, code: 'KRMT',
        answer: GIVE, options: [GIVE, REFUSE, NOTHING], why: 'Layar merah, nama gerobak benar, jam berjalan dan hitungan mundur bergerak. Berikan hadiahnya, lalu catat satu turus “hadiah keluar”.' },
      (() => {
        // Situasi potongan: pakai hadiah gabung bila aktif (paling sering ditemui crew), selain itu Balik Lagi
        const g = s.joinGift?.enabled && s.joinGift.kind !== 'product' ? s.joinGift : null
        const v = g || w
        const vCut = v.minSpendRp > 0 ? `Kurangi total belanja Rp${fmtRp(v.valueRp)} (min. belanja Rp${fmtRp(v.minSpendRp)})` : `Berikan ${v.title}`
        return { key: 'potongan', label: g ? 'Hadiah gabung' : 'Potongan harga', say: g ? 'Customer baru saja gabung, belanja Rp18.000, dan menunjukkan layar ini sebelum bayar.' : 'Customer belanja Rp18.000 dan menunjukkan layar ini sebelum bayar.',
          kind: 'green', title: g ? (g.title || 'Potongan gabung') : 'Potongan Balik Lagi', instruction: vCut, outlet: here, code: 'BWPL',
          answer: GIVE, options: [GIVE, REFUSE, ASK], why: `Layar sah dan belanjanya memenuhi syarat. Potong Rp${fmtRp(v.valueRp || 3000)} dari total.${g ? ' Hadiah gabung hanya berlaku di gerobak tempat customer gabung, hari itu juga.' : ''} Bila belanja di bawah minimal, jelaskan syaratnya; voucher yang sudah ditekan Tukar tidak bisa diulang.` }
      })(),
      { key: 'screenshot', label: 'Tangkapan layar', say: 'Customer menunjukkan layar ini. Perhatikan jam dan hitungan mundurnya.', kind: 'green', frozen: true, title: reward, instruction: `Berikan ${reward}`, outlet: here, code: 'KRMT',
        answer: REFUSE, options: [GIVE, REFUSE, NOTHING], why: 'Jam berhenti, titik di samping jam tidak berkedip, dan hitungan mundur diam: ini foto layar, bukan penukaran asli. Tolak dengan sopan dan minta customer scan QR lalu menukar dari HP-nya sendiri.' },
      { key: 'abu', label: 'Sudah ditukar', say: 'Customer bilang “tadi belum dikasih” dan menunjukkan layar ini.', kind: 'gray', title: reward, instruction: `Berikan ${reward}`, outlet: here,
        answer: REFUSE, options: [GIVE, REFUSE, ASK], why: 'Layar pucat (krem) tanpa jam berarti voucher ini sudah pernah ditukar. Jangan diberi lagi. Bila customer keberatan, arahkan ke kontak resmi; kantor bisa memeriksa riwayatnya.' },
      { key: 'gerobaklain', label: 'Gerobak lain', say: `Kamu bertugas di ${here}. Customer menunjukkan layar ini.`, kind: 'green', title: reward, instruction: `Berikan ${reward}`, outlet: 'Gerobak AA – Dago', code: 'HXNV',
        answer: REFUSE, options: [GIVE, REFUSE, NOTHING], why: 'Nama gerobak di layar bukan gerobak ini, artinya penukaran dilakukan di tempat lain. Hadiahnya tidak diberikan di sini.' },
      { key: 'stamp', label: 'Cuma stamp', say: 'Customer scan QR lalu memperlihatkan layarnya.', kind: 'stamp',
        answer: NOTHING, options: [GIVE, REFUSE, NOTHING], why: 'Ini layar stamp biasa, bukan penukaran. Crew tidak perlu memeriksa atau melakukan apa pun. Layani seperti biasa.' },
      { key: 'lokasi', label: 'Ditolak lokasi', say: 'Customer sedang di depan gerobak, tapi layarnya begini.', kind: 'stamp', far: true,
        answer: ASK, options: [GIVE, NOTHING, ASK], why: 'Lokasi HP-nya meleset. Minta ia menekan “Cek lokasi lagi” dan mengizinkan lokasi. Jangan memberi stamp atau hadiah susulan. Bila banyak customer mengalaminya, laporkan ke Ops.' },
    ]
  }, [cfg])

  if (state === 'denied') return <Navigate to="/admin" replace />
  if (state === 'loading') return <div className="p-6 text-center text-sm">Menyiapkan simulasi…</div>
  const sc = scenarios[i]
  const pick = picked[sc.key]
  const right = Object.entries(picked).filter(([k, v]) => scenarios.find((s) => s.key === k)?.answer === v).length
  const done = Object.keys(picked).length === scenarios.length
  function go(n) { setI(n); setRun((r) => r + 1) }

  return (
    <div className="min-h-screen bg-[#F3EAE8]">
      <div className="sticky top-0 z-[60] bg-charcoal text-white text-xs">
        <div className="max-w-3xl mx-auto px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold truncate">🧑‍🍳 Lihat sebagai crew · simulasi, data dummy</span>
            <Link to="/admin" className="underline whitespace-nowrap">‹ Kembali ke admin</Link>
          </div>
          <div className="mt-2 flex gap-1.5 overflow-x-auto sm:flex-wrap sm:overflow-visible pb-1 -mx-3 px-3">
            {scenarios.map((s, n) => (
              <button key={s.key} onClick={() => go(n)} className={`whitespace-nowrap rounded-full px-3 py-1.5 font-bold ${n === i ? 'bg-white text-charcoal' : 'bg-white/15'}`}>
                {picked[s.key] ? (picked[s.key] === s.answer ? '✓ ' : '✗ ') : ''}{s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <main className="max-w-3xl mx-auto p-4 grid md:grid-cols-2 gap-6 items-start">
        <div>
          <div className="text-sm font-bold mb-3">{i + 1}/{scenarios.length} · {sc.say}</div>
          <Phone key={`${sc.key}-${run}`} sc={sc} countdownSec={cfg?.settings?.redeemCountdownSec || 180} />
          <div className="text-center text-xs text-charcoal/60 mt-2">HP customer, dilihat dari balik gerobak</div>
        </div>
        <div className="space-y-3">
          <div className="font-extrabold text-lg">Apa yang crew lakukan?</div>
          {sc.options.map((o) => {
            const chosen = pick === o; const correct = o === sc.answer
            return (
              <button key={o} disabled={!!pick} onClick={() => setPicked((p) => ({ ...p, [sc.key]: o }))}
                className={`w-full text-left rounded-xl border-2 px-4 py-3 font-bold bg-white ${pick ? (correct ? 'border-okgreen text-okgreen' : chosen ? 'border-brand text-brand' : 'border-line text-charcoal/50') : 'border-line'}`}>
                {pick && correct ? '✓ ' : pick && chosen ? '✗ ' : ''}{o}
              </button>
            )
          })}
          {pick && (
            <div className={`card ${pick === sc.answer ? 'border-okgreen' : 'border-brand'}`} role="status">
              <div className="font-extrabold">{pick === sc.answer ? 'Benar.' : 'Belum tepat.'}</div>
              <p className="text-sm mt-1">{sc.why}</p>
              {i < scenarios.length - 1 && <button className="btn-primary w-full mt-3" onClick={() => go(i + 1)}>Situasi berikutnya ›</button>}
            </div>
          )}
          {done && (
            <div className="card bg-tint/40 border-brand">
              <div className="font-extrabold">Skor: {right} dari {scenarios.length} benar</div>
              <p className="text-sm mt-1">Simulasi ini bisa dipakai untuk melatih crew: buka di HP atau laptop, lalu minta crew menjawab tiap situasi.</p>
              <button className="btn-ghost w-full mt-3" onClick={() => { setPicked({}); go(0) }}>Ulangi dari awal</button>
            </div>
          )}
          <p className="text-xs text-charcoal/60">Crew tidak punya aplikasi sendiri: yang mereka lihat hanyalah layar HP customer. Panduan tertulisnya ada di <a className="underline font-bold" href="/panduan-crew" target="_blank" rel="noopener">Panduan Crew</a>.</p>
        </div>
      </main>
    </div>
  )
}
