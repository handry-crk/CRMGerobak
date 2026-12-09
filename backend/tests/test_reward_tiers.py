"""Tangga hadiah: beberapa tingkat dalam satu kartu, pilihan menu saat menukar."""
import pytest

from app import db as dbmod
from app.utils import add_days

pytestmark = pytest.mark.asyncio
TIERS = [{"stamps": 3, "title": "Topping gratis", "options": ["Keju", "Balado", "Pedas"], "valueRp": 2000},
         {"stamps": 5, "title": "Cimol Bojot kecil gratis", "options": [], "valueRp": 6000}]


async def setup(client, admin, tiers=TIERS, **extra):
    o = (await client.post("/api/admin/seed", headers=admin)).json()["outlets"]
    r = await client.put("/api/admin/settings", headers=admin, json={"rewardTiers": tiers, "minMinutesBetweenStamps": 0, "rewardRedeemAfterDays": 0, "feedbackRequired": False, **extra})
    assert r.status_code == 200, r.text
    return o, r.json()


async def stamp(client, token, n=[0], **kw):
    n[0] += 1
    r = await client.post("/api/stamp", json={"qrToken": token, "requestId": f"req-tier-{n[0]:04d}", **kw})
    assert r.status_code == 200, r.text
    return r.json()


async def next_day(member_id):
    db = dbmod.get_db()
    async for s in db.stamps.find({"memberId": member_id}):
        await db.stamps.update_one({"_id": s["_id"]}, {"$set": {"day": add_days(s["day"], -1)}})
    await db.stamp_locks.delete_many({})


async def test_pengaturan_tingkat_tersimpan_dan_menyamakan_kolom_lama(client, admin):
    o, s = await setup(client, admin)
    assert [t["stamps"] for t in s["rewardTiers"]] == [3, 5] and s["stampsPerReward"] == 5 and s["rewardTitle"] == "Cimol Bojot kecil gratis"
    assert "3 stamp = Topping gratis (pilih: Keju, Balado, Pedas)" in s["_program"]["text"] and s["_program"]["ok"] is True and s["_program"]["deviations"] == []
    pub = (await client.get(f"/api/outlet/{o[0]['qrToken']}")).json()
    assert len(pub["rewardTiers"]) == 2 and pub["stampsPerReward"] == 5


async def test_hadiah_di_stamp_3_dan_5_lalu_kartu_mulai_lagi(client, admin):
    o, _ = await setup(client, admin)
    r = await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina")
    dev, mid = r["deviceToken"], r["member"]["id"]
    assert r["nextReward"] == {"stamps": 3, "title": "Topping gratis", "left": 2}
    await next_day(mid); r = await stamp(client, o[0]["qrToken"], deviceToken=dev)
    assert not r["rewardIssued"] and "1 lagi buat Topping gratis" in r["headline"]
    await next_day(mid); r = await stamp(client, o[0]["qrToken"], deviceToken=dev)
    assert r["rewardIssued"] and not r["cardFull"] and r["stampsActive"] == 3 and "Topping gratis" in r["headline"]
    v3 = next(v for v in r["vouchers"] if v["type"] == "stamp_reward")
    assert v3["options"] == ["Keju", "Balado", "Pedas"] and v3["tierStamps"] == 3
    assert r["nextReward"]["title"] == "Cimol Bojot kecil gratis" and r["nextReward"]["left"] == 2
    await next_day(mid); r = await stamp(client, o[0]["qrToken"], deviceToken=dev)
    assert not r["rewardIssued"]
    await next_day(mid); r = await stamp(client, o[0]["qrToken"], deviceToken=dev)
    assert r["rewardIssued"] and r["cardFull"] and r["stampsActive"] == 0 and "5 stamp penuh" in r["headline"]
    assert len([v for v in r["vouchers"] if v["type"] == "stamp_reward"]) == 2
    m = await dbmod.get_db().members.find_one({"_id": mid})
    assert m["rewardsEarned"] == 2 and m["stampsTotal"] == 5


async def test_tukar_wajib_pilih_menu_dan_instruksi_crew_mengikuti(client, admin):
    o, _ = await setup(client, admin)
    r = await stamp(client, o[0]["qrToken"], phone="081234567890", name="Dina")
    dev, mid = r["deviceToken"], r["member"]["id"]
    for _ in range(2):
        await next_day(mid); r = await stamp(client, o[0]["qrToken"], deviceToken=dev)
    v = next(v for v in r["vouchers"] if v["type"] == "stamp_reward")
    h = {"X-Device-Token": dev}
    bad = await client.post(f"/api/voucher/{v['id']}/redeem", headers=h, json={"qrToken": o[0]["qrToken"]})
    assert bad.status_code == 409 and bad.json()["detail"]["code"] == "need_choice"
    bad = await client.post(f"/api/voucher/{v['id']}/redeem", headers=h, json={"qrToken": o[0]["qrToken"], "choice": "Cokelat"})
    assert bad.status_code == 409
    ok = await client.post(f"/api/voucher/{v['id']}/redeem", headers=h, json={"qrToken": o[0]["qrToken"], "choice": "Balado"})
    assert ok.status_code == 200 and ok.json()["choice"] == "Balado" and ok.json()["crewInstruction"] == "Berikan Balado"


async def test_crew_tidak_dapat_voucher_di_tingkat_mana_pun(client, admin):
    o, _ = await setup(client, admin)
    await client.post("/api/admin/staff", headers=admin, json={"phone": "08990000111", "name": "Crew"})
    r = await stamp(client, o[0]["qrToken"], phone="08990000111", name="Crew")
    for _ in range(2):
        await next_day(r["member"]["id"]); r = await stamp(client, o[0]["qrToken"], deviceToken=r["deviceToken"])
    assert r["stampsActive"] == 3 and not r["rewardIssued"] and r["vouchers"] == []


async def test_validasi_tingkat(client, admin):
    await client.post("/api/admin/seed", headers=admin)
    put = lambda t: client.put("/api/admin/settings", headers=admin, json={"rewardTiers": t})
    assert (await put([])).status_code == 422
    assert (await put([{"stamps": 3, "title": "A"}, {"stamps": 3, "title": "B"}])).status_code == 422
    assert (await put([{"stamps": 3, "title": ""}])).status_code == 422
    assert (await put([{"stamps": 3, "title": "A", "options": ["Satu saja"]}])).status_code == 422
    assert (await put([{"stamps": 1, "title": "A"}])).status_code == 422
    assert (await put([{"stamps": 20, "title": "A"}])).status_code == 422
    ok = await put([{"stamps": 6, "title": "Cimol besar", "options": "Keju, Balado", "valueRp": 9000}, {"stamps": 2, "title": "Es teh"}])
    assert ok.status_code == 200 and [t["stamps"] for t in ok.json()["rewardTiers"]] == [2, 6] and ok.json()["rewardTiers"][1]["options"] == ["Keju", "Balado"]


async def test_cara_lama_stamps_per_reward_tetap_jalan(client, admin):
    await setup(client, admin)
    s = (await client.put("/api/admin/settings", headers=admin, json={"stampsPerReward": 3, "rewardTitle": "Cimol Bojot kecil gratis"})).json()
    assert [t["stamps"] for t in s["rewardTiers"]] == [3] and s["stampsPerReward"] == 3  # tingkat 3 lama tertimpa hadiah utama


async def test_tidak_ada_program_resmi_apa_pun_pengaturannya(client, admin):
    await client.post("/api/admin/seed", headers=admin)
    s = (await client.put("/api/admin/settings", headers=admin, json={
        "rewardTiers": [{"stamps": 5, "title": "Free Cimol Bojot Besar", "valueRp": 10000}, {"stamps": 10, "title": "2 Free Cimol Bojot Besar", "valueRp": 20000}],
        "rewardRedeemAfterDays": 0, "maxStampsPerDay": 1, "maxRedemptionsPerOutletPerDay": 1, "welcomeVoucher": {"enabled": False}})).json()
    assert s["_program"]["ok"] and s["_program"]["deviations"] == [] and "10 stamp = 2 Free Cimol Bojot Besar" in s["_program"]["text"]
    assert (await client.get("/api/admin/summary", headers=admin)).json()["program"]["ok"]
    assert (await client.post("/api/admin/settings/restore-program", headers=admin)).status_code in (404, 405)
    assert (await client.post("/api/admin/settings/set-official", headers=admin)).status_code in (404, 405)
