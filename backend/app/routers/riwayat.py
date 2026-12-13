"""Yang baru (pembaruan + pengumuman), Log aktivitas admin, dan Riwayat perubahan data.
Mengikuti pola seo.crkgroup.app / Promo Calculator (12 Des 2026)."""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field

from ..changelog import CHANGELOG
from ..config import config
from ..db import ADMIN_ROLES, get_db
from ..security import client_ip, current_admin, day_range, require_roles
from ..utils import iso, new_id, now_utc, wib_day_of, wib_range

router = APIRouter(prefix="/api/admin", tags=["riwayat"])
OPS = ("Manager", "Marketing Team Leader", "CRM Lead")
PRIV = require_roles(*OPS)
MGR = require_roles("Manager")
NEW_ACCOUNT_SHOWS = 5   # akun yang belum pernah membaca hanya melihat 5 pembaruan terbaru sebagai "baru"


def session_token(request: Request) -> str:
    return (request.headers.get("authorization") or "").split(" ", 1)[-1].strip()


def device_of(ua: str | None) -> str:
    ua = ua or ""
    kind = "HP" if re.search(r"Mobi|Android|iPhone|iPad", ua) else "Komputer"
    for name, pat in (("Edge", r"Edg/"), ("Samsung Internet", r"SamsungBrowser"), ("Opera", r"OPR/"), ("Chrome", r"Chrome/|CriOS"),
                      ("Firefox", r"Firefox/|FxiOS"), ("Safari", r"Safari/")):
        if re.search(pat, ua):
            return f"{kind} · {name}"
    return kind


async def log_activity(db: AsyncIOMotorDatabase, request: Request, type_: str, user: dict | None = None,
                       name: str | None = None, page: str | None = None, detail: str | None = None) -> None:
    await db.activity_log.insert_one({
        "_id": new_id("act"), "at": iso(now_utc()), "type": type_,
        "userId": user["_id"] if user else None, "name": (user or {}).get("name") or (name or "")[:60],
        "role": (user or {}).get("role"), "page": page, "detail": detail,
        "ip": client_ip(request), "device": device_of(request.headers.get("user-agent")),
    })


# ---------------- Yang baru ----------------

def _visible(item_roles, role: str) -> bool:
    return not item_roles or role in item_roles


async def _feed(db: AsyncIOMotorDatabase, user: dict) -> list[dict]:
    items = [{"key": f"c{e['id']}", "kind": "pembaruan", "date": e["date"], "at": e["date"], "title": e["title"], "items": e["items"],
              "link": e.get("link"), "roles": e.get("roles")} for e in CHANGELOG if _visible(e.get("roles"), user["role"])]
    async for a in db.announcements.find({}):
        if _visible(a.get("roles"), user["role"]):
            items.append({"key": f"a{a['_id']}", "id": a["_id"], "kind": "pengumuman", "date": wib_day_of(a["at"]), "at": a["at"], "title": a["title"],
                          "items": [x for x in (a.get("body") or "").split("\n") if x.strip()], "link": a.get("link"), "roles": a.get("roles"), "by": a.get("by")})
    items.sort(key=lambda x: (x["date"], x["at"]), reverse=True)
    return items


def _seen_keys(user: dict, feed: list[dict]) -> set[str]:
    if "updatesSeenKeys" in user:
        return set(user["updatesSeenKeys"])
    if user.get("updatesSeen"):   # versi lama: angka id changelog terakhir yang dibaca
        return {f"c{e['id']}" for e in CHANGELOG if e["id"] <= int(user["updatesSeen"])}
    return {x["key"] for x in feed[NEW_ACCOUNT_SHOWS:]}


@router.get("/updates")
async def updates(request: Request, user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    feed = await _feed(db, user)
    seen = _seen_keys(user, feed)
    for x in feed:
        x["isNew"] = x["key"] not in seen
    unread = [x for x in feed if x["isNew"]]
    anns = []
    if user["role"] == "Manager":   # Manager melihat semua pengumuman, termasuk yang ditujukan ke role lain
        anns = [{"id": a["_id"], "title": a["title"], "date": wib_day_of(a["at"]), "roles": a.get("roles") or [], "by": a.get("by")}
                async for a in db.announcements.find({}).sort("at", -1)]
    return {"unread": len(unread), "items": feed, "announcements": anns,
            # pop-up muncul sekali per sesi masuk; "Ingatkan saat login berikutnya" menunda sampai sesi berikutnya
            "popup": bool(unread) and user.get("updatesSnoozeToken") != session_token(request)}


class SeenIn(BaseModel):
    keys: list[str] | None = None


@router.post("/updates/seen")
async def updates_seen(body: SeenIn | None = None, user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    feed = await _feed(db, user)
    seen = _seen_keys(user, feed)
    seen |= set(body.keys) if body and body.keys else {x["key"] for x in feed}
    await db.admin_users.update_one({"_id": user["_id"]}, {"$set": {"updatesSeenKeys": sorted(seen)}, "$unset": {"updatesSeen": ""}})
    return {"ok": True, "unread": sum(1 for x in feed if x["key"] not in seen)}


@router.post("/updates/snooze")
async def updates_snooze(request: Request, user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    await db.admin_users.update_one({"_id": user["_id"]}, {"$set": {"updatesSnoozeToken": session_token(request)}})
    return {"ok": True}


class AnnouncementIn(BaseModel):
    title: str = Field(min_length=3, max_length=80)
    body: str = Field(default="", max_length=600)
    link: str | None = Field(default=None, max_length=120)
    roles: list[str] = []


@router.post("/announcements")
async def create_announcement(body: AnnouncementIn, user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    from .admin import audit
    roles = [r for r in body.roles if r in ADMIN_ROLES]
    link = (body.link or "").strip() or None
    if link and not (link.startswith("/admin") or link.startswith("/demo") or link.startswith("/panduan-crew")):
        raise HTTPException(422, {"code": "bad_link", "message": "Tautan harus ke halaman di dashboard ini."})
    doc = {"_id": new_id("ann"), "title": body.title.strip(), "body": body.body.strip(), "link": link, "roles": roles,
           "at": iso(now_utc()), "by": user["name"], "byId": user["_id"]}
    await db.announcements.insert_one(doc)
    await audit(db, user, "announcement.create", doc["_id"], {"title": doc["title"], "roles": roles or ["semua"]})
    return {**doc, "id": doc.pop("_id")}


@router.delete("/announcements/{ann_id}")
async def delete_announcement(ann_id: str, user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    from .admin import audit
    a = await db.announcements.find_one({"_id": ann_id})
    if not a:
        raise HTTPException(404, {"code": "not_found", "message": "Pengumuman tidak ditemukan. Muat ulang halaman."})
    await db.announcements.delete_one({"_id": ann_id})
    await audit(db, user, "announcement.delete", ann_id, {"title": a["title"]})
    return {"ok": True}


# ---------------- Log aktivitas ----------------

class PageIn(BaseModel):
    path: str = Field(max_length=120)


@router.post("/activity/page")
async def activity_page(body: PageIn, request: Request, user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    path = body.path.split("?")[0].rstrip("/") or "/admin"
    if not path.startswith("/admin"):
        return {"ok": True, "logged": False}
    since = iso(now_utc() - timedelta(minutes=30))   # halaman sama oleh orang sama dicatat sekali per 30 menit
    if await db.activity_log.find_one({"userId": user["_id"], "type": "page", "page": path, "at": {"$gte": since}}):
        return {"ok": True, "logged": False}
    await log_activity(db, request, "page", user, page=path)
    return {"ok": True, "logged": True}


def _activity_query(type_: str | None, user_id: str | None, from_: str, to: str) -> dict:
    q: dict = {"at": wib_range(from_, to)}
    if type_:
        q["type"] = type_
    if user_id:
        q["userId"] = user_id
    return q


@router.get("/activity")
async def activity(type: str | None = None, user_id: str | None = Query(default=None, alias="user"),
                   from_: str | None = Query(default=None, alias="from"), to: str | None = None, limit: int = 500,
                   user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    from_, to = day_range(from_, to, 29)
    rows = [{**r, "id": r.pop("_id")} async for r in db.activity_log.find(_activity_query(type, user_id, from_, to)).sort("at", -1).limit(max(1, min(limit, 2000)))]
    # Rekap per orang dihitung dari seluruh periode (bukan hanya baris yang ditampilkan)
    rec: dict = defaultdict(lambda: {"logins": 0, "failed": 0, "days": set(), "pages": Counter(), "last": None, "name": "", "role": None})
    async for r in db.activity_log.find({"at": wib_range(from_, to), **({"userId": user_id} if user_id else {})}):
        k = r.get("userId") or f"?{r.get('name')}"
        x = rec[k]
        x["name"], x["role"] = r.get("name") or x["name"], r.get("role") or x["role"]
        if r["type"] == "login":
            x["logins"] += 1
        if r["type"] == "login_failed":
            x["failed"] += 1
        if r["type"] in ("login", "page", "logout", "pin_change"):
            x["days"].add(wib_day_of(r["at"]))
            x["last"] = max(x["last"] or "", r["at"])
        if r["type"] == "page" and r.get("page"):
            x["pages"][r["page"]] += 1
    recap = sorted(({"key": k, "name": v["name"], "role": v["role"], "lastActive": v["last"], "logins": v["logins"], "activeDays": len(v["days"]),
                     "failed": v["failed"], "topPage": (v["pages"].most_common(1) or [(None, 0)])[0][0]} for k, v in rec.items()),
                   key=lambda r: r["lastActive"] or "", reverse=True)
    users = [{"id": u["_id"], "name": u["name"]} async for u in db.admin_users.find({}, {"name": 1}).sort("name", 1)]
    return {"from": from_, "to": to, "rows": rows, "recap": recap, "users": users, "keepDays": config.activity_keep_days}


TYPE_TEXT = {"login": "Masuk", "login_failed": "Gagal masuk", "logout": "Keluar", "pin_change": "Ganti PIN", "page": "Buka halaman"}


@router.get("/activity.csv")
async def activity_csv(type: str | None = None, user_id: str | None = Query(default=None, alias="user"),
                       from_: str | None = Query(default=None, alias="from"), to: str | None = None,
                       user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    from .admin import _csv, audit
    from_, to = day_range(from_, to, 29)
    rows = []
    async for r in db.activity_log.find(_activity_query(type, user_id, from_, to)).sort("at", -1):
        rows.append({"waktu_utc": r["at"], "tanggal_wib": wib_day_of(r["at"]), "jenis": TYPE_TEXT.get(r["type"], r["type"]), "nama": r.get("name"),
                     "role": r.get("role") or "", "halaman": r.get("page") or "", "keterangan": r.get("detail") or "", "perangkat": r.get("device") or "", "ip": r.get("ip") or ""})
    await audit(db, user, "export.activity", None, {"from": from_, "to": to, "baris": len(rows)})
    resp = _csv(rows, ["waktu_utc", "tanggal_wib", "jenis", "nama", "role", "halaman", "keterangan", "perangkat", "ip"])
    resp.headers["Content-Disposition"] = f'attachment; filename="aktivitas-{from_}-{to}.csv"'
    return resp


async def purge_activity(db: AsyncIOMotorDatabase) -> int:
    cutoff = iso(now_utc() - timedelta(days=int(config.activity_keep_days)))
    return (await db.activity_log.delete_many({"at": {"$lt": cutoff}})).deleted_count


# ---------------- Riwayat perubahan data ----------------

def _audit_query(from_: str | None, to: str | None, who: str | None, q: str | None) -> dict:
    query: dict = {}
    if from_ or to:
        f, t = day_range(from_, to, 29)
        query["at"] = wib_range(f, t)
    if who:
        query["whoId"] = who
    if q:
        rx = {"$regex": re.escape(q.strip()[:60]), "$options": "i"}
        query["$or"] = [{"action": rx}, {"who": rx}, {"detail.reason": rx}, {"detail.title": rx}, {"detail.name": rx}, {"detail.code": rx}]
    return query


async def _audit_rows(db, query: dict, limit: int) -> list[dict]:
    rows = [{**a, "id": a.pop("_id")} async for a in db.audit_log.find(query).sort("at", -1).limit(limit)]
    outlets = {o["_id"]: f'{o["code"]} {o["name"]}' async for o in db.outlets.find({}, {"code": 1, "name": 1})}
    ids = {r.get("target") for r in rows if r.get("target")}
    members = {m["_id"]: (m.get("name") or m.get("phone")) async for m in db.members.find({"_id": {"$in": list(ids)}}, {"name": 1, "phone": 1})}
    users = {u["_id"]: u["name"] async for u in db.admin_users.find({}, {"name": 1})}
    for r in rows:
        t = r.get("target")
        d = r.get("detail") or {}
        r["targetName"] = outlets.get(t) or members.get(t) or users.get(t) or d.get("name") or d.get("code") or t
    return rows


@router.get("/audit")
async def audit_list(from_: str | None = Query(default=None, alias="from"), to: str | None = None, who: str | None = None, q: str | None = None,
                     limit: int = 200, user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    return await _audit_rows(db, _audit_query(from_, to, who, q), max(1, min(limit, 1000)))


@router.get("/audit.csv")
async def audit_csv(from_: str | None = Query(default=None, alias="from"), to: str | None = None, who: str | None = None, q: str | None = None,
                    user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    from .admin import _csv
    import json
    rows = await _audit_rows(db, _audit_query(from_, to, who, q), 5000)
    out = [{"waktu_utc": r["at"], "tanggal_wib": wib_day_of(r["at"]), "siapa": r.get("who"), "aksi": r.get("action"), "target": r.get("targetName") or "",
            "detail": json.dumps(r.get("detail") or {}, ensure_ascii=False, default=str)} for r in rows]
    resp = _csv(out, ["waktu_utc", "tanggal_wib", "siapa", "aksi", "target", "detail"])
    resp.headers["Content-Disposition"] = 'attachment; filename="riwayat-perubahan.csv"'
    return resp
