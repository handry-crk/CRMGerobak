import { useEffect, useState } from 'react'
import { api, fmtRp } from '../api.js'
import { Header } from '../components/Shared.jsx'

const Step = ({ n, title, children }) => (
  <div className="flex gap-3">
    <div className="w-8 h-8 shrink-0 rounded-full bg-brand text-white font-extrabold grid place-items-center">{n}</div>
    <div className="min-w-0"><div className="font-extrabold leading-tight">{title}</div><div className="text-sm text-charcoal/80 mt-1">{children}</div></div>
  </div>
)
const QA = ({ q, children }) => (
  <details className="card !py-3">
    <summary className="font-bold text-sm cursor-pointer">{q}</summary>
    <div className="text-sm text-charcoal/80 mt-2">{children}</div>
  </details>
)

/** Panduan untuk crew gerobak. Publik, tanpa login, tanpa data pribadi. Bisa dicetak. */
export default function PanduanCrew() {
  const [p, setP] = useState(null)
  useEffect(() => { api('/api/program', { device: false }).then(setP).catch(() => setP({})) }, [])
  const per = p?.stampsPerReward || 5
  const reward = p?.rewardTitle || 'Cimol Bojot kecil gratis'
  const w = p?.welcomeVoucher
  const tiers = p?.rewardTiers?.length ? p.rewardTiers : [{ stamps: per, title: reward, options: [] }]
  const jg = p?.joinGift
  const offer = jg ? (jg.kind === 'product' ? jg.title : `potongan Rp${fmtRp(jg.valueRp)}`) : null
  const ladder = tiers.map((t) => `${t.stamps} stamp = ${t.title}`).join(', ')
  const sec = p?.redeemCountdownSec || 180
  return (
    <main className="cust">
      <Header title="Panduan Crew" subtitle="Stamp Bojot" />
      <div className="px-4 pt-2 space-y-6">
        <div className="card bg-tint/40 border-brand">
          <div className="font-extrabold">Intinya</div>
          <p className="text-sm mt-1">Customer scan QR di gerobak pakai HP-nya sendiri. <b>{ladder}</b>. Tugas crew cuma tiga: <b>ajak scan, lihat layar merah, catat hadiah yang keluar</b>. Crew tidak perlu aplikasi dan tidak perlu memegang HP customer.</p>
        </div>

        <section className="space-y-4">
          <h2 className="font-extrabold text-lg">Saat customer beli</h2>
          <Step n="1" title={jg ? 'Ajak scan sebelum bayar' : 'Ajak scan sambil menyiapkan pesanan'}>{jg ? <>“Kak, scan QR ini ya, langsung dapet {offer} buat belanja sekarang.” Cukup sekali, jangan memaksa.</> : <>“Kak, scan QR ini ya, {tiers[0].stamps} stamp udah dapet {tiers[0].title}.” Cukup sekali, jangan memaksa.</>}</Step>
          <Step n="2" title="Customer scan sendiri">Kamera HP diarahkan ke stiker QR. Customer baru isi nama panggilan dan nomor WhatsApp, sekitar 10 detik{jg ? `, lalu langsung dapat hadiah gabung (${offer}) di layarnya` : ''}. Customer lama langsung dapat stamp.</Step>
          <Step n="3" title="Lanjut melayani seperti biasa">Tidak ada yang perlu crew cek untuk stamp. Antrean jangan sampai tertahan.</Step>
        </section>

        <section className="space-y-4">
          <h2 className="font-extrabold text-lg">Saat customer menukar voucher</h2>
          <Step n="1" title="Customer scan QR dulu, lalu tekan Tukar">Voucher hanya bisa ditukar setelah scan di gerobak. Untuk <b>potongan harga</b>, customer menunjukkannya <b>sebelum bayar</b>.</Step>
          <Step n="2" title="Lihat layar merah di HP customer">
            <div className="rounded-xl bg-bata text-cream p-3 mt-1 text-center">
              <div className="text-[11px] font-bold uppercase tracking-widest opacity-90">Voucher ditukar</div>
              <div className="font-extrabold">{reward}</div>
              <div className="text-xs bg-cream/20 rounded-lg inline-block px-2 py-1 mt-1">Crew: Berikan {reward}</div>
              <div className="text-xs mt-1">Nama gerobak · jam berjalan · KODE 4 huruf · hitung mundur</div>
            </div>
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li><b>Layar penuh merah</b> dan <b>nama gerobak ini</b>.</li>
              <li><b>Jam berjalan, titik di sampingnya berkedip, dan hitungan mundur bergerak</b>. Kalau diam, itu tangkapan layar: tolak dengan sopan.</li>
              <li>Baris <b>“Crew: …”</b> memberi tahu apa yang harus diberikan atau dipotong.</li>
            </ul>
          </Step>
          <Step n="3" title="Berikan hadiah atau potong harga">Layar berlaku {sec} detik. Layar <b>pucat (krem) “Sudah ditukar”</b> berarti voucher sudah pernah dipakai: jangan diberi lagi.</Step>
          <Step n="4" title="Catat hadiah gratis yang keluar">Buat turus di catatan harian, lalu laporkan jumlahnya ke Ops saat tutup. Angka ini dicocokkan dengan sistem setiap hari.</Step>
        </section>

        <section>
          <h2 className="font-extrabold text-lg">Voucher yang ada</h2>
          <div className="card mt-2 text-sm space-y-2">
            {jg && <div><b>Hadiah gabung ({jg.kind === 'product' ? jg.title : `potongan Rp${fmtRp(jg.valueRp)}`})</b>: untuk customer yang baru pertama gabung.{jg.kind !== 'product' && jg.minSpendRp > 0 ? ` Min. belanja Rp${fmtRp(jg.minSpendRp)}.` : ''} Hanya hari itu dan hanya di gerobak tempat gabung; ditukar sebelum bayar.</div>}
            {tiers.map((t) => <div key={t.stamps}><b>{t.title}</b>: di stamp ke-{t.stamps}.{t.options?.length ? ` Customer memilih satu di HP-nya (${t.options.join(', ')}); pilihannya tertulis di baris “Crew: …”.` : ''}</div>)}
            {p?.rewardRedeemAfterDays > 0 && <div>Hadiah stamp baru bisa ditukar {p.rewardRedeemAfterDays === 1 ? 'besok harinya' : `${p.rewardRedeemAfterDays} hari kemudian`}, bukan di hari stamp-nya masuk.</div>}
            {w?.enabled && <div><b>Balik Lagi ({w.title})</b>: untuk member baru, potongan Rp{fmtRp(w.valueRp)}{w.minSpendRp > 0 ? ` dengan belanja minimal Rp${fmtRp(w.minSpendRp)}` : ''}. Aktif {w.startAfterDays} hari setelah daftar, berlaku {w.validDays} hari.</div>}
            <div className="text-charcoal/70">Voucher lain dari kantor (campaign) muncul dengan cara yang sama: ikuti baris “Crew: …” di layar merah.</div>
          </div>
        </section>

        <section>
          <h2 className="font-extrabold text-lg">Aturan untuk crew</h2>
          <div className="card mt-2 text-sm">
            <ul className="space-y-2">
              <li>✅ Boleh ikut scan pakai nomor sendiri. Nomor crew terdaftar di kantor: stamp tercatat, tapi <b>tanpa voucher</b>.</li>
              <li>❌ Jangan scan memakai nomor keluarga atau teman untuk mengumpulkan hadiah.</li>
              <li>❌ Jangan memotret atau membagikan QR gerobak ke siapa pun.</li>
              <li>❌ Jangan memberi hadiah tanpa layar merah, walau customer bilang “tadi sudah”.</li>
              <li>❌ Jangan mengetikkan nomor di HP customer atau mencatat nomor mereka.</li>
            </ul>
            <p className="mt-3 text-charcoal/70">Stamp dan penukaran tercatat per gerobak, dan hadiah yang keluar dicocokkan dengan laporan harian.</p>
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="font-extrabold text-lg">Kalau customer bertanya</h2>
          {jg && <QA q="Customer baru tapi hadiah gabung nggak muncul">Hadiah gabung hanya untuk nomor yang baru pertama gabung, satu per HP. Nomor yang pernah gabung, nomor crew, atau HP yang sudah pernah dipakai gabung tidak dapat lagi. Stamp tetap masuk. Jangan memberi potongan tanpa layar merah.</QA>}
          {jg && <QA q="“Hadiah gabung di gerobak ini hari ini sudah habis”">Kuota hadiah gabung gerobak ini untuk hari ini sudah terpakai. Stamp customer tetap masuk. Laporkan ke Ops kalau ini sering terjadi.</QA>}
          <QA q="“Stamp hari ini udah masuk”">Satu stamp per gerobak per hari. Besok bisa lagi.</QA>
          <QA q="“Stamp cuma bisa diambil di gerobak” padahal sedang di gerobak">Minta customer tekan <b>Cek lokasi lagi</b> dan izinkan lokasi di HP-nya. Kalau banyak customer mengalaminya di hari yang sama, laporkan ke Ops: mungkin titik lokasi gerobak di sistem perlu diperbarui.</QA>
          <QA q="Diminta “izinkan lokasi”">Lokasi hanya dipakai untuk memastikan customer sedang di gerobak. Tekan <b>Izinkan lokasi &amp; ambil stamp</b>, lalu pilih Izinkan.</QA>
          <QA q="Voucher tertulis “mulai besok” atau “segera berlaku”">Belum bisa dipakai hari ini. Tanggal mulainya tertulis di voucher.</QA>
          <QA q="Tombol Tukar tidak bisa ditekan">Customer perlu scan QR gerobak dulu, lalu menjawab pertanyaan penilaian singkat yang muncul.</QA>
          <QA q="“Penukaran di gerobak ini hari ini sudah penuh”">Kuota penukaran harian gerobak tercapai. Voucher customer tetap aman dan bisa dipakai besok. Laporkan ke Ops.</QA>
          <QA q="Ganti HP atau stamp-nya hilang">Buka QR lagi, pilih “Lihat stamp &amp; voucher saya”, lalu isi nama panggilan dan nomor yang sama seperti saat gabung.</QA>
          <QA q="QR tidak terbaca atau muncul “QR sudah diganti”">Stiker rusak atau sudah lama. Laporkan ke Ops untuk minta stiker baru.</QA>
          <QA q="Customer tidak mau memberi nomor atau ingin datanya dihapus">Tidak apa-apa, ikut program itu sukarela. Akun bisa dihapus sendiri dari “Stamp &amp; voucher saya” → Hapus akun saya.</QA>
          <QA q="HP customer tidak ada sinyal">Stamp tidak bisa masuk tanpa internet. Layani seperti biasa, customer bisa scan di kunjungan berikutnya. Jangan memberi stamp atau hadiah susulan.</QA>
        </section>

        <button className="btn-ghost w-full no-print" onClick={() => window.print()}>Cetak panduan ini</button>
      </div>
    </main>
  )
}
