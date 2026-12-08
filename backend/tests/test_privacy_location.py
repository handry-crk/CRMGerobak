"""Aturan lokasi (scan jarak jauh) dan UU PDP (hapus akun, ekspor, retensi)."""
import pytest

from app import db as dbmod
from app.utils import add_days, today_wib

pytestmark = pytest.mark.asyncio
BRAGA = {"lat": -6.9175, "lng": 107.6098, "acc": 15}
JAUH = {"lat": -6.2000, "lng": 106.8166, "acc": 15}  # Jakarta


async def setup(client, admin, **settings):
    r = await client.post("/api/admin/seed", headers=admin)
    await client.put("/api/admin/settings", headers=admin, json={"geofenceMode": "tolak", "minMinutesBetweenStamps": 0, **settings})
    return r.json()["outlets"]


async def stamp(client, token, n=[0], **kw):
    n[0] += 1
    return await client.post("/api/stamp", json={"qrToken": token, "requestId": f"req-loc-{n[0]:04d}", **kw})


async def next_day(member_id):
    """Geser semua stamp member mundur sehari supaya bisa stamp lagi di gerobak yang sama."""
    db = dbmod.get_db()
    async for s in db.stamps.find({"memberId": member_id}):
        await db.stamps.update_one({"_id": s["_id"]}, {"$set": {"day": add_days(s["day"], -1), "at": s["at"].replace("T", "T")}})
    await db.stamp_locks.delete_many({})


async def test_daftar_dari_jauh_ditolak_tanpa_membuat_akun(client, admin):
    o = await setup(client, admin)
    r = await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **JAUH)
    assert r.status_code == 403 and r.json()["detail"]["code"] == "jauh"
    assert await dbmod.get_db().members.count_documents({}) == 0


async def test_member_scan_dari_jauh_tidak_dapat_stamp_lalu_berhasil_di_gerobak(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    assert res["granted"] and res["outlet"]["locationCheck"]
    await next_day(res["member"]["id"])
    far = (await stamp(client, o[0]["qrToken"], deviceToken=res["deviceToken"], **JAUH)).json()
    assert not far["granted"] and far["reason"] == "jauh" and far["stampsActive"] == 1
    # beberapa jam kemudian benar-benar mampir (perjalanan Jakarta–Bandung yang wajar)
    await dbmod.get_db().stamps.update_one({"_id": far["stampId"]}, {"$set": {"at": "2026-01-01T00:00:00Z"}})
    ok = (await stamp(client, o[0]["qrToken"], deviceToken=res["deviceToken"], **BRAGA)).json()
    assert ok["granted"] and ok["stampsActive"] == 2


async def test_akurasi_gps_buruk_tidak_menolak_customer_di_gerobak(client, admin):
    o = await setup(client, admin)
    # ±700 m dari gerobak tapi akurasi GPS 800 m → masih diterima; akurasi tidak bisa menutupi jarak antarkota
    r = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", lat=-6.9238, lng=107.6098, acc=800)).json()
    assert r["granted"]
    r2 = await stamp(client, o[0]["qrToken"], phone="081234567891", name="Rani", lat=-6.2, lng=106.8166, acc=99999)
    assert r2.status_code == 403


async def test_tanpa_lokasi_dibatasi_per_7_hari(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina")).json()
    assert res["granted"]  # stamp pertama tanpa lokasi diterima (kuota 1)
    await next_day(res["member"]["id"])
    r2 = (await stamp(client, o[0]["qrToken"], deviceToken=res["deviceToken"])).json()
    assert not r2["granted"] and r2["reason"] == "need_location"
    r3 = (await stamp(client, o[0]["qrToken"], deviceToken=res["deviceToken"], **BRAGA)).json()
    assert r3["granted"]  # setelah mengizinkan lokasi langsung masuk
    # 7 hari kemudian kuota tanpa lokasi pulih
    for _ in range(7):
        await next_day(res["member"]["id"])
    assert (await stamp(client, o[0]["qrToken"], deviceToken=res["deviceToken"])).json()["granted"]


async def test_mode_tandai_tetap_memberi_stamp(client, admin):
    o = await setup(client, admin, geofenceMode="tandai")
    r = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **JAUH)).json()
    assert r["granted"]
    s = await dbmod.get_db().stamps.find_one({})
    assert "jauh" in s["flags"]


async def test_outlet_tanpa_koordinat_tidak_dicek(client, admin):
    o = await setup(client, admin)
    await dbmod.get_db().outlets.update_one({"_id": o[0]["id"]}, {"$set": {"lat": None, "lng": None}})
    for i in range(2):
        r = (await stamp(client, o[0]["qrToken"], phone=f"08123456780{i}", name="Dina", **JAUH)).json()
        assert r["granted"] and not r["outlet"]["locationCheck"]


async def test_hapus_akun_sendiri(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    h = {"X-Device-Token": res["deviceToken"]}
    assert (await client.post("/api/me/delete", headers=h, json={"confirm": False})).status_code == 422
    assert (await client.post("/api/me/delete", headers=h, json={"confirm": True})).status_code == 200
    assert (await client.get("/api/me", headers=h)).status_code == 401
    db = dbmod.get_db()
    m = await db.members.find_one({})
    assert m["name"] is None and "0812" not in m["phone"] and m["deviceTokens"] == [] and m["deletedAt"]
    assert await db.vouchers.count_documents({"status": {"$in": ["active", "scheduled"]}}) == 0
    assert (await db.stamps.find_one({}))["ip"] is None
    assert "081234567890" not in str([d async for d in db.erased_phones.find({})])  # hanya hash
    lst = (await client.get("/api/admin/members", headers=admin)).json()
    assert lst["total"] == 0
    # daftar lagi dengan nomor yang sama: akun baru, tanpa voucher sambutan kedua
    again = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    assert again["isNewMember"] and again["welcomeVoucher"] is None and again["stampsActive"] == 1


async def test_akun_diblokir_tetap_diblokir_setelah_hapus_dan_daftar_lagi(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    await client.post(f"/api/admin/members/{res['member']['id']}/block", headers=admin, json={"reason": "uji coba"})
    await client.post("/api/me/delete", headers={"X-Device-Token": res["deviceToken"]}, json={"confirm": True})
    again = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    assert not again["granted"] and again["reason"] == "blocked"


async def test_ekspor_member_disamarkan_kecuali_manager_minta_lengkap(client, admin):
    o = await setup(client, admin)
    await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)
    r = await client.get("/api/admin/export/members.csv", headers=admin)
    assert "081234567890" not in r.text and "0812****890" in r.text
    r = await client.get("/api/admin/export/members.csv?full=1", headers=admin)
    assert "081234567890" in r.text and "RAHASIA" in r.headers["content-disposition"]
    await client.post("/api/admin/users", headers=admin, json={"name": "Lead", "role": "CRM Lead", "pin": "5731"})
    lead = (await client.post("/api/admin/login", json={"name": "Lead", "pin": "5731"})).json()
    hl = {"Authorization": f"Bearer {lead['token']}"}
    assert (await client.get("/api/admin/export/members.csv?full=1", headers=hl)).status_code == 403
    assert "081234567890" not in (await client.get("/api/admin/export/members.csv", headers=hl)).text


async def test_retensi_menghapus_akun_lama_dan_ip(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    (await stamp(client, o[0]["qrToken"], phone="081234567891", name="Rani", **BRAGA)).json()
    db = dbmod.get_db()
    await db.members.update_one({"_id": res["member"]["id"]}, {"$set": {"lastVisitAt": "2024-01-01T00:00:00Z"}})
    await db.stamps.update_many({}, {"$set": {"day": add_days(today_wib(), -120)}})
    out = (await client.post("/api/admin/jobs/retention/run", headers=admin)).json()
    assert out["inactiveErased"] == 1 and out["ipCleared"] >= 1
    assert await db.members.count_documents({"deletedAt": {"$exists": True}}) == 1


async def test_info_privasi_publik(client, admin):
    await setup(client, admin, privacyContact="WA 0800-000-000")
    p = (await client.get("/api/privacy")).json()
    assert p["contact"] == "WA 0800-000-000" and p["retentionMonths"] == 24 and p["locationCheck"] is True


async def test_gps_palsu_ditolak_dari_jauh_lalu_tiba_tiba_di_gerobak(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    await next_day(res["member"]["id"])
    dev = res["deviceToken"]
    assert (await stamp(client, o[0]["qrToken"], deviceToken=dev, **JAUH)).json()["reason"] == "jauh"
    spoof = (await stamp(client, o[0]["qrToken"], deviceToken=dev, **BRAGA)).json()  # beberapa detik kemudian "di Braga"
    assert not spoof["granted"] and spoof["reason"] == "lokasi_tidak_wajar" and spoof["stampsActive"] == 1
    db = dbmod.get_db()
    assert await db.alerts.count_documents({"type": "gps_curiga"}) == 1
    summ = (await client.get("/api/admin/summary", headers=admin)).json()
    assert any(f["gps7d"] >= 1 for f in summ["flagged"])


async def test_gps_meleset_lalu_dikoreksi_tetap_diterima(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    await next_day(res["member"]["id"])
    # pembacaan pertama meleset 2,5 km (ditolak), "Cek lokasi lagi" memberi posisi benar → bukan kecurigaan
    assert (await stamp(client, o[0]["qrToken"], deviceToken=res["deviceToken"], lat=-6.9400, lng=107.6098, acc=30)).json()["reason"] == "jauh"
    assert (await stamp(client, o[0]["qrToken"], deviceToken=res["deviceToken"], **BRAGA)).json()["granted"]


async def test_dua_gerobak_beda_kota_dalam_hitungan_menit_ditolak(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    depok = next(x for x in o if x["code"] == "JKT-MGD-01")
    r = (await stamp(client, depok["qrToken"], deviceToken=res["deviceToken"], lat=-6.3860, lng=106.8290, acc=15)).json()
    assert not r["granted"] and r["reason"] == "lokasi_tidak_wajar"
    # pindah gerobak dalam kota yang sama tetap wajar
    r2 = (await stamp(client, o[1]["qrToken"], deviceToken=res["deviceToken"], lat=-6.9218, lng=107.6070, acc=15)).json()
    assert r2["granted"]


async def test_koordinat_tanpa_akurasi_tidak_dipercaya(client, admin):
    o = await setup(client, admin, noLocationStampsPer7d=0)
    r = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", lat=-6.9175, lng=107.6098)).json()
    assert not r["granted"] and r["reason"] == "need_location"


async def test_member_sangat_sering_muncul_untuk_ditinjau(client, admin):
    o = await setup(client, admin)
    res = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina", **BRAGA)).json()
    db = dbmod.get_db()
    s = await db.stamps.find_one({})
    for i in range(1, 9):
        await db.stamps.insert_one({**s, "_id": f"stp_x{i}", "day": add_days(today_wib(), -i), "requestId": f"x{i}"})
    summ = (await client.get("/api/admin/summary", headers=admin)).json()
    assert any(f["stamps14d"] >= 8 for f in summ["flagged"])
