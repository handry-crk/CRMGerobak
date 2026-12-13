import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { Header } from '../components/Shared.jsx'

const H = ({ children }) => <h2 className="font-extrabold text-base mt-6">{children}</h2>

/** Kebijakan Privasi Stamp Bojot (UU No. 27/2022 tentang Pelindungan Data Pribadi). */
export default function Privasi() {
  const [p, setP] = useState(null)
  useEffect(() => { api('/api/privacy', { device: false }).then(setP).catch(() => setP({})) }, [])
  const months = p?.retentionMonths || 0
  return (
    <main className="cust">
      <Header title="Kebijakan Privasi" subtitle="Stamp Bojot" />
      <article className="px-4 pt-2 text-sm leading-relaxed text-charcoal/90">
        <p>Halaman ini menjelaskan data apa yang kami simpan saat Kakak ikut program stamp, untuk apa, dan cara menghapusnya. Singkatnya: kami hanya menyimpan yang perlu untuk stamp dan voucher, tidak menjualnya, dan Kakak bisa menghapus akun kapan saja.</p>

        <H>Siapa yang mengelola data</H>
        <p>{p?.controller || 'CRK Group, pengelola Cimol Bojot AA'}.</p>

        <H>Data yang kami simpan</H>
        <ul className="list-disc pl-5 space-y-1">
          <li>Nomor WhatsApp dan nama panggilan yang Kakak isi.</li>
          <li>Riwayat kunjungan: gerobak mana, tanggal dan jam scan, stamp dan voucher.</li>
          <li>Penilaian rasa dan pelayanan beserta catatan yang Kakak tulis.</li>
          <li>Jawaban “tahu dari mana” bila diisi, dan pilihan terima info promo.</li>
          <li>Penanda perangkat (kode acak di browser ini) supaya tidak perlu mengetik nomor tiap scan, serta alamat IP saat scan.</li>
          <li>Jarak HP ke gerobak saat scan, bila Kakak mengizinkan lokasi. Titik lokasi Kakak tidak kami simpan, hanya jaraknya dalam meter.</li>
        </ul>
        <p className="mt-2">Kami tidak meminta KTP, alamat rumah, tanggal lahir, atau data pembayaran.</p>

        <H>Untuk apa</H>
        <ul className="list-disc pl-5 space-y-1">
          <li>Mencatat stamp dan memberi voucher.</li>
          <li>Mencegah kecurangan, misalnya stamp diambil dari luar gerobak{p?.locationCheck ? ` (lebih dari sekitar ${p.geofenceM} meter)` : ''}.</li>
          <li>Memperbaiki rasa dan pelayanan dari penilaian Kakak.</li>
          <li>Mengirim info promo lewat WhatsApp, hanya bila Kakak mencentang setuju. Bisa dimatikan kapan saja di halaman “Stamp &amp; voucher saya”.</li>
        </ul>

        <H>Siapa yang bisa melihat</H>
        <p>Tim CRM dan marketing kami yang berwenang. Crew gerobak tidak bisa melihat nomor Kakak. Data disimpan di penyedia server dan database yang kami sewa, dan tidak dijual atau dibagikan ke pihak lain untuk kepentingan mereka.</p>

        <H>Berapa lama disimpan</H>
        <ul className="list-disc pl-5 space-y-1">
          <li>Selama akun aktif.{months > 0 ? ` Akun tanpa kunjungan selama ${months} bulan dihapus otomatis.` : ''}</li>
          <li>Alamat IP dihapus setelah {p?.ipKeepDays || 90} hari.</li>
          <li>Setelah akun dihapus, nomor dan nama langsung hilang. Angka kunjungan dan penilaian tetap ada sebagai statistik tanpa identitas. Untuk mencegah daftar ulang berkali-kali demi voucher, kami menyimpan sidik acak nomor (bukan nomornya) selama {p?.traceKeepDays || 90} hari. Salinan cadangan terhapus paling lama 8 minggu kemudian.</li>
        </ul>

        <H>Hak Kakak</H>
        <ul className="list-disc pl-5 space-y-1">
          <li><b>Melihat dan mengubah data:</b> buka “Stamp &amp; voucher saya”, ketuk kartu.</li>
          <li><b>Berhenti menerima promo:</b> matikan pilihan “Terima info promo via WhatsApp”.</li>
          <li><b>Menghapus akun:</b> tombol “Hapus akun saya” di bagian bawah halaman yang sama. Stamp dan voucher ikut hangus dan tidak bisa dikembalikan.</li>
          <li><b>Menolak berbagi lokasi:</b> boleh, tapi stamp tanpa lokasi dibatasi.</li>
        </ul>

        <H>Hubungi kami</H>
        <p>{p?.contact ? <>Pertanyaan atau permintaan soal data pribadi: <b>{p.contact}</b>.</> : 'Pertanyaan atau permintaan soal data pribadi bisa disampaikan lewat akun resmi Cimol Bojot AA.'}</p>

        <p className="mt-6 text-xs text-charcoal/60">Versi {p?.version || '–'}. Bila kebijakan ini berubah, versi terbaru selalu ada di halaman ini.</p>
        <Link to="/saya" className="tap-link mt-4">‹ Stamp &amp; voucher saya</Link>
      </article>
    </main>
  )
}
