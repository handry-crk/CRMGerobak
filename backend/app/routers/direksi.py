"""Report Direksi: bahan meeting direksi per bulan (slide), catatan meeting, dan API bentuk standar.

Semua angka berasal dari analytics.summary() dan analytics.reconciliation() yang dipakai halaman Ringkasan dan
Anti-fraud, jadi tidak ada rumus baru. Bentuk /api/public-metrics/direksi sama di semua app crkgroup.app.
Report ini tidak memuat nomor HP atau nama member; hanya jumlah.
"""
from __future__ import annotations

import calendar
import hmac

from fastapi import APIRouter, Depends, Header, HTTPException
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field

from ..config import config
from ..db import get_db
from ..security import require_roles
from ..services import analytics
from ..utils import iso, new_id, now_utc, today_wib

router = APIRouter(prefix="/api", tags=["direksi"])
VIEW = require_roles("Manager")
NOTE_FIELDS = ("highlights", "issues", "decisions")
APP_KEY = "stamp"


def _month(m: str | None) -> str:
    m = m or today_wib()[:7]
    try:
        y, mo = m.split("-")
        if len(m) != 7 or not (2020 <= int(y) <= 2100 and 1 <= int(mo) <= 12):
            raise ValueError
    except ValueError:
        raise HTTPException(422, {"code": "bad_month", "message": "Format bulan harus YYYY-MM."})
    return m


def _range(m: str) -> tuple[str, str]:
    y, mo = int(m[:4]), int(m[5:])
    return f"{m}-01", f"{m}-{calendar.monthrange(y, mo)[1]:02d}"


def _prev(m: str) -> str:
    y, mo = int(m[:4]), int(m[5:])
    return f"{y - 1}-12" if mo == 1 else f"{y}-{mo - 1:02d}"


class NotesIn(BaseModel):
    highlights: str | None = Field(default=None, max_length=4000)
    issues: str | None = Field(default=None, max_length=4000)
    decisions: str | None = Field(default=None, max_length=4000)


async def build_report(db: AsyncIOMotorDatabase, month: str) -> dict:
    today = today_wib()
    is_current = month == today[:7]
    first, last = _range(month)
    to = min(last, today) if is_current else last
    prevm = _prev(month)
    pfirst, plast = _range(prevm)
    cur = await analytics.summary(db, first, to, None, {})
    prev = await analytics.summary(db, pfirst, plast, None, {})
    k, pk = cur["kpi"], prev["kpi"]
    rec = await analytics.reconciliation(db, first, to)

    def M(key, label, unit, better, value, prv, agg="avg", partial=False, note=None):
        return {"key": key, "label": label, "unit": unit, "agg": agg, "better": better, "value": value, "prev": prv,
                "target": None, "partial": bool(partial and is_current), "note": note}

    metrics = [
        M("newMembers", "Member baru", "member", "up", k["newMembers"], pk["newMembers"], "sum", True),
        M("stamps", "Stamp", "stamp", "up", k["stamps"], pk["stamps"], "sum", True),
        M("uniqueMembers", "Member yang stamp", "member", "up", k["uniqueMembers"], pk["uniqueMembers"], "sum", True),
        # member aktif 30 hari dihitung mundur dari hari ini, jadi hanya bermakna untuk bulan berjalan
        M("activeMembers30d", "Member aktif 30 hari", "member", "up", k["activeMembers30d"] if is_current else None, None, "last",
          note="Minimal 1 stamp dalam 30 hari terakhir"),
        M("scanRatePct", "Tingkat scan", "%", "up", k["scanRatePct"], pk["scanRatePct"],
          note="Stamp dibanding transaksi harian yang diinput per outlet"),
        M("repeat30dPct", "Kembali dalam 30 hari", "%", "up", k["repeat30d"]["pct"], pk["repeat30d"]["pct"],
          note="Member yang gabung di periode ini dan sudah berumur 30 hari, dengan 2 kunjungan atau lebih"),
        M("redemptionPct", "Reward ditukar", "%", "up", k["redemptionPct"], pk["redemptionPct"]),
        M("balikLagiPct", "Voucher Balik Lagi dipakai", "%", "up", k["balikLagiPct"], pk["balikLagiPct"]),
        M("avgRating", "Rating rata-rata", "bintang", "up", k["avgRating"], pk["avgRating"]),
        M("csatPct", "Customer puas (rating 4-5)", "%", "up", k["csatPct"], pk["csatPct"]),
        M("ratings", "Jumlah rating", "rating", "none", k["ratings"], pk["ratings"], "sum", True),
    ]
    att = []
    if rec["mismatch"]:
        outs = sorted({r["outlet"] for r in rec["mismatch"]})
        att.append({"level": "bad", "title": f"{len(rec['mismatch'])} selisih hadiah vs voucher",
                    "detail": "Hadiah keluar menurut laporan outlet tidak sama dengan penukaran voucher di sistem: " + ", ".join(outs[:6]) + ("…" if len(outs) > 6 else "") + "."})
    if is_current and cur["flagged"]:
        blocked = sum(1 for f in cur["flagged"] if f.get("blocked"))
        att.append({"level": "bad" if len(cur["flagged"]) - blocked else "warn", "title": f"{len(cur['flagged'])} member perlu dicek (anti-fraud)",
                    "detail": f"Pola 7-14 hari terakhir: scan dari jauh, GPS tidak wajar, perangkat berganti, atau stamp sangat sering. {blocked} sudah diblokir."})
    if k["csatPct"] is not None and k["csatPct"] < 80:
        att.append({"level": "warn", "title": f"Customer puas {k['csatPct']}%", "detail": f"Di bawah 80% dari {k['ratings']} rating; {k['satisfaction']['tidak_puas']} rating 1-2."})
    if k["stamps"] and k["transactions"] is None:
        att.append({"level": "warn", "title": "Tingkat scan belum bisa dihitung", "detail": "Transaksi harian belum diisi di menu Outlet untuk periode ini."})
    if rec["unreported"]:
        att.append({"level": "warn", "title": f"{rec['unreported']} hari-outlet belum lapor hadiah keluar", "detail": "Ada penukaran voucher di sistem tanpa laporan hadiah dari outlet."})
    idle = [o["name"] for o in cur["outlets"] if not o["stamps"]]
    if idle and k["stamps"]:
        att.append({"level": "warn", "title": f"{len(idle)} outlet tanpa stamp di periode ini", "detail": ", ".join(idle[:8]) + ("…" if len(idle) > 8 else "") + "."})
    att.sort(key=lambda a: a["level"] != "bad")
    n = await db.direksi_notes.find_one({"month": month}) or {}
    strip = lambda rows: [{x: r[x] for x in ("name", "area", "stamps", "members", "perOpenDay")} for r in rows]
    active = [o for o in cur["outlets"] if o["stamps"]]
    return {
        "app": APP_KEY, "month": month, "prevMonth": prevm, "isCurrent": is_current, "today": today,
        "period": {"from": first, "to": to, "running": is_current}, "prev": {"from": pfirst, "to": plast},
        "metrics": metrics, "attention": att,
        "weekly": cur["charts"]["weekly"], "perDay": cur["charts"]["perDay"],
        "topOutlets": strip(cur["charts"]["topOutlets"][:8]),
        "bottomOutlets": strip(sorted(active, key=lambda r: (r["stamps"], r["name"]))[:5]) if len(active) > 8 else [],
        "outletCount": len(cur["outlets"]), "outletActive": len(active),
        "satisfaction": k["satisfaction"], "rewards": {"issued": k["rewardIssued"], "used": k["rewardUsed"], "blIssued": k["balikLagiIssued"], "blUsed": k["balikLagiUsed"]},
        "transactions": k["transactions"], "repeat": k["repeat30d"],
        "notes": {**{f: n.get(f, "") for f in NOTE_FIELDS}, "updatedAt": n.get("updatedAt"), "updatedBy": n.get("updatedBy")},
    }


@router.get("/admin/direksi/report")
async def report(month: str | None = None, user: dict = Depends(VIEW), db: AsyncIOMotorDatabase = Depends(get_db)):
    return {**await build_report(db, _month(month)), "canEdit": True}


@router.put("/admin/direksi/notes")
async def save_notes(body: NotesIn, month: str | None = None, user: dict = Depends(VIEW), db: AsyncIOMotorDatabase = Depends(get_db)):
    month = _month(month)
    old = await db.direksi_notes.find_one({"month": month}) or {}
    data = {f: (getattr(body, f) if getattr(body, f) is not None else old.get(f, "")).strip() for f in NOTE_FIELDS}
    meta = {"updatedAt": iso(now_utc()), "updatedBy": user["name"]}
    await db.direksi_notes.update_one({"month": month}, {"$set": {"month": month, **data, **meta}, "$setOnInsert": {"_id": new_id("dkn")}}, upsert=True)
    await db.audit_log.insert_one({"_id": new_id("aud"), "who": user["name"], "whoId": user["_id"], "action": "direksi.notes",
                                   "target": month, "detail": {}, "at": iso(now_utc())})
    return {**data, **meta}


@router.get("/public-metrics/direksi")
async def public_direksi(month: str | None = None, to: str | None = None, x_api_key: str | None = Header(default=None),
                         db: AsyncIOMotorDatabase = Depends(get_db)):
    """Bentuk standar untuk report.crkgroup.app. Pakai `month`, atau `to` (tanggal) untuk bulan yang memuatnya."""
    if not x_api_key or not hmac.compare_digest(x_api_key, config.metrics_api_key):
        raise HTTPException(401, {"code": "bad_key", "message": "API key tidak valid."})
    r = await build_report(db, _month(month or (to or "")[:7] or None))
    return {"app": APP_KEY, "granularity": "month", "period": r["period"], "prev": r["prev"], "metrics": r["metrics"],
            "attention": r["attention"], "notes": r["notes"], "asOf": iso(now_utc())}
