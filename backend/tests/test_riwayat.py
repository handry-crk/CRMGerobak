"""Yang baru (pop-up, role, pengumuman), Log aktivitas, Riwayat perubahan data."""
import pytest

from app import db as dbmod
from app.changelog import CHANGELOG

pytestmark = pytest.mark.asyncio


async def login(client, name, pin, ua="Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile"):
    r = await client.post("/api/admin/login", json={"name": name, "pin": pin}, headers={"User-Agent": ua})
    return r, {"Authorization": f"Bearer {r.json()['token']}"} if r.status_code == 200 else None


async def test_popup_sekali_per_sesi_snooze_dan_sudah_dibaca(client, admin):
    u = (await client.get("/api/admin/updates", headers=admin)).json()
    assert u["popup"] and u["unread"] == 5
    assert (await client.post("/api/admin/updates/snooze", headers=admin)).status_code == 200
    assert not (await client.get("/api/admin/updates", headers=admin)).json()["popup"]     # sesi ini tidak muncul lagi
    _, h2 = await login(client, "Admin", "1234")
    u2 = (await client.get("/api/admin/updates", headers=h2)).json()
    assert u2["popup"] and u2["unread"] == 5                                              # masuk berikutnya muncul lagi
    first = u2["items"][0]["key"]
    r = (await client.post("/api/admin/updates/seen", headers=h2, json={"keys": [first]})).json()
    assert r["unread"] == 4                                                                # "Buka" hanya menandai item itu
    await client.post("/api/admin/updates/seen", headers=h2)
    u3 = (await client.get("/api/admin/updates", headers=h2)).json()
    assert u3["unread"] == 0 and not u3["popup"]


async def test_isi_disesuaikan_role(client, admin):
    await client.post("/api/admin/users", headers=admin, json={"name": "Area Satu", "role": "Area", "areas": ["Bandung"], "pin": "5731"})
    _, ha = await login(client, "Area Satu", "5731")
    keys_area = {x["key"] for x in (await client.get("/api/admin/updates", headers=ha)).json()["items"]}
    keys_mgr = {x["key"] for x in (await client.get("/api/admin/updates", headers=admin)).json()["items"]}
    only_mgr = {f"c{e['id']}" for e in CHANGELOG if e.get("roles") == ["Manager"]}
    assert only_mgr and only_mgr <= keys_mgr and not (only_mgr & keys_area) and len(keys_area) < len(keys_mgr)


async def test_pengumuman_manager_untuk_role_tertentu(client, admin):
    await client.post("/api/admin/users", headers=admin, json={"name": "Lead", "role": "CRM Lead", "pin": "5731"})
    await client.post("/api/admin/users", headers=admin, json={"name": "Area Satu", "role": "Area", "areas": ["Bandung"], "pin": "8264"})
    _, hl = await login(client, "Lead", "5731")
    _, ha = await login(client, "Area Satu", "8264")
    bad = await client.post("/api/admin/announcements", headers=hl, json={"title": "Coba", "roles": []})
    assert bad.status_code == 403
    assert (await client.post("/api/admin/announcements", headers=admin, json={"title": "Ke luar", "link": "https://contoh.test"})).status_code == 422
    a = (await client.post("/api/admin/announcements", headers=admin, json={"title": "Pilot mulai Senin", "body": "Baris satu\nBaris dua", "link": "/admin/outlet", "roles": ["CRM Lead"]})).json()
    ul = (await client.get("/api/admin/updates", headers=hl)).json()
    item = next(x for x in ul["items"] if x["key"] == f"a{a['id']}")
    assert item["isNew"] and item["items"] == ["Baris satu", "Baris dua"] and item["link"] == "/admin/outlet" and ul["popup"]
    assert all(x["key"] != f"a{a['id']}" for x in (await client.get("/api/admin/updates", headers=ha)).json()["items"])
    assert (await client.delete(f"/api/admin/announcements/{a['id']}", headers=admin)).status_code == 200
    assert all(x["key"] != f"a{a['id']}" for x in (await client.get("/api/admin/updates", headers=hl)).json()["items"])
    acts = [x["action"] for x in (await client.get("/api/admin/audit", headers=admin)).json()]
    assert "announcement.create" in acts and "announcement.delete" in acts


async def test_log_aktivitas_masuk_gagal_keluar_halaman(client, admin):
    await client.post("/api/admin/users", headers=admin, json={"name": "Lead", "role": "CRM Lead", "pin": "5731", "email": "lead@contoh.test"})
    r, _ = await login(client, "lead@contoh.test", "0000")
    assert r.status_code == 401
    r, _ = await login(client, "siapa@contoh.test", "0000")
    _, hl = await login(client, "lead@contoh.test", "5731", ua="Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/120 Safari/537")
    assert (await client.post("/api/admin/activity/page", headers=hl, json={"path": "/admin/member"})).json()["logged"]
    assert not (await client.post("/api/admin/activity/page", headers=hl, json={"path": "/admin/member/"})).json()["logged"]   # sekali per 30 menit
    await client.post("/api/admin/logout", headers=hl)
    assert (await client.get("/api/admin/activity", headers=hl)).status_code == 401
    # hanya Manager
    _, hl2 = await login(client, "Lead", "5731")
    assert (await client.get("/api/admin/activity", headers=hl2)).status_code == 403
    d = (await client.get("/api/admin/activity", headers=admin)).json()
    types = [(x["type"], x["name"], x.get("detail")) for x in d["rows"]]
    assert ("login_failed", "Lead", "PIN salah") in types and ("login_failed", "siapa@contoh.test", "email/nama tidak dikenali") in types
    assert any(t == "logout" for t, *_ in types) and any(t == "page" for t, *_ in types)
    login_row = next(x for x in d["rows"] if x["type"] == "login" and x["name"] == "Lead")
    assert login_row["device"] in ("Komputer · Chrome", "HP · Chrome") and login_row["ip"]
    assert {x["device"] for x in d["rows"] if x["type"] == "login" and x["name"] == "Lead"} == {"Komputer · Chrome", "HP · Chrome"}
    lead = next(x for x in d["recap"] if x["name"] == "Lead")
    assert lead["logins"] == 2 and lead["failed"] == 1 and lead["activeDays"] == 1 and lead["topPage"] == "/admin/member" and lead["lastActive"]
    only = (await client.get("/api/admin/activity?type=login_failed", headers=admin)).json()["rows"]
    assert only and all(x["type"] == "login_failed" for x in only)
    csv = await client.get("/api/admin/activity.csv", headers=admin)
    assert csv.status_code == 200 and "Gagal masuk" in csv.text and "aktivitas-" in csv.headers["content-disposition"]


async def test_retensi_log_aktivitas(client, admin, monkeypatch):
    from app.config import config
    from app.routers.riwayat import purge_activity
    db = dbmod.get_db()
    await db.activity_log.insert_one({"_id": "act_lama", "at": "2025-01-01T00:00:00Z", "type": "login", "name": "Lama"})
    monkeypatch.setattr(config, "activity_keep_days", 180)
    assert await purge_activity(db) == 1


async def test_riwayat_perubahan_filter_dan_csv(client, admin):
    await client.post("/api/admin/seed", headers=admin)
    await client.put("/api/admin/settings", headers=admin, json={"maxStampsPerDay": 3})
    await client.post("/api/admin/staff", headers=admin, json={"phone": "08990000111", "name": "Crew Satu"})
    all_rows = (await client.get("/api/admin/audit", headers=admin)).json()
    assert {"settings.update", "staff.add"} <= {r["action"] for r in all_rows}
    staff = (await client.get("/api/admin/audit?q=staff", headers=admin)).json()
    assert staff and all("staff" in r["action"] for r in staff)
    me = (await client.get("/api/admin/me", headers=admin)).json()
    assert len((await client.get(f"/api/admin/audit?who={me['id']}", headers=admin)).json()) == len(all_rows)
    assert (await client.get("/api/admin/audit?from=2020-01-01&to=2020-01-02", headers=admin)).json() == []
    csv = await client.get("/api/admin/audit.csv?q=staff", headers=admin)
    assert csv.status_code == 200 and "staff.add" in csv.text and "settings.update" not in csv.text
