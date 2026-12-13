"""Riwayat pembaruan sistem. Tambahkan entri BARU DI ATAS dengan id naik setiap kali ada perubahan yang dirilis.
Admin melihat notifikasi di dashboard untuk entri dengan id lebih besar dari yang terakhir ia baca."""

OPS = ["Manager", "Marketing Team Leader", "CRM Lead"]

CHANGELOG: list[dict] = [
    {"id": 23, "date": "2026-12-14", "title": "Log aktivitas & Riwayat", "link": "/admin/riwayat?tab=aktivitas", "roles": ["Manager"], "items": [
        "Menu Riwayat → Aktivitas login: siapa masuk, gagal masuk, keluar, ganti PIN, dan halaman yang dibuka, lengkap dengan perangkat dan IP.",
        "Rekap per orang (terakhir aktif, jumlah masuk, hari aktif, gagal masuk, halaman tersering), filter, dan unduh CSV. Disimpan 180 hari.",
    ]},
    {"id": 22, "date": "2026-12-14", "title": "Yang baru tampil otomatis setelah masuk", "link": "/admin/yang-baru", "items": [
        "Pembaruan yang belum dibaca muncul sekali setelah masuk, dengan tombol Buka, Sudah dibaca, dan Ingatkan saat masuk berikutnya.",
        "Isi disesuaikan dengan role. Manager bisa membuat pengumuman sendiri untuk role tertentu atau semua orang.",
        "Riwayat perubahan data kini punya filter tanggal, orang, dan kata kunci, serta bisa diunduh CSV.",
    ]},
    {"id": 21, "date": "2026-12-14", "title": "Hadiah gabung: langsung dapat hadiah saat scan pertama", "items": [
        "Customer baru langsung dapat potongan atau gratis produk begitu stamp pertamanya masuk; bisa ditukar hari itu di gerobak tempat gabung. Atur di Pengaturan → Hadiah gabung.",
        "Pengaman: satu per HP, nomor crew tidak dapat, kuota tukar per gerobak per hari. Anti-fraud menampilkan member baru, hadiah gabung ditukar, dan rasio member baru per transaksi.",
        "Form gabung, Panduan Crew, dan simulasi crew ikut diperbarui. Voucher Balik Lagi tetap ada untuk kunjungan kedua.",
    ]},
    {"id": 20, "date": "2026-12-14", "title": "Teks di halaman customer dirapikan", "items": [
        "Petunjuk tukar voucher diperbaiki: tekan Tukar di depan crew, lalu tunjukkan layar merahnya.",
        "Pesan error lebih jelas dan seragam (judul mengikuti masalahnya, selalu ada langkah berikutnya); istilah 'gabung' dan 'WhatsApp' dipakai di semua tempat.",
        "Voucher member baru kini bernama 'Potongan Balik Lagi'. Pesan login admin memakai kata 'masuk'.",
    ]},
    {"id": 18, "date": "2026-12-09", "title": "Peringatan 'program resmi' dihapus", "items": [
        "Tidak ada lagi perbandingan dengan program resmi. Yang tersimpan di Pengaturan itulah programnya.",
        "Kalimat 'Program aktif' di Ringkasan dan Pengaturan tetap ada sebagai ringkasan, tanpa peringatan dan tanpa tombol Kembalikan.",
    ]},
    {"id": 17, "date": "2026-12-09", "title": "Jabatan di akun admin", "items": [
        "Akun admin punya kolom Jabatan (mis. Marketing Manager, CRM Supervisor) yang tampil di kanan atas dashboard.",
        "Jabatan hanya label. Hak akses tetap ditentukan kolom Role akses.",
    ]},
    {"id": 16, "date": "2026-12-09", "title": "Login sekarang memakai email", "items": [
        "Halaman login meminta email + PIN. Email wajib diisi dan unik untuk tiap akun admin (Pengaturan → Admin).",
        "Akun yang emailnya masih 'Belum diisi' sementara tetap bisa masuk dengan nama akun. Manager: lengkapi emailnya lewat Edit.",
    ]},
    {"id": 15, "date": "2026-12-09", "title": "Login bisa memakai email", "items": [
        "Selain nama akun, admin bisa masuk dengan email yang terdaftar di akunnya (Pengaturan → Admin).",
        "Pengingat: PIN mudah seperti 123456 ditolak sistem. Lupa PIN? Minta Manager menekan Reset PIN.",
    ]},
    {"id": 14, "date": "2026-12-08", "title": "Tangga hadiah: hadiah berbeda di tiap jumlah stamp", "items": [
        "Pengaturan → Tangga hadiah: atur hadiah di stamp ke-3, ke-5, dan seterusnya (maks. 6 tingkat) dalam satu kartu.",
        "Tiap hadiah bisa diberi pilihan menu; customer memilih satu saat menukar dan pilihannya tampil di layar merah untuk crew.",
        "Kartu member menandai tiap hadiah dengan ikon kado dan menunjukkan hadiah berikutnya.",
    ]},
    {"id": 13, "date": "2026-12-08", "title": "Rapi-rapi tampilan laptop", "items": [
        "Pengaturan: label lebih pendek dengan keterangan di bawah kotak, sehingga kolom sejajar.",
        "Anti-fraud: daftar 'Pengaman yang aktif' dilipat; rekonsiliasi dan peringatan langsung terlihat.",
        "Detail gerobak: heatmap punya label jam dan keterangan warna, tautan QR bisa disalin. Panduan punya daftar isi di kanan.",
    ]},
    {"id": 12, "date": "2026-12-08", "title": "Dashboard lebih nyaman di laptop", "items": [
        "Tombol Esc menutup jendela; baris tabel punya tautan 'Detail' dan bisa dibuka dengan keyboard (Tab lalu Enter).",
        "Jendela detail gerobak dan member lebih lebar; header lebih ringkas sehingga isi halaman lebih banyak terlihat.",
        "Nilai rupiah di form campaign dan laporan omzet memakai titik ribuan.",
    ]},
    {"id": 11, "date": "2026-12-08", "title": "Polesan tampilan dashboard", "items": [
        "Di HP, tombol impor/unduh/ekspor dilipat ke satu menu supaya daftar langsung terlihat.",
        "Teks kecil lebih kontras, ikon header diganti ikon garis, grafik menampilkan nilai puncak dan keterangan saat data masih kosong.",
        "Daftar 'Gerobak terbawah' disembunyikan selama jumlah gerobak masih sedikit.",
    ]},
    {"id": 10, "date": "2026-12-08", "title": "Istilah dan angka di dashboard lebih mudah dibaca", "items": [
        "Kode internal diganti kalimat (mis. 'Ditolak: perlu izin lokasi', 'Terjadwal'); istilah Inggris diganti (Tingkat scan, Kembali dalam 30 hari, Reward ditukar).",
        "Tanggal seragam (8 Des 2026) dan nilai rupiah di form memakai titik ribuan.",
        "Di Pengaturan, bilah Simpan muncul di bawah layar selama ada perubahan yang belum disimpan.",
    ]},
    {"id": 9, "date": "2026-12-08", "title": "Dashboard lebih nyaman di HP", "items": [
        "Tombol Pembaruan, Lihat sebagai customer/crew, dan Keluar kini tombol besar yang mudah ditekan; Keluar dipisah di kanan atas.",
        "Menu yang sedang dibuka selalu terlihat, dengan tanda panah bahwa menu bisa digeser.",
        "Angka voucher tidak lagi bertumpuk; Blokir dan Hapus member dipisah sebagai tindakan berisiko.",
    ]},
    {"id": 8, "date": "2026-12-08", "title": "Layar penukaran memakai warna CRK", "items": [
        "Layar tukar voucher kini merah bata polos dengan tulisan cream (sebelumnya hijau bergaris). Tanda layar hidup: jam berjalan dengan titik berkedip dan hitungan mundur. Voucher yang sudah dipakai tampil pucat (krem) tanpa jam.",
        "Panduan Crew, simulasi crew, dan tent card sudah disesuaikan. Tent card lama yang menyebut 'layar hijau' perlu dicetak ulang, dan crew perlu diberi tahu.",
    ]},
    {"id": 7, "date": "2026-12-08", "title": "Lihat sebagai crew", "items": [
        "Simulasi dari balik gerobak: 7 situasi layar HP customer (hadiah sah, potongan, tangkapan layar, sudah ditukar, gerobak lain, stamp biasa, ditolak lokasi) dengan tindakan yang benar.",
        "Untuk Manager, Marketing Team Leader, dan CRM Lead. Bisa dipakai melatih crew.",
    ]},
    {"id": 6, "date": "2026-12-08", "title": "Notifikasi pembaruan & role Viewer dihapus", "items": [
        "Setiap pembaruan sistem kini muncul sebagai notifikasi di dashboard (ikon lonceng) dan dikirim ke email admin bila email sudah diatur.",
        "Role Viewer dihapus. Akun Viewer lama dinonaktifkan; Manager bisa memberinya role lain di Pengaturan → Admin.",
    ]},
    {"id": 5, "date": "2026-12-08", "title": "Menu Panduan untuk admin dan crew", "items": [
        "Menu Panduan: daftar periksa pilot, rutinitas harian, arti peringatan dan tindakannya.",
        "Panduan Crew di /panduan-crew: bisa dibuka di HP tanpa login dan dicetak.",
    ]},
    {"id": 4, "date": "2026-12-08", "title": "Deteksi GPS palsu", "items": [
        "Perpindahan lokasi yang mustahil ditolak otomatis dan muncul di Anti-fraud.",
        "Member dengan 8 stamp atau lebih dalam 14 hari muncul di Ringkasan untuk ditinjau.",
    ]},
    {"id": 3, "date": "2026-12-08", "title": "Data pribadi (UU PDP)", "items": [
        "Halaman Kebijakan Privasi dan tombol Hapus akun saya untuk customer.",
        "Ekspor member menyamarkan nomor; nomor lengkap hanya Manager dan tercatat di audit log.",
        "Isi kontak permintaan data di Pengaturan → Data pribadi.",
    ]},
    {"id": 2, "date": "2026-12-08", "title": "Scan dari luar gerobak ditolak", "items": [
        "Stamp hanya masuk bila HP customer berada dalam radius gerobak. Pastikan koordinat tiap gerobak benar.",
        "Customer tanpa izin lokasi tetap bisa stamp 1 kali per 7 hari.",
    ]},
    {"id": 1, "date": "2026-12-08", "title": "Keamanan login diperketat", "items": [
        "Login admin mengetik nama akun; PIN baru minimal 6 angka.",
        "Masuk ke akun member dari HP baru wajib nama panggilan yang cocok.",
    ]},
]
# Tautan "Buka" & role tujuan untuk entri lama (kosong = semua role, tanpa tautan)
_META = {
    21: ("/admin/pengaturan", OPS), 18: ("/admin/pengaturan", OPS), 17: ("/admin/pengaturan", ["Manager"]), 16: ("/admin/pengaturan", ["Manager"]),
    14: ("/admin/pengaturan", OPS), 8: ("/admin/panduan", None), 7: ("/demo/crew", OPS), 5: ("/admin/panduan", None),
    4: ("/admin/antifraud", OPS), 3: ("/admin/pengaturan", OPS), 2: ("/admin/outlet", OPS),
}
for _e in CHANGELOG:
    _link, _roles = _META.get(_e["id"], (None, None))
    _e.setdefault("link", _link)
    _e.setdefault("roles", _roles)

LATEST_ID = max(e["id"] for e in CHANGELOG)
