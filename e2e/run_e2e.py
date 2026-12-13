"""End-to-end test Stamp Bojot lewat UI (Playwright + Chrome).

Jalankan backend dulu (mock DB agar bersih):
  USE_MOCK_DB=true ENABLE_SCHEDULER=false MIN_PIN_LENGTH=4 RATE_LIMIT_IP_PER_MIN=100000 RATE_LIMIT_PHONE_PER_MIN=100000 \
    uvicorn app.main:app --port 8000   (dari folder backend, setelah `npm run build` di frontend)
Lalu:  python e2e/run_e2e.py [--base http://localhost:8000] [--chrome /usr/bin/google-chrome] [--shots e2e/shots]
"""
from __future__ import annotations

import argparse
import asyncio
import os
import sys
import time
import uuid

import httpx
from playwright.async_api import async_playwright, expect

RESULTS: list[tuple[str, bool, str]] = []


def record(name: str, ok: bool, note: str = ""):
    RESULTS.append((name, ok, note))
    print(("PASS " if ok else "FAIL ") + name + (f" — {note}" if note else ""))


CURRENT_PAGE = {"admin": None}


async def step(name, coro):
    try:
        await coro
        record(name, True)
    except Exception as e:  # noqa: BLE001
        record(name, False, " | ".join(str(e).splitlines()[:3])[:400])
        pg = CURRENT_PAGE.get("admin")
        if pg is not None:
            try:  # tutup modal/overlay yang mungkin tertinggal agar langkah berikutnya tidak terdampak
                await pg.keyboard.press("Escape")
                await pg.reload()
                await pg.wait_for_load_state()
            except Exception:  # noqa: BLE001
                pass


async def main(base: str, chrome: str, shots: str):
    os.makedirs(shots, exist_ok=True)
    api = httpx.AsyncClient(base_url=base, timeout=20)
    tok = (await api.post("/api/admin/login", json={"name": "Admin", "pin": "1234"})).json()["token"]
    H = {"Authorization": f"Bearer {tok}"}
    seed = await api.post("/api/admin/seed", headers=H)
    outs = seed.json()["outlets"] if seed.status_code == 200 else (await api.get("/api/admin/outlets", headers=H)).json()
    # geofence 2 km: skenario lama berpindah antar-gerobak Braga/Asia Afrika/Alun-alun dengan satu titik GPS
    await api.put("/api/admin/settings", headers=H, json={"minMinutesBetweenStamps": 0, "rewardRedeemAfterDays": 0, "geofenceM": 2000, "privacyContact": "WA 0800-000-000"})

    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=chrome or None, args=["--no-sandbox"])
        errors: list[str] = []

        # ============ ADMIN ============
        actx = await browser.new_context(viewport={"width": 1280, "height": 900})
        ad = await actx.new_page()
        CURRENT_PAGE["admin"] = ad
        ad.set_default_timeout(10000)
        ad.on("pageerror", lambda e: errors.append("admin: " + str(e)))

        async def admin_login(name, pin, keep_popup=False):
            await ad.goto(f"{base}/admin")
            await ad.wait_for_selector("input[name=adminName]")
            await ad.fill("input[name=adminName]", name)
            await ad.fill("input[type=password]", pin)
            await ad.click('button:has-text("Masuk")')
            await ad.wait_for_selector("text=Stamp Bojot · Dashboard")
            if keep_popup:
                return
            # pop-up "Yang baru" muncul sekali setelah masuk; tunda supaya langkah lain tidak terhalang
            try:
                await ad.wait_for_selector('[aria-labelledby="updTitle"]', timeout=2500)
                await ad.click('button:has-text("Ingatkan saat masuk berikutnya")')
                await ad.wait_for_selector('[aria-labelledby="updTitle"]', state="detached")
            except Exception:
                pass

        async def admin_logout():
            await ad.click('button:has-text("Keluar")')
            await ad.wait_for_selector("input[name=adminName]")

        async def t_admin_login():
            await admin_login("Admin", "1234", keep_popup=True)
            dlg = '[aria-labelledby="updTitle"]'
            await ad.wait_for_selector(f"{dlg} >> text=Yang baru di dashboard")
            assert await ad.locator(f'{dlg} >> span:text-is("Baru")').count() == 5      # akun baru: 5 pembaruan terbaru
            await ad.screenshot(path=f"{shots}/a00_yang_baru_popup.png")
            await ad.click(f'{dlg} >> button:has-text("Ingatkan saat masuk berikutnya")')
            await ad.reload()
            await ad.wait_for_selector("text=Member aktif 30 hari")
            await ad.wait_for_timeout(800)
            assert await ad.locator(dlg).count() == 0                        # sesi yang sama: tidak muncul lagi
            await ad.screenshot(path=f"{shots}/a01_ringkasan.png")
        await step("Admin: login Manager & Ringkasan tampil", t_admin_login())

        async def t_settings():
            await ad.click('a:has-text("Pengaturan")')
            await ad.wait_for_selector("text=Program stamp")
            await ad.fill('label:has-text("Kuota penukaran") input', "10")
            await ad.click('button:has-text("Simpan pengaturan")')
            await ad.wait_for_selector("text=Pengaturan tersimpan")
        await step("Admin: ubah & simpan pengaturan", t_settings())

        async def t_users():
            for name, role, pin, area in [("Lead CRM", "CRM Lead", "2222", None), ("Area Bdg", "Area", "3333", "Bandung"), ("Area Dua", "Area", "4444", "Bandung")]:
                await ad.click('button:has-text("+ Admin")')
                await ad.fill('form label:has-text("Nama") >> nth=-1 >> input', name) if False else await ad.locator('label:has-text("Nama") input').last.fill(name)
                await ad.select_option('label:has-text("Role akses") select', role)
                if area:
                    await ad.click(f'form button:has-text("{area}")')
                await ad.fill('label:has-text("PIN awal") input', pin)
                await ad.fill('[data-modal] label:has-text("Email") input', name.lower().replace(" ", ".") + "@contoh.test")
                await ad.click('button:text-is("Simpan")')
                await ad.wait_for_selector("text=User tersimpan")
                await ad.wait_for_timeout(300)
            await expect(ad.locator("text=Lead CRM").first).to_be_visible()
            await ad.screenshot(path=f"{shots}/a02_admins.png", full_page=True)
        await step("Admin: buat akun CRM Lead dan dua akun Area", t_users())

        async def t_outlet_create():
            await ad.click('a:has-text("Outlet & QR")')
            await ad.wait_for_selector("text=BDG-BRG-01")
            await ad.click('button:has-text("+ Outlet")')
            await ad.fill('input[placeholder="BDG-BRG-01"]', "BDG-E2E-01")
            await ad.fill('input[placeholder="Gerobak AA – Braga"]', "Gerobak AA – E2E")
            await ad.fill('input[placeholder="-6.9175"]', "-6.9")
            await ad.fill('input[placeholder="107.6098"]', "107.6")
            await ad.click('button:text-is("Simpan")')
            await ad.wait_for_selector("text=Outlet tersimpan")
            await expect(ad.locator("text=BDG-E2E-01").first).to_be_visible()
        await step("Admin: tambah outlet lewat form", t_outlet_create())

        async def t_outlet_detail_tx():
            await ad.click("text=Gerobak AA – Braga")
            await ad.wait_for_selector("text=Heatmap hari × jam")
            await ad.fill('label:has-text("Transaksi (POS)") input', "70")
            await ad.fill('label:has-text("Hadiah gratis keluar") input', "2")
            await ad.click('button:has-text("Simpan laporan hari ini")')
            await ad.wait_for_selector("text=Transaksi tersimpan")
            await ad.screenshot(path=f"{shots}/a03_outlet_detail.png", full_page=True)
            await ad.click('button:has-text("Tutup")')
        await step("Admin: detail outlet, isi transaksi & hadiah keluar", t_outlet_detail_tx())

        async def t_sticker():
            async with ad.expect_popup() as pop:
                await ad.locator('tr:has-text("BDG-BRG-01") button:has-text("Stiker A6")').click()
            pdf = await pop.value
            await pdf.wait_for_load_state()
            assert pdf.url.startswith("blob:"), pdf.url
        await step("Admin: stiker A6 terbuka (PDF)", t_sticker())

        rotated_old = outs[3]["qrToken"]

        async def t_rotate():
            await ad.click("text=Gerobak AA – Dago")
            await ad.wait_for_selector("text=Ganti QR gerobak ini")
            ad.once("dialog", lambda d: asyncio.ensure_future(d.accept("BDG-DGO-01")))
            await ad.click('button:has-text("Ganti QR gerobak ini")')
            await ad.wait_for_selector("text=QR diganti")
            await ad.keyboard.press("Escape")
            await ad.reload()
            await ad.wait_for_selector("text=BDG-DGO-01")
        await step("Admin: ganti QR dari detail outlet dengan konfirmasi kode", t_rotate())

        async def t_program_banner():
            await ad.click('a:has-text("Ringkasan")')
            await ad.wait_for_selector("text=Program aktif")
            await ad.click('a:has-text("Pengaturan")')
            await ad.wait_for_selector("text=Program aktif")
            await ad.fill('input[aria-label="Jumlah stamp tingkat 1"]', "2")
            await ad.click('button:has-text("Simpan pengaturan")')
            await ad.wait_for_selector("text=Pengaturan tersimpan")
            await ad.wait_for_selector("text=2 stamp = Cimol Bojot kecil gratis")
            assert await ad.locator("text=Berbeda dari program resmi").count() == 0 and await ad.locator('button:has-text("Kembalikan ke program resmi")').count() == 0
            await ad.wait_for_selector("text=Stamp per reward 5 → 2")
            await api.put("/api/admin/settings", headers=H, json={"stampsPerReward": 5})
            # kembalikan nilai uji agar skenario customer di bawah tidak tertahan jeda 20 menit / tukar H+1
            await api.put("/api/admin/settings", headers=H, json={"minMinutesBetweenStamps": 0, "rewardRedeemAfterDays": 0})
        await step("Admin: kalimat Program aktif mengikuti pengaturan, tanpa peringatan program resmi, audit terbaca", t_program_banner())

        async def t_staff():
            await ad.click('a:has-text("Anti-fraud")')
            await ad.wait_for_selector('text="Nomor crew & keluarga"')
            await ad.fill('input[placeholder="08…"]', "0899 0000 111")
            await ad.fill('input[placeholder="BDG-BRG-01"]', "BDG-BRG-01")
            await ad.click('button:text-is("Tambah")')
            await ad.wait_for_selector("text=Nomor crew ditambahkan")
            await expect(ad.locator("text=08990000111").first).to_be_visible()
        await step("Admin: tambah nomor crew", t_staff())

        async def t_campaign():
            await ad.click('a:has-text("Voucher")')
            await ad.wait_for_selector('button:has-text("+ Campaign voucher")')
            await ad.click('button:has-text("+ Campaign voucher")')
            await ad.fill('input[placeholder="BACK-03"]', "E2E-01")
            await ad.fill('input[placeholder="Balik Lagi: potongan 3.000"]', "Voucher E2E: potongan 2.000")
            await ad.click('button:text-is("Terbitkan")')
            await ad.wait_for_selector("text=Campaign E2E-01")
        await step("Admin: terbitkan campaign voucher (segmen semua)", t_campaign())

        async def t_updates():
            await ad.click('button.hbtn:has-text("Yang baru")')
            await ad.wait_for_selector("h1:has-text('Yang baru')")
            await ad.wait_for_selector("text=Log aktivitas & Riwayat")
            # Manager membuat pengumuman untuk CRM Lead
            await ad.fill('label:has-text("Judul") input', "Pilot E2E mulai Senin")
            await ad.fill('label:has-text("Isi") textarea', "Cek stiker QR di tiap gerobak")
            await ad.select_option('label:has-text("Tautan tombol Buka") select', "/admin/outlet")
            await ad.click('form button:has-text("CRM Lead")')
            await ad.click('button:has-text("Terbitkan pengumuman")')
            await ad.wait_for_selector("text=Pengumuman terbit")
            await ad.wait_for_selector("text=Pengumuman aktif")
            await ad.screenshot(path=f"{shots}/a_yang_baru.png", full_page=True)
            await ad.click('button:has-text("Tandai semua sudah dibaca")')
            await ad.wait_for_timeout(600)
            assert await ad.locator('button.hbtn:has-text("Yang baru") span').count() == 0
            # Riwayat: perubahan data (dengan pengumuman) & aktivitas login
            await ad.click('nav a:has-text("Riwayat")')
            await ad.wait_for_selector('text=membuat pengumuman "Pilot E2E mulai Senin"')
            await ad.fill('input[placeholder="mis. voucher, crew, PIN"]', "pengaturan")
            await ad.click('button:has-text("Terapkan")')
            await ad.wait_for_timeout(500)
            await ad.click('button[role=tab]:has-text("Aktivitas login")')
            await ad.wait_for_selector("text=Rekap per orang")
            await ad.wait_for_selector("td >> text=Buka halaman: Yang baru")
            await ad.screenshot(path=f"{shots}/a_riwayat_aktivitas.png", full_page=True)
        await step("Admin: Yang baru, pengumuman, dan Riwayat aktivitas", t_updates())

        async def t_crew_pov():
            await ad.click('a:has-text("Lihat sebagai crew")')
            await ad.wait_for_selector("text=Apa yang crew lakukan?")
            await ad.click('button:has-text("Beri sesuai baris")')
            await ad.wait_for_selector("text=Benar.")
            await ad.screenshot(path=f"{shots}/a_pov_crew_1.png", full_page=True)
            await ad.click('button:has-text("Situasi berikutnya")')
            await ad.click('button:has-text("Situasi berikutnya")') if await ad.locator('button:has-text("Situasi berikutnya")').count() else None
            await ad.click('button:text-is("Tangkapan layar")')
            t1 = await ad.locator('[aria-label="Layar HP customer"]').inner_text()
            await ad.wait_for_timeout(1500)
            assert t1 == await ad.locator('[aria-label="Layar HP customer"]').inner_text()  # layar beku
            await ad.click('button:has-text("Beri sesuai baris")')
            await ad.wait_for_selector("text=Belum tepat.")
            await ad.screenshot(path=f"{shots}/a_pov_crew_2.png", full_page=True)
            await ad.click("text=Kembali ke admin")
            await ad.wait_for_selector("text=Stamp Bojot · Dashboard")
        await step("Admin: Lihat sebagai crew — simulasi layar penukaran sah & tangkapan layar, jawaban dinilai", t_crew_pov())

        async def t_guides():
            await ad.click('a:has-text("Panduan")')
            await ad.wait_for_selector("text=Daftar periksa pilot")
            await ad.fill('input[aria-label="Cari di panduan"]', "gps")
            await ad.wait_for_selector("text=Dua kali atau lebih")
            assert await ad.locator("text=Setiap minggu").count() == 0
            await ad.screenshot(path=f"{shots}/a_panduan_admin.png", full_page=True)
            gp = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            g = await gp.new_page()
            g.on("pageerror", lambda e: errors.append("panduan: " + str(e)))
            await g.goto(f"{base}/panduan-crew")  # tanpa login
            await g.wait_for_selector("text=Lihat layar merah di HP customer")
            await g.click("text=Ganti HP atau stamp-nya hilang")
            await g.wait_for_selector("text=nomor yang sama seperti saat gabung")
            await g.screenshot(path=f"{shots}/g_panduan_crew.png", full_page=True)
            await gp.close()
        await step("Panduan: menu admin dengan pencarian, halaman crew terbuka tanpa login", t_guides())

        # ============ CUSTOMER ============
        cctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                         geolocation={"latitude": -6.9175, "longitude": 107.6098, "accuracy": 20}, permissions=["geolocation"])
        pg = await cctx.new_page()
        pg.on("pageerror", lambda e: errors.append("customer: " + str(e)))
        qr1, qr2, qr3 = outs[0]["qrToken"], outs[1]["qrToken"], outs[2]["qrToken"]

        async def t_register():
            await pg.goto(f"{base}/s/{qr1}")
            await pg.wait_for_selector("#name")
            await pg.fill("#name", "Dina")
            await pg.fill("#phone", "+62 812-3456-7890")
            assert await pg.input_value("#phone") == "081234567890"
            await pg.click('button:has-text("Gabung & ambil hadiah")')
            await pg.wait_for_selector("text=Stamp pertama")
            await expect(pg.locator("text=Potongan Balik Lagi").first).to_be_visible()
            await expect(pg.locator("text=Ini hadiah gabung buat Kakak").first).to_be_visible()
            await expect(pg.locator('div.card:has-text("Potongan gabung") button:has-text("Tukar sekarang di gerobak")')).to_be_enabled()
            await expect(pg.locator("text=Udah dilayani?").first).to_be_visible()
            assert await pg.locator("text=rasanya gimana").count() == 0
            await pg.screenshot(path=f"{shots}/c01_register.png", full_page=True)
        await step("Customer: daftar (nama + nomor 08), stamp 1, hadiah gabung langsung bisa ditukar, voucher Balik Lagi terjadwal, tanpa tanya rasa", t_register())

        async def t_service_today_optional():
            await pg.click('button[aria-label^="Udah dilayani?"][aria-label*="Puas banget"]')
            await pg.wait_for_selector("text=Cepat dilayani")
            await pg.click('button:has-text("Crew ramah")')
            await pg.wait_for_selector("text=Tersimpan, makasih")
        await step("Customer: rating pelayanan hari ini (opsional) tersimpan", t_service_today_optional())

        async def t_already_today():
            await pg.reload()
            await pg.wait_for_selector("text=udah masuk")
        await step("Customer: scan ulang outlet sama → 'stamp hari ini udah masuk'", t_already_today())

        async def t_visit2_review_gate():
            m = (await api.get("/api/admin/members?q=081234567890", headers=H)).json()["items"][0]
            await api.post(f"/api/admin/members/{m['id']}/adjust-stamps", headers=H, json={"delta": 3, "reason": "e2e"})
            await pg.goto(f"{base}/s/{qr2}")
            await pg.wait_for_selector("text=stamp penuh")
            await expect(pg.locator("text=rasanya gimana").first).to_be_visible()
            assert await pg.locator("text=Pelayanan crew di Gerobak AA – Braga").count() == 0, "pelayanan kunjungan 1 sudah dinilai, tidak boleh ditanya lagi"
            btn = pg.locator('button:has-text("Tukar sekarang di gerobak")').first
            assert await btn.is_disabled()
            await pg.screenshot(path=f"{shots}/c02_visit2_gate.png", full_page=True)
            await pg.click('button[aria-label^="Cimol dari"][aria-label*="Kurang (2"]')
            await pg.wait_for_selector("text=Lainnya, tulis sendiri")
            await pg.click('button:has-text("Kurang panas")')
            await pg.click('button:has-text("Lainnya, tulis sendiri")')
            await pg.fill('input[placeholder^="Contoh: cimolnya"]', "agak alot")
            await pg.click('button:has-text("Simpan")')
            await pg.wait_for_timeout(500)
            assert not await btn.is_disabled()
        await step("Customer: kunjungan 2 → stamp ke-5 reward, wajib nilai rasa kunjungan 1 (tag + tulis sendiri), tombol tukar terbuka", t_visit2_review_gate())

        redeem_code = {}

        async def t_redeem_green():
            await pg.locator('button:has-text("Tukar sekarang di gerobak")').first.click()
            await pg.wait_for_selector("text=di depan crew")
            await pg.click('button:text-is("Tukar")')
            await pg.wait_for_selector("text=Voucher ditukar")
            await expect(pg.locator("text=Crew: Berikan Cimol Bojot kecil gratis").first).to_be_visible()
            code = (await pg.locator("div.tracking-\\[0\\.3em\\]").inner_text()).strip()
            assert len(code) == 4, code
            redeem_code["v"] = code
            await pg.screenshot(path=f"{shots}/c03_green.png")
            await pg.click('button:has-text("Selesai")')
        await step("Customer: tukar reward → layar penukaran + instruksi crew + kode 4 huruf", t_redeem_green())

        async def t_me_page():
            await pg.goto(f"{base}/saya")
            await pg.wait_for_selector("text=Hai, Dina")
            await expect(pg.locator("text=rasanya gimana").first).to_be_visible()  # rasa kunjungan 2 tertunda
            await pg.click('button:has-text("Riwayat kunjungan")')
            await expect(pg.locator("text=Ditukar").first).to_be_visible()
            await pg.screenshot(path=f"{shots}/c04_me.png", full_page=True)
        await step("Customer: halaman saya — sapaan nama, rasa tertunda, riwayat voucher ditukar", t_me_page())

        async def t_switch_device():
            ctx2 = await browser.new_context(viewport={"width": 390, "height": 844})
            p2 = await ctx2.new_page()
            await p2.goto(f"{base}/saya")
            await p2.wait_for_selector("#phone")
            await p2.fill("#name", "dina")
            await p2.fill("#phone", "081234567890")
            await p2.click('button:has-text("Lanjutkan")')
            await p2.wait_for_selector("text=Hai, Dina")
            await ctx2.close()
        await step("Customer: HP baru → masuk dengan nomor, akun sama", t_switch_device())

        async def t_staff_scan():
            ctx3 = await browser.new_context(viewport={"width": 390, "height": 844})
            p3 = await ctx3.new_page()
            await p3.goto(f"{base}/s/{qr3}")
            await p3.wait_for_selector("#name")
            await p3.fill("#name", "Crew")
            await p3.fill("#phone", "08990000111")
            await p3.click('button:has-text("Gabung & ambil hadiah")')
            await p3.wait_for_selector("text=terdaftar sebagai crew")
            assert await p3.locator("text=Potongan Balik Lagi").count() == 0
            await ctx3.close()
        await step("Customer (crew): stamp tercatat tanpa voucher", t_staff_scan())

        async def t_rotated_qr():
            ctx4 = await browser.new_context(viewport={"width": 390, "height": 844})
            p4 = await ctx4.new_page()
            await p4.goto(f"{base}/s/{rotated_old}")
            await p4.wait_for_selector("text=sudah diganti")
            await ctx4.close()
        await step("Customer: QR lama setelah 'Ganti QR' → pesan stiker baru", t_rotated_qr())

        # ============ ADMIN: verifikasi data customer & role ============
        async def t_admin_sees_data():
            await ad.click('a:has-text("Member")')
            await ad.fill('input[placeholder="0812… atau nama"]', "0812")
            await ad.wait_for_selector("text=081234567890")
            await ad.click("text=081234567890")
            await ad.wait_for_selector("text=Alasan tindakan")
            await expect(ad.locator("text=Cimol Bojot kecil gratis").first).to_be_visible()
            await ad.fill('label:has-text("Alasan tindakan") input', "e2e kompensasi")
            await ad.click('button:has-text("Voucher manual")')
            await ad.wait_for_selector("text=Voucher manual untuk")
            await ad.click('button:text-is("Terbitkan")')
            await ad.wait_for_selector("text=Tersimpan")
            await ad.screenshot(path=f"{shots}/a04_member_detail.png", full_page=True)
            await ad.click('button:has-text("Tutup")')
            await ad.click('a:has-text("Rating")')
            await ad.wait_for_selector("text=Pelayanan crew")
            await expect(ad.locator("text=agak alot").first).to_be_visible()
            await ad.click('a:has-text("Anti-fraud")')
            await ad.wait_for_selector("text=Rekonsiliasi hadiah")
            await expect(ad.locator("text=Hadiah keluar > voucher").first).to_be_visible()
            await ad.screenshot(path=f"{shots}/a05_antifraud.png", full_page=True)
        await step("Admin: data customer tampil (member, voucher manual, catatan rasa, rekonsiliasi selisih)", t_admin_sees_data())

        async def t_preview():
            before = (await api.get("/api/admin/summary", headers=H)).json()["kpi"]
            await ad.click('a:has-text("Lihat sebagai customer")')
            await ad.wait_for_selector("text=Pratinjau · data dummy")
            await ad.wait_for_selector("#name")
            await ad.fill("#name", "Tes"); await ad.fill("#phone", "081200009999")
            await ad.click('button:has-text("Gabung & ambil hadiah")')
            await ad.wait_for_selector("text=Stamp pertama")
            await ad.click('button:has-text("Stamp penuh")')
            await ad.wait_for_selector("text=stamp penuh!")
            await ad.click('button[aria-label^="Cimol dari"][aria-label*="Puas banget"]')
            await ad.locator('button:has-text("Tukar sekarang di gerobak")').first.click()
            await ad.click('button:text-is("Tukar")')
            await ad.wait_for_selector("text=Voucher ditukar")
            await ad.click('button:has-text("Selesai")')
            await ad.click('button:has-text("Halaman saya")')
            await ad.wait_for_selector("text=SB-DEMO01")
            await ad.screenshot(path=f"{shots}/a06_preview.png")
            await ad.click('a:has-text("Kembali ke admin")')
            await ad.wait_for_selector("text=Stamp Bojot · Dashboard")
            after = (await api.get("/api/admin/summary", headers=H)).json()["kpi"]
            assert before["stamps"] == after["stamps"] and before["newMembers"] == after["newMembers"], "pratinjau tidak boleh menulis data"
            n = (await api.get("/api/admin/members?q=081200009999", headers=H)).json()["total"]
            assert n == 0
        await step("Admin: Lihat sebagai customer (data dummy) — daftar, reward, layar penukaran, halaman saya; tidak ada data tertulis", t_preview())

        async def t_viewer_role():
            await admin_logout()
            await admin_login("Area Dua", "4444")
            await ad.click('a:has-text("Member")')
            await ad.wait_for_selector("text=****")
            assert await ad.locator('button:has-text("Ekspor CSV")').count() == 0
            assert await ad.locator('a:has-text("Lihat sebagai crew")').count() == 0
            await ad.click('a:has-text("Pengaturan")')
            await ad.wait_for_selector("text=Ganti PIN saya")
            assert await ad.locator("text=Program stamp").count() == 0
        await step("Admin (Area): nomor dimasker, tanpa ekspor, Pengaturan hanya Ganti PIN saya", t_viewer_role())

        async def t_reset_pin():
            await admin_logout()
            await admin_login("Admin", "1234")
            await ad.click('a:has-text("Pengaturan")')
            await ad.wait_for_selector("text=Program stamp")
            ad.once("dialog", lambda d: asyncio.ensure_future(d.accept()))
            await ad.locator('tr:has-text("Area Dua") button:has-text("Reset PIN")').click()
            await ad.wait_for_selector("text=PIN sementara untuk Area Dua")
            pin = (await ad.locator("div.tracking-\\[0\\.3em\\]").inner_text()).strip()
            assert len(pin) == 6, pin
            await ad.click('button:has-text("Selesai")')
            await admin_logout()
            await admin_login("Area Dua", pin)
            await ad.wait_for_selector("text=PIN sementara")
            await ad.click('a:has-text("Pengaturan")')
            await ad.fill('label:has-text("PIN lama") input', pin)
            await ad.fill('label:has-text("PIN baru") input', "7777")
            await ad.click('button:has-text("Simpan PIN baru")')
            await ad.wait_for_selector("text=PIN kamu diganti")
        await step("Admin: Manager reset PIN akun Area → login PIN sementara → ganti PIN sendiri", t_reset_pin())

        # ============ LOKASI & PRIVASI ============
        JKT, BRAGA, DAGO = ({"latitude": -6.2, "longitude": 106.8166, "accuracy": 20}, {"latitude": -6.9175, "longitude": 107.6098, "accuracy": 20}, {"latitude": -6.8853, "longitude": 107.6134, "accuracy": 20})
        lctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, geolocation=JKT, permissions=["geolocation"])
        lp = await lctx.new_page()
        lp.on("pageerror", lambda e: errors.append("lokasi: " + str(e)))

        async def t_far_register():
            await lp.goto(f"{base}/s/{outs[0]['qrToken']}")
            await lp.wait_for_selector("#name")
            await expect(lp.locator("text=Kebijakan Privasi").first).to_be_visible()
            await lp.fill("#name", "Rani")
            await lp.fill("#phone", "081200009999")
            await lp.click('button:has-text("Gabung & ambil hadiah")')
            await lp.wait_for_selector("text=Stamp cuma bisa diambil di gerobak")
            await lp.screenshot(path=f"{shots}/l01_daftar_dari_jauh.png", full_page=True)
            await lctx.set_geolocation(BRAGA)
            await lp.click('button:has-text("Gabung & ambil hadiah")')
            await lp.wait_for_selector("text=Stamp pertama")
        await step("Lokasi: daftar dari Jakarta ditolak, di gerobak berhasil", t_far_register())

        async def t_far_member():
            fresh = (await api.get("/api/admin/outlets", headers=H)).json()  # QR Dago sudah diganti di skenario admin
            dago = next(o for o in fresh if o["code"] == "BDG-DGO-01")
            await lp.goto(f"{base}/s/{dago['qrToken']}")  # QR Dago di-scan dari Braga (±3,6 km)
            await lp.wait_for_selector("text=Stamp cuma bisa diambil di gerobak")
            await expect(lp.locator('button:has-text("Cek lokasi lagi")')).to_be_visible()
            await lp.screenshot(path=f"{shots}/l02_scan_dari_jauh.png", full_page=True)
            await lctx.set_geolocation(DAGO)
            await lp.click('button:has-text("Cek lokasi lagi")')
            await lp.wait_for_selector("text=Stamp ke-2 dapet")
        await step("Lokasi: member scan QR dari jauh ditolak, cek lokasi lagi di gerobak → stamp masuk", t_far_member())

        async def t_no_location():
            nctx = await browser.new_context(viewport={"width": 390, "height": 844})  # izin lokasi tidak diberikan
            np_ = await nctx.new_page()
            await np_.goto(f"{base}/s/{outs[0]['qrToken']}")
            await np_.fill("#name", "Tono")
            await np_.fill("#phone", "081200008888")
            await np_.click('button:has-text("Gabung & ambil hadiah")')
            await np_.wait_for_selector("text=Stamp pertama", timeout=15000)  # kuota tanpa lokasi: 1
            await np_.goto(f"{base}/s/{outs[1]['qrToken']}")
            await np_.wait_for_selector("text=izinkan lokasi dulu")
            await expect(np_.locator('button:has-text("Izinkan lokasi & ambil stamp")')).to_be_visible()
            await np_.screenshot(path=f"{shots}/l03_perlu_lokasi.png", full_page=True)
            await nctx.close()
        await step("Lokasi: tanpa izin lokasi, stamp ke-2 dalam 7 hari minta lokasi", t_no_location())

        async def t_privacy_page():
            await lp.goto(f"{base}/privasi")
            await lp.wait_for_selector("text=Data yang kami simpan")
            await expect(lp.locator("text=WA 0800-000-000")).to_be_visible()
            await lp.screenshot(path=f"{shots}/l04_privasi.png", full_page=True)
        await step("Privasi: halaman Kebijakan Privasi tampil dengan kontak", t_privacy_page())

        async def t_delete_account():
            await lp.goto(f"{base}/saya")
            await lp.wait_for_selector("text=Hai, Rani!")
            await lp.click('button:has-text("Hapus akun saya")')
            await lp.wait_for_selector("text=Hapus akun Stamp Bojot?")
            await lp.screenshot(path=f"{shots}/l05_hapus_akun.png")
            await lp.click('button:has-text("Ya, hapus akun")')
            await lp.wait_for_selector("text=Akun Kakak sudah dihapus")
            await lp.goto(f"{base}/saya")
            await lp.wait_for_selector("#phone")  # perangkat sudah tidak dikenal
            r = await api.get("/api/admin/members?q=081200009999", headers=H)
            assert r.json()["total"] == 0
        await step("Privasi: customer hapus akun sendiri, data hilang dari dashboard", t_delete_account())
        await lctx.close()

        async def t_export_buttons():
            r = await api.get("/api/admin/export/members.csv", headers=H)
            assert "****" in r.text and "081234567890" not in r.text
            r = await api.get("/api/admin/export/members.csv?full=1", headers=H)
            assert "081234567890" in r.text
        await step("Privasi: ekspor member default disamarkan, nomor lengkap hanya bila diminta Manager", t_export_buttons())

        # ============ TANGGA HADIAH ============
        async def t_tiers():
            r = await api.put("/api/admin/settings", headers=H, json={"feedbackRequired": False, "rewardRedeemAfterDays": 0, "minMinutesBetweenStamps": 0, "rewardTiers": [
                {"stamps": 2, "title": "Topping gratis", "options": ["Keju", "Balado", "Pedas"], "valueRp": 2000},
                {"stamps": 5, "title": "Cimol Bojot kecil gratis", "options": [], "valueRp": 6000}]})
            assert r.status_code == 200, r.text
            fresh = (await api.get("/api/admin/outlets", headers=H)).json()
            qa = next(o for o in fresh if o["code"] == "BDG-BRG-01")["qrToken"]; qb = next(o for o in fresh if o["code"] == "BDG-BRG-02")["qrToken"]
            tctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, geolocation={"latitude": -6.9175, "longitude": 107.6098, "accuracy": 20}, permissions=["geolocation"])
            tp = await tctx.new_page()
            tp.on("pageerror", lambda e: errors.append("tangga: " + str(e)))
            await tp.goto(f"{base}/s/{qa}")
            await tp.wait_for_selector("text=2 stamp = Topping gratis · 5 stamp = Cimol Bojot kecil gratis")
            await tp.fill("#name", "Lala"); await tp.fill("#phone", "081200005555")
            await tp.click('button:has-text("Gabung & ambil hadiah")')
            await tp.wait_for_selector("text=Stamp pertama")
            await expect(tp.locator("text=1 stamp lagi").first).to_be_visible()
            await tp.screenshot(path=f"{shots}/t01_kartu_tangga.png", full_page=True)
            await tp.goto(f"{base}/s/{qb}")
            await tp.wait_for_selector("text=Stamp ke-2 masuk! Kakak dapet Topping gratis.")
            await expect(tp.locator("text=Bebas pilih satu").first).to_be_visible()
            await tp.screenshot(path=f"{shots}/t02_hadiah_tingkat.png", full_page=True)
            await tp.locator('div.card:has-text("Topping gratis") button:has-text("Tukar sekarang di gerobak")').click()
            await tp.wait_for_selector("text=Mau yang mana, Kak?")
            assert await tp.locator('button:text-is("Tukar")').is_disabled()
            await tp.click('button[role=radio]:has-text("Balado")')
            await tp.screenshot(path=f"{shots}/t03_pilih_menu.png")
            await tp.click('button:text-is("Tukar")')
            await tp.wait_for_selector("text=Crew: Berikan Balado")
            await tp.screenshot(path=f"{shots}/t04_layar_tukar_pilihan.png")
            await tctx.close()
            r = await api.put("/api/admin/settings", headers=H, json={"rewardTiers": [{"stamps": 5, "title": "Cimol Bojot kecil gratis", "valueRp": 6000}]})
            assert len(r.json()["rewardTiers"]) == 1
        await step("Tangga hadiah: hadiah di stamp ke-2 dengan pilihan menu, pilihan tampil untuk crew", t_tiers())

        async def t_area_role():
            await admin_logout()
            await admin_login("Area Bdg", "3333")
            await ad.click('a:has-text("Outlet & QR")')
            await ad.wait_for_selector("text=BDG-BRG-01")
            assert await ad.locator("text=JKT-MGD-01").count() == 0, "outlet Depok tidak boleh terlihat"
        await step("Admin (Area Bandung): hanya outlet Bandung", t_area_role())

        async def t_lead_role():
            await admin_logout()
            await admin_login("Lead CRM", "2222")
            await ad.click('a:has-text("Pengaturan")')
            await ad.wait_for_selector("text=Program stamp")
            assert await ad.locator('button:has-text("+ Admin")').count() == 0
            await expect(ad.locator("text=Hanya Manager yang bisa").first).to_be_visible()
        await step("Admin (CRM Lead): pengaturan bisa, kelola admin tidak", t_lead_role())

        async def t_pin_lock():
            await admin_logout()
            for _ in range(5):
                await ad.fill("input[name=adminName]", "Area Bdg")
                await ad.fill("input[type=password]", "0000")
                await ad.click('button:has-text("Masuk")')
                await ad.wait_for_timeout(250)
            await expect(ad.locator("text=terkunci").first).to_be_visible()
        await step("Admin: 5× PIN salah → akun terkunci", t_pin_lock())

        await browser.close()
        if errors:
            record("Tidak ada error JavaScript di browser", False, "; ".join(errors)[:200])
        else:
            record("Tidak ada error JavaScript di browser", True)

    passed = sum(1 for _, ok, _ in RESULTS if ok)
    print(f"\n{passed}/{len(RESULTS)} skenario lulus")
    return passed == len(RESULTS)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:8000")
    ap.add_argument("--chrome", default=os.environ.get("CHROME_PATH", "/usr/bin/google-chrome"))
    ap.add_argument("--shots", default="e2e/shots")
    a = ap.parse_args()
    ok = asyncio.run(main(a.base, a.chrome if os.path.exists(a.chrome) else "", a.shots))
    sys.exit(0 if ok else 1)
