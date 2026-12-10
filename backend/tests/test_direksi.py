"""Report Direksi: hak akses, angka sama dengan Ringkasan, catatan meeting, API bentuk standar."""
import uuid

import pytest

from app.utils import today_wib

pytestmark = pytest.mark.asyncio


async def _stamp(client, token, phone, name):
    r = await client.post("/api/stamp", json={"qrToken": token, "requestId": uuid.uuid4().hex[:16], "phone": phone, "name": name})
    assert r.status_code == 200 and r.json()["granted"], r.text


async def test_report_direksi(client, admin, outlets):
    month, today = today_wib()[:7], today_wib()
    await _stamp(client, outlets[0]["qrToken"], "081234567890", "Dina")
    await _stamp(client, outlets[1]["qrToken"], "081234567891", "Budi")
    # akses: tanpa login 401, role selain Manager 403
    assert (await client.get("/api/admin/direksi/report")).status_code == 401
    r = await client.post("/api/admin/users", headers=admin, json={"name": "Citra CRM", "role": "CRM Lead", "pin": "5678"})
    assert r.status_code == 200, r.text
    crm = {"Authorization": "Bearer " + (await client.post("/api/admin/login", json={"name": "Citra CRM", "pin": "5678"})).json()["token"]}
    assert (await client.get("/api/admin/direksi/report", headers=crm)).status_code == 403
    assert (await client.put("/api/admin/direksi/notes", headers=crm, json={"highlights": "x"})).status_code == 403
    assert (await client.get("/api/admin/direksi/report?month=2026-13", headers=admin)).status_code == 422

    r = await client.get("/api/admin/direksi/report", headers=admin)
    assert r.status_code == 200, r.text
    d = r.json()
    m = {x["key"]: x for x in d["metrics"]}
    base = (await client.get(f"/api/admin/summary?from={month}-01&to={today}", headers=admin)).json()["kpi"]
    assert d["month"] == month and d["isCurrent"] and d["canEdit"] and d["period"] == {"from": f"{month}-01", "to": today, "running": True}
    for key, src in (("newMembers", "newMembers"), ("stamps", "stamps"), ("uniqueMembers", "uniqueMembers"), ("activeMembers30d", "activeMembers30d"),
                     ("scanRatePct", "scanRatePct"), ("redemptionPct", "redemptionPct"), ("avgRating", "avgRating"), ("csatPct", "csatPct")):
        assert m[key]["value"] == base[src], key                                   # tidak ada rumus sendiri
    assert m["stamps"]["value"] == 2 and m["newMembers"]["value"] == 2
    assert m["stamps"]["partial"] is True and m["csatPct"]["partial"] is False and m["repeat30dPct"]["value"] == base["repeat30d"]["pct"]
    assert all({"level", "title", "detail"} <= set(a) and a["level"] in ("bad", "warn") for a in d["attention"])
    assert "0812" not in r.text and "Dina" not in r.text                           # tanpa nomor HP / nama member
    assert d["outletActive"] == 2 and d["topOutlets"][0]["stamps"] == 1
    # bulan lalu: bukan bulan berjalan, member aktif 30 hari tidak diisi
    prev = d["prevMonth"]
    dp = (await client.get(f"/api/admin/direksi/report?month={prev}", headers=admin)).json()
    mp = {x["key"]: x for x in dp["metrics"]}
    assert not dp["isCurrent"] and mp["activeMembers30d"]["value"] is None and mp["stamps"]["partial"] is False and mp["stamps"]["value"] == 0
    # catatan meeting
    assert (await client.put("/api/admin/direksi/notes", headers=admin, json={"issues": "y" * 4001})).status_code == 422
    n = await client.put("/api/admin/direksi/notes", headers=admin, json={"highlights": " Member baru naik ", "decisions": "Tambah stiker QR"})
    assert n.status_code == 200 and n.json()["highlights"] == "Member baru naik" and n.json()["updatedBy"] == "Admin"
    n2 = (await client.put("/api/admin/direksi/notes", headers=admin, json={"issues": "Outlet belum lapor"})).json()
    assert n2["decisions"] == "Tambah stiker QR" and n2["issues"] == "Outlet belum lapor"
    # API standar
    assert (await client.get("/api/public-metrics/direksi")).status_code == 401
    assert (await client.get("/api/public-metrics/direksi", headers={"X-API-Key": "salah"})).status_code == 401
    p = await client.get(f"/api/public-metrics/direksi?to={today}", headers={"X-API-Key": "test-key"})
    assert p.status_code == 200, p.text
    j = p.json()
    assert j["app"] == "stamp" and j["granularity"] == "month" and j["period"]["running"] is True and j["notes"]["issues"] == "Outlet belum lapor"
    assert {"key", "label", "unit", "agg", "better", "value", "prev", "target", "partial", "note"} <= set(j["metrics"][0])
    assert [x["value"] for x in j["metrics"]] == [x["value"] for x in d["metrics"]]
    assert set(j) == {"app", "granularity", "period", "prev", "metrics", "attention", "notes", "asOf"}
    # endpoint metrics lama tetap jalan
    assert (await client.get("/api/public-metrics/crm", headers={"X-API-Key": "test-key"})).status_code == 200
