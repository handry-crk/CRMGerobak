import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

const M = ({ children }) => <span className="ml-2 align-middle text-[11px] font-bold uppercase bg-tint text-deep rounded px-1.5 py-0.5">{children}</span>
const Go = ({ to, children }) => <Link className="underline font-bold text-deep" to={to}>{children}</Link>

// Tiap butir: [judul, kata kunci tambahan untuk pencarian, isi]
const SECTIONS = [
  ['Sebelum pilot dimulai', [
    ['Daftar periksa pilot', 'checklist mulai go-live persiapan', (c) => <>
      <ol className="list-decimal pl-5 space-y-1">
<li>Pengaturan: periksa kalimat <b>Program aktif</b> di bagian atas. Itu yang berlaku untuk customer; pastikan tangga hadiah dan aturannya sudah sesuai rencana pilot.<M>Manager/Lead</M></li>
        <li><Go to="/admin/outlet">Outlet &amp; QR</Go>: masukkan gerobak pilot (form atau Impor CSV), nonaktifkan outlet contoh.</li>
        <li>Isi <b>koordinat tiap gerobak</b> dengan benar. Paling mudah: buka form outlet di HP sambil berdiri di gerobak, tekan “Pakai lokasi saya sekarang”. Tanpa koordinat, scan dari jauh tidak bisa dicegah; koordinat salah membuat customer asli tertolak.</li>
        <li>Cetak stiker QR (A6 atau tent card) dari detail outlet, pasang di gerobak.</li>
        <li><Go to="/admin/antifraud">Anti-fraud</Go>: daftarkan nomor crew dan keluarganya.</li>
        <li>Pengaturan → Admin: satu akun per orang, jangan akun bersama. Reset PIN lama menjadi 6 angka.<M>Manager</M></li>
        <li>Pengaturan → Data pribadi: isi <b>kontak permintaan data</b> dan nama pengendali data.</li>
        <li>Pengaturan → Job &amp; data: <b>Hapus data uji</b> supaya angka pilot bersih.<M>Manager</M></li>
        <li>Bagikan <a className="underline font-bold text-deep" href="/panduan-crew" target="_blank" rel="noopener">Panduan Crew</a> ke crew gerobak pilot dan coba satu putaran scan dan tukar bersama mereka.</li>
      </ol>
      {!c.manager && <p className="mt-2 text-charcoal/70">Butir bertanda Manager dikerjakan oleh akun Manager.</p>}</>],
    ['Mencoba tampilan customer tanpa mengotori data', 'pratinjau demo preview pov', () => <>Tekan <b>👁 Lihat sebagai customer</b> di kanan atas. Semua data di sana dummy dan tidak ada yang tersimpan. Ada skenario member baru, kunjungan kedua, stamp penuh, scan dari jauh, dan lainnya.</>],
  ]],
  ['Rutinitas', [
    ['Setiap hari (±5 menit)', 'harian daily', () => <ol className="list-decimal pl-5 space-y-1">
      <li><Go to="/admin">Ringkasan</Go>: lihat member baru, stamp, scan rate, dan kotak <b>perlu ditinjau</b>.</li>
      <li><Go to="/admin/outlet">Outlet &amp; QR</Go> → detail gerobak: isi <b>transaksi</b> dan <b>hadiah gratis keluar</b> dari laporan Ops kemarin.</li>
      <li><Go to="/admin/antifraud">Anti-fraud</Go>: cek rekonsiliasi (selisih hadiah) dan daftar peringatan.</li>
      <li><Go to="/admin/rating">Rating</Go>: baca penilaian Kecewa/Kurang dan catatannya, teruskan ke Ops gerobak terkait.</li>
    </ol>],
    ['Setiap minggu', 'mingguan weekly rekap', () => <ul className="list-disc pl-5 space-y-1">
      <li>Bandingkan gerobak teratas dan terbawah di Ringkasan; gerobak dengan scan rate rendah biasanya crew-nya belum mengajak scan.</li>
      <li>Cek voucher: berapa yang terbit, dipakai, hangus (<Go to="/admin/voucher">Voucher</Go>).</li>
      <li>Tinjau member “perlu ditinjau” yang berulang muncul, putuskan blokir atau biarkan.</li>
      <li>Rekap mingguan terkirim otomatis Senin pagi bila email sudah diisi di Pengaturan.</li>
    </ul>],
  ]],
  ['Arti tiap menu', [
    ['Ringkasan', 'dashboard kpi scan rate repeat', () => <>Angka utama per periode dan area. <b>Tingkat scan</b> = stamp dibanding transaksi (butuh angka transaksi dari Ops). <b>Kembali dalam 30 hari</b> = member yang kembali dalam 30 hari. Kotak “perlu ditinjau” menampilkan member dengan pola tidak wajar.</>],
    ['Outlet & QR', 'gerobak stiker qr ganti impor csv koordinat', () => <>Daftar gerobak, stiker QR, dan detail per gerobak. <b>Ganti QR</b> dipakai bila stiker bocor atau disalahgunakan: QR lama langsung mati, jadi stiker baru harus dipasang hari itu juga.</>],
    ['Member', 'cari nomor nama blokir stamp manual hapus', () => <>Cari dengan nomor atau nama. Di detail member bisa menambah/mengurangi stamp, memberi voucher manual, memblokir, atau menghapus akun (semua wajib alasan dan tercatat).</>],
    ['Voucher', 'campaign terbitkan tarik hanguskan', () => <>Tiga jenis: <b>Reward</b> (otomatis saat stamp penuh), <b>Balik Lagi</b> (otomatis untuk member baru), dan <b>Campaign</b> (diterbitkan dari sini untuk segmen tertentu, jumlah terbit bisa dibatasi). Campaign bisa ditarik; voucher per member bisa dihanguskan.</>],
    ['Rating', 'penilaian rasa pelayanan keluhan', () => <>Penilaian rasa (diisi setelah dimakan, di kunjungan berikutnya) dan pelayanan. Saring yang rendah untuk ditindaklanjuti. Data rating juga tersedia untuk Service Excellence Dashboard lewat <code>GET /api/public-metrics/ratings</code> (butuh kunci API).</>],
    ['Anti-fraud', 'crew rekonsiliasi kuota peringatan', () => <>Nomor crew, rekonsiliasi hadiah keluar vs voucher ditukar, dan daftar peringatan.</>],
    ['Hadiah gabung', 'hadiah gabung member baru scan pertama potongan gratis produk sambutan', () => <>Customer yang baru pertama gabung langsung dapat hadiah begitu stamp pertamanya masuk: potongan harga (dengan minimal belanja) atau gratis produk, diatur di Pengaturan → Hadiah gabung. Hadiah ini hanya berlaku hari itu di gerobak tempat gabung, satu per HP, dan nomor crew tidak dapat. Karena belum ada OTP WhatsApp, pantau kolom <b>Member baru / transaksi</b> di Anti-fraud: angka di atas 60% di satu gerobak bisa berarti ada nomor karangan demi hadiah. Voucher Balik Lagi tetap terbit sebagai pemancing kunjungan kedua.</>],
    ['Tangga hadiah', 'tingkat hadiah stamp 3 5 pilihan menu reward', () => <>Di Pengaturan → Tangga hadiah, tiap baris adalah satu hadiah di jumlah stamp tertentu, misalnya stamp ke-3 “Topping gratis” dan stamp ke-5 “Cimol Bojot kecil gratis”. Tingkat terakhir menentukan panjang kartu. Kolom <b>Pilihan menu</b> (pisahkan dengan koma) membuat customer memilih satu saat menukar; pilihannya tampil di layar merah sebagai “Crew: Berikan …”. Perubahan berlaku untuk stamp berikutnya; voucher yang sudah terbit tidak berubah.</>],
    ['Pengaturan', 'program admin pin audit log job', () => <>Aturan program, anti-abuse, data pribadi, akun admin, ganti PIN, dan 5 perubahan terakhir (selengkapnya di menu Riwayat). Mengubah aturan program langsung berlaku untuk semua customer.</>],
  ]],
  ['Kalau ada peringatan', [
    ['“GPS tidak wajar”', 'gps palsu fake lokasi spoof', () => <>Lokasi yang dilaporkan HP member tidak mungkin benar, misalnya ditolak dari belasan kilometer lalu beberapa menit kemudian “di gerobak”. Stamp itu sudah ditolak otomatis. Sekali muncul: pantau. <b>Dua kali atau lebih</b>: buka detail member → Blokir dengan alasan “GPS tidak wajar”.</>],
    ['“… stamp dalam 14 hari”', 'sering rajin frekuensi', () => <>Member dengan 8 stamp atau lebih dalam 14 hari. Bisa pelanggan setia, bisa juga stamp tanpa beli. Cek: apakah selalu di gerobak yang sama, apakah jamnya masuk akal, apakah gerobak itu juga punya selisih rekonsiliasi. Tanyakan ke crew apakah orangnya memang sering datang sebelum memblokir.</>],
    ['“Scan dari jauh … ×”', 'jauh radius', () => <>Beberapa kali mencoba scan dari luar radius dan ditolak. Bila <b>banyak member berbeda</b> di gerobak yang sama, kemungkinan koordinat gerobak salah atau gerobaknya pindah: perbarui koordinat. Bila satu member saja, kemungkinan ia memotret QR.</>],
    ['Selisih rekonsiliasi', 'hadiah keluar tidak cocok', () => <>Hadiah gratis yang dilaporkan Ops berbeda dari voucher yang ditukar di sistem. Lebih banyak hadiah keluar daripada voucher = crew memberi tanpa layar merah. Selisih berulang di gerobak yang sama perlu ditindaklanjuti dengan supervisor.</>],
    ['Kuota penukaran tercapai', 'penuh quota redeem', () => <>Penukaran di satu gerobak mencapai batas harian. Customer diminta kembali besok dan vouchernya tetap aman. Bila sering terjadi di gerobak ramai, naikkan kuota di Pengaturan; bila di gerobak sepi, periksa siapa yang menukar.</>],
    ['Perangkat baru berkali-kali', 'device hp ganti', () => <>Satu nomor dipakai dari banyak HP. Bisa satu keluarga berbagi nomor, bisa juga nomor dipinjamkan. Pantau bersama tanda lain.</>],
  ]],
  ['Permintaan dari customer', [
    ['Ganti HP / stamp hilang', 'pindah perangkat', () => <>Arahkan ke halaman “Stamp &amp; voucher saya”: isi nama panggilan dan nomor yang sama seperti saat gabung.</>],
    ['Lupa nama panggilan', 'nama tidak cocok terkunci', () => <>Setelah 5 kali salah, nomor terkunci 1 jam. Pastikan dulu pemilik nomornya (minta ia menghubungi dari nomor WA tersebut), baru beri tahu nama yang terdaftar di menu Member.</>],
    ['Stamp ditolak karena lokasi padahal di gerobak', 'lokasi gps salah tolak', () => <>Minta ia menekan “Cek lokasi lagi” dan mengizinkan lokasi. Bila tetap gagal dan keluhannya masuk akal, tambahkan stamp manual dari detail member dengan alasan, lalu periksa koordinat gerobaknya.</>],
    ['Voucher hangus atau salah tekan Tukar', 'kompensasi ganti voucher', () => <>Voucher yang sudah ditukar tidak bisa dibatalkan. Bila layak, beri voucher manual pengganti dari detail member dengan alasan yang jelas.</>],
    ['Minta data dihapus', 'hapus akun pdp', () => <>Customer bisa menghapus sendiri: “Stamp &amp; voucher saya” → Hapus akun saya. Bila ia meminta lewat kontak resmi, hapus dari detail member dengan alasan “permintaan pemilik data”. Nomor dan nama langsung hilang.</>],
    ['Berhenti menerima promo', 'opt out wa', () => <>Di halaman “Stamp &amp; voucher saya”, matikan “Terima info promo via WhatsApp”. Kolom optIn di ekspor akan menjadi False: jangan kirimi promo.</>],
  ]],
  ['Data pribadi', [
    ['Aturan memakai data member', 'uu pdp privasi nomor ekspor csv', () => <ul className="list-disc pl-5 space-y-1">
      <li>Ekspor biasa menyamarkan nomor dan aman untuk analisis.</li>
      <li>Ekspor nomor lengkap hanya untuk Manager, tercatat di audit log. Pakai hanya untuk kirim promo ke member dengan <b>optIn = True</b>, jangan dibagikan lewat grup WA atau email, hapus filenya setelah selesai.</li>
      <li>Jangan menyalin nomor member ke catatan pribadi atau tangkapan layar.</li>
      <li>Klik <b>Keluar</b> setiap selesai memakai komputer bersama. Jangan membagikan PIN.</li>
      <li>Kebijakan Privasi untuk customer ada di <a className="underline font-bold text-deep" href="/privasi" target="_blank" rel="noopener">/privasi</a>.</li>
    </ul>],
  ]],
  ['Akun & hak akses', [
    ['Siapa bisa apa', 'role manager lead area viewer', () => <div className="overflow-x-auto"><table className="text-sm w-full">
      <thead><tr className="text-left border-b border-line"><th className="py-1 pr-3">Role</th><th className="py-1">Bisa</th></tr></thead>
      <tbody>
        <tr className="border-b border-line"><td className="py-1 pr-3 font-bold whitespace-nowrap">Manager</td><td>Semua, termasuk akun admin, reset PIN, job, hapus data uji, ekspor nomor lengkap.</td></tr>
        <tr className="border-b border-line"><td className="py-1 pr-3 font-bold whitespace-nowrap">Marketing Team Leader, CRM Lead</td><td>Operasional: pengaturan program, member, voucher &amp; campaign, nomor crew, ekspor (nomor disamarkan).</td></tr>
        <tr><td className="py-1 pr-3 font-bold whitespace-nowrap">Area</td><td>Melihat gerobak di areanya dan mengisi transaksi harian. Nomor disamarkan, tanpa ekspor.</td></tr>
      </tbody></table></div>],
    ['Yang baru: pembaruan & pengumuman', 'update versi baru lonceng changelog pengumuman notifikasi', () => <>Setelah masuk, pembaruan yang belum kamu baca muncul sekali dalam jendela <b>Yang baru di dashboard</b>. Tekan <b>Buka</b> untuk langsung ke fiturnya, <b>Sudah dibaca</b> untuk menutup semuanya, atau <b>Ingatkan saat masuk berikutnya</b> bila belum sempat. Angka di tombol <b>🔔 Yang baru</b> menunjukkan yang belum dibaca. Isinya disesuaikan dengan role kamu. Manager bisa membuat pengumuman untuk role tertentu atau semua orang di halaman Yang baru.</>],
    ['Riwayat: perubahan data & aktivitas login', 'riwayat audit log aktivitas login gagal masuk csv siapa', () => <>Menu <b>Riwayat</b> mencatat siapa mengubah apa (pengaturan, outlet, voucher, crew, pengumuman), bisa disaring per tanggal, orang, dan kata kunci, lalu diunduh CSV. Manager juga melihat tab <b>Aktivitas login</b>: masuk, gagal masuk, keluar, ganti PIN, dan halaman yang dibuka, lengkap dengan perangkat dan IP, plus rekap per orang. Log aktivitas disimpan 180 hari. Banyak <b>gagal masuk</b> pada satu akun bisa berarti PIN dicoba orang lain: reset PIN akun itu.</>],
    ['Login memakai email', 'login masuk email nama akun', () => <>Admin masuk dengan <b>email</b> yang didaftarkan Manager di Pengaturan → Admin, ditambah PIN. Tiap akun wajib punya email sendiri dan satu email hanya untuk satu akun. Akun lama yang kolom emailnya masih “Belum diisi” sementara tetap bisa masuk dengan nama akun; isi emailnya lewat Edit.</>],
    ['Lupa PIN atau akun terkunci', 'pin lupa terkunci reset', () => <>5 kali PIN salah mengunci akun 15 menit. Manager bisa menekan <b>Reset PIN</b> di Pengaturan → Admin; PIN sementara tampil sekali dan pemilik akun diminta menggantinya.</>],
  ]],
]

const slug = (t) => 'p-' + t.toLowerCase().replace(/[^a-z0-9]+/g, '-')

export default function Panduan({ ctx }) {
  const [q, setQ] = useState('')
  const [copied, setCopied] = useState(false)
  const url = `${location.origin}/panduan-crew`
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase()
    if (!k) return SECTIONS
    return SECTIONS.map(([t, items]) => [t, items.filter(([title, keys]) => (title + ' ' + keys + ' ' + t).toLowerCase().includes(k))]).filter(([, items]) => items.length)
  }, [q])
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_260px] lg:gap-6 lg:items-start">
    <div className="space-y-4 min-w-0">
      <div className="card bg-tint/40 border-brand space-y-2">
        <div className="font-extrabold">Panduan Crew</div>
        <p className="text-sm">Halaman untuk crew gerobak: cara mengajak scan, membaca layar penukaran, aturan, dan jawaban untuk pertanyaan customer. Bisa dibuka di HP tanpa login dan bisa dicetak.</p>
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary min-h-[40px]" href="/panduan-crew" target="_blank" rel="noopener">Buka Panduan Crew</a>
          {ctx.privileged && <a className="btn-ghost min-h-[40px]" href="/demo/crew">Simulasi: lihat sebagai crew</a>}
          <button className="btn-ghost min-h-[40px]" onClick={() => { navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000) }}>{copied ? 'Tautan disalin ✓' : 'Salin tautan untuk dikirim ke crew'}</button>
        </div>
        <div className="text-xs text-charcoal/70 break-all">{url}</div>
      </div>

      <input className="input" placeholder="Cari di panduan admin, mis. GPS, ekspor, ganti HP…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari di panduan" />
      {shown.length === 0 && <div className="card text-sm text-charcoal/70">Tidak ada panduan yang cocok dengan “{q}”.</div>}
      {shown.map(([title, items]) => (
        <section key={title} id={slug(title)} className="scroll-mt-4">
          <h2 className="font-extrabold mb-2">{title}</h2>
          <div className="space-y-2">
            {items.map(([t, , body]) => (
              <details key={t} className="card !py-3" open={!!q.trim() || t === 'Daftar periksa pilot'}>
                <summary className="font-bold text-sm cursor-pointer">{t}</summary>
                <div className="text-sm text-charcoal/80 mt-2">{body(ctx)}</div>
              </details>
            ))}
          </div>
        </section>
      ))}
    </div>
    {/* Laptop: daftar isi menempel di kanan */}
    <aside className="hidden lg:block sticky top-4 card text-sm" aria-label="Daftar isi panduan">
      <div className="font-extrabold mb-2">Daftar isi</div>
      <nav className="flex flex-col gap-1">
        {shown.map(([title, items]) => (
          <a key={title} href={`#${slug(title)}`} className="flex justify-between gap-2 py-1 text-deep font-bold hover:underline" onClick={(e) => { e.preventDefault(); document.getElementById(slug(title))?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>
            <span>{title}</span><span className="text-charcoal/70 font-normal">{items.length}</span>
          </a>
        ))}
        {shown.length === 0 && <span className="text-charcoal/70">Tidak ada hasil.</span>}
      </nav>
    </aside>
    </div>
  )
}
