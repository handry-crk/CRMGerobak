"""Hadiah gabung: terbit di stamp pertama, langsung bisa ditukar, hari itu di gerobak tempat gabung."""
import pytest

from app import db as dbmod
from app.utils import add_days, today_wib

pytestmark = pytest.mark.asyncio
BRAGA = {"lat": -6.9175, "lng": 107.6098, "acc": 15}
JAUH = {"lat": -6.2000, "lng": 106.8166, "acc": 15}


async def setup(client, admin, **jg):
    o = (await client.post("/api/admin/seed", headers=admin)).json()["outlets"]
    body = {"minMinutesBetweenStamps": 0, "feedbackRequired": True}
    if jg:
        body["joinGift"] = jg
    r = await client.put("/api/admin/settings", headers=admin, json=body)
    assert r.status_code == 200, r.text
    return o, r.json()


async def stamp(client, token, n=[0], **kw):
    n[0] += 1
    return await client.post("/api/stamp", json={"qrToken": token, "requestId": f"req-join-{n[0]:04d}", **kw})


async def redeem(client, dev, vid, qr, **kw):
    return await client.post(f"/api/voucher/{vid}/redeem", headers={"X-Device-Token": dev}, json={"qrToken": qr, **kw})


async def test_member_baru_langsung_dapat_dan_bisa_tukar_potongan(client, admin):
    o, s = await setup(client, admin)
    assert s["joinGift"]["enabled"] and "Hadiah gabung potongan Rp3.000 (min. belanja Rp15.000)" in s["_program"]["text"]
    pub = (await client.get(f"/api/outlet/{o[0]['qrToken']}")).json()
    assert pub["joinGift"]["label"] == "potongan Rp3.000 (min. belanja Rp15.000)"
    r = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina")).json()
    g = r["joinGift"]
    assert r["headline"] == "Stamp pertama masuk! Ini hadiah gabung buat Kakak."
    assert g["type"] == "gabung" and g["status"] == "active" and g["validTo"] == today_wib() and g["isDiscount"]
    assert g["description"] == f"Min. belanja Rp15.000 · hari ini saja di {o[0]['name']}"
    ok = await redeem(client, r["deviceToken"], g["id"], o[0]["qrToken"])  # tidak perlu penilaian: belum ada kunjungan sebelumnya
    assert ok.status_code == 200 and ok.json()["crewInstruction"] == "Kurangi total belanja Rp3.000 (min. belanja Rp15.000)"
    # Voucher Balik Lagi tetap terbit terjadwal
    assert any(v["type"] == "balik_lagi" and v["status"] == "scheduled" for v in r["vouchers"])


async def test_produk_gratis_dengan_pilihan_menu(client, admin):
    o, _ = await setup(client, admin, enabled=True, kind="product", title="Es teh gratis", options="Manis, Tawar", valueRp=4000, minSpendRp=15000)
    r = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina")).json()
    g = r["joinGift"]
    assert g["options"] == ["Manis", "Tawar"] and g["minSpendRp"] == 0 and not g["isDiscount"]
    assert (await redeem(client, r["deviceToken"], g["id"], o[0]["qrToken"])).json()["detail"]["code"] == "need_choice"
    ok = await redeem(client, r["deviceToken"], g["id"], o[0]["qrToken"], choice="Tawar")
    assert ok.status_code == 200 and ok.json()["crewInstruction"] == "Berikan Tawar"


async def test_hanya_di_gerobak_tempat_gabung_dan_hari_itu(client, admin):
    o, _ = await setup(client, admin)
    r = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina")).json()
    dev, gid = r["deviceToken"], r["joinGift"]["id"]
    await stamp(client, o[1]["qrToken"], deviceToken=dev)
    bad = await redeem(client, dev, gid, o[1]["qrToken"])
    assert bad.status_code == 409 and bad.json()["detail"]["code"] == "wrong_outlet" and o[0]["name"] in bad.json()["detail"]["message"]
    db = dbmod.get_db()
    await db.vouchers.update_one({"_id": gid}, {"$set": {"validFrom": add_days(today_wib(), -1), "validTo": add_days(today_wib(), -1)}})
    assert (await redeem(client, dev, gid, o[0]["qrToken"])).json()["detail"]["code"] == "expired"
    me = (await client.get("/api/me", headers={"X-Device-Token": dev})).json()
    assert next(v for v in me["vouchers"] if v["id"] == gid)["status"] == "expired"


async def test_satu_hadiah_per_hp(client, admin):
    o, _ = await setup(client, admin)
    r = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina")).json()
    # HP yang sama mendaftarkan nomor lain → stamp masuk, tanpa hadiah gabung kedua
    r2 = (await stamp(client, o[0]["qrToken"], phone="081234567891", name="Rani", deviceToken=r["deviceToken"])).json()
    assert r2["isNewMember"] and r2["granted"] and r2["joinGift"] is None and r2["headline"].startswith("Stamp pertama dapet")
    # HP lain tetap dapat
    r3 = (await stamp(client, o[0]["qrToken"], phone="081234567892", name="Tono")).json()
    assert r3["joinGift"]


async def test_crew_dan_stamp_ditolak_tidak_dapat(client, admin):
    o, _ = await setup(client, admin)
    await client.post("/api/admin/staff", headers=admin, json={"phone": "08990000111", "name": "Crew"})
    r = (await stamp(client, o[0]["qrToken"], phone="08990000111", name="Crew")).json()
    assert r["granted"] and r["joinGift"] is None
    await client.put("/api/admin/settings", headers=admin, json={"geofenceMode": "tolak"})
    far = await stamp(client, o[0]["qrToken"], phone="081234567893", name="Jauh", **JAUH)
    assert far.status_code == 403
    assert await dbmod.get_db().vouchers.count_documents({"type": "gabung"}) == 0


async def test_kuota_hadiah_gabung_terpisah_dan_rekonsiliasi(client, admin):
    o, _ = await setup(client, admin, enabled=True, kind="discount", valueRp=3000, minSpendRp=15000, perOutletPerDay=1)
    await client.put("/api/admin/settings", headers=admin, json={"maxRedemptionsPerOutletPerDay": 1})
    a = (await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina")).json()
    b = (await stamp(client, o[0]["qrToken"], phone="081234567891", name="Rani")).json()
    assert (await redeem(client, a["deviceToken"], a["joinGift"]["id"], o[0]["qrToken"])).status_code == 200
    full = await redeem(client, b["deviceToken"], b["joinGift"]["id"], o[0]["qrToken"])
    assert full.status_code == 409 and full.json()["detail"]["code"] == "join_quota"
    assert full.json()["detail"]["message"] == "Hadiah gabung di gerobak ini hari ini sudah habis, Kak. Stamp Kakak tetap masuk."
    # kuota hadiah stamp tidak termakan oleh hadiah gabung
    db = dbmod.get_db()
    used_normal = await db.vouchers.count_documents({"status": "used", "type": {"$ne": "gabung"}})
    assert used_normal == 0
    await client.post(f"/api/admin/outlets/{o[0]['id']}/transactions", headers=admin, json={"day": today_wib(), "transactions": 4, "revenue": 80000, "rewardsGiven": 0})
    rec = (await client.get("/api/admin/reconciliation", headers=admin)).json()
    row = next(x for x in rec["rows"] if x["outletId"] == o[0]["id"])
    assert row["newMembers"] == 2 and row["joinRedeemed"] == 1 and row["newMemberPct"] == 50
    assert row["redeemed"] == 0 and row["status"] == "cocok"   # potongan harga bukan hadiah keluar
    assert await db.alerts.count_documents({"type": "join_quota"}) == 1


async def test_validasi_pengaturan(client, admin):
    await client.post("/api/admin/seed", headers=admin)
    put = lambda jg: client.put("/api/admin/settings", headers=admin, json={"joinGift": jg})
    assert (await put({"enabled": True, "kind": "lain"})).status_code == 422
    assert (await put({"enabled": True, "kind": "discount", "valueRp": 0})).status_code == 422
    assert (await put({"enabled": True, "kind": "discount", "valueRp": 5000, "minSpendRp": 4000})).status_code == 422
    assert (await put({"enabled": True, "kind": "product", "title": ""})).status_code == 422
    assert (await put({"enabled": True, "kind": "product", "title": "Es teh", "options": ["Satu"]})).status_code == 422
    off = (await put({"enabled": False})).json()
    assert off["joinGift"]["enabled"] is False and "Hadiah gabung nonaktif" in off["_program"]["text"]
