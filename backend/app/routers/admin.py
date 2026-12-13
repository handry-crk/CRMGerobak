"""Dashboard admin: ringkasan, outlet, member, voucher/campaign, rating, QR & stiker, pengaturan, job."""
from __future__ import annotations

import csv
import io
import zipfile

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import StreamingResponse
from motor.motor_asyncio import AsyncIOMotorDatabase
from pydantic import BaseModel, Field

from ..config import config
from ..db import (ADMIN_ROLES, AREAS, DEFAULT_SETTINGS, RATING_GROUPS, RATING_SCALE, SETTING_LABELS, get_db,
                  get_settings, program_status, rating_group)
from ..security import (
    client_ip, enforce_rate, day_range, parse_day, admin_login, admin_public, area_filter, can_see_full_phone, current_admin, new_pin_hash, require_roles,
)
from ..services import analytics
from ..services.jobs import JOBS
from ..services.sticker import sticker_pdf, tentcard_pdf
from ..services.voucher import create_campaign_vouchers, create_reward_voucher, voucher_public
from ..utils import add_days, iso, mask_phone, new_id, new_qr_token, normalize_phone, now_utc, today_wib, wib_range, wib_day_of

router = APIRouter(prefix="/api/admin", tags=["admin"])
OPS_ROLES = ("Manager", "Marketing Team Leader", "CRM Lead")
PRIV = require_roles(*OPS_ROLES)                     # lihat pengaturan, ekspor, campaign, stiker ZIP
LEAD = require_roles(*OPS_ROLES)                     # aksi operasional: pengaturan, member, nomor crew
MGR = require_roles("Manager")                       # kelola akun admin, job, data contoh
WRITE = require_roles(*OPS_ROLES, "Area")


async def audit(db, user: dict, action: str, target: str | None = None, detail: dict | None = None):
    await db.audit_log.insert_one({
        "_id": new_id("aud"), "who": user["name"], "whoId": user["_id"], "action": action,
        "target": target, "detail": detail or {}, "at": iso(now_utc()),
    })


def outlet_url(qr_token: str) -> str:
    base = config.public_base_url.strip().rstrip("/")
    if not base.startswith(("http://", "https://")):
        base = "https://" + base  # kamera HP hanya membuka QR yang berawalan skema URL
    return f"{base}/s/{qr_token}"


def outlet_admin(o: dict) -> dict:
    return {
        "id": o["_id"], "code": o["code"], "name": o["name"], "area": o["area"], "city": o.get("city"),
        "address": o.get("address"), "lat": o.get("lat"), "lng": o.get("lng"), "priceZone": o.get("priceZone"),
        "qrToken": o["qrToken"], "url": outlet_url(o["qrToken"]), "active": o.get("active", True),
        "createdAt": o.get("createdAt"), "qrRotatedAt": o.get("qrRotatedAt"),
    }


def member_admin(m: dict, full_phone: bool) -> dict:
    return {
        "id": m["_id"], "phone": m["phone"] if full_phone else mask_phone(m["phone"]), "name": m.get("name"),
        "city": m.get("city"), "source": m.get("source"), "joinedAt": m.get("joinedAt"), "joinedDay": m.get("joinedDay"),
        "visits": m.get("visits", 0), "stampsActive": m.get("stampsActive", 0), "stampsTotal": m.get("stampsTotal", 0),
        "rewardsEarned": m.get("rewardsEarned", 0), "lastVisitAt": m.get("lastVisitAt"), "optIn": m.get("optIn", True),
        "blocked": m.get("blocked", False), "devices": len(m.get("deviceTokens") or []), "firstOutletId": m.get("firstOutletId"),
        "isStaff": bool(m.get("isStaff")),
    }


# ---------- Auth ----------

class LoginIn(BaseModel):
    name: str
    pin: str


@router.post("/login")
async def login(body: LoginIn, request: Request, db: AsyncIOMotorDatabase = Depends(get_db)):
    ip = client_ip(request)
    enforce_rate(f"login:{ip}", 10, 60)        # tebak-tebakan PIN dari satu IP
    enforce_rate(f"loginh:{ip}", 60, 3600)
    try:
        return await admin_login(db, body.name.strip(), body.pin.strip())
    except HTTPException as e:
        # Jejak keamanan: login gagal dicatat dengan IP (tanpa PIN) agar percobaan tebak-tebakan terlihat di log
        import logging
        logging.getLogger("security").warning("login gagal status=%s nama=%r ip=%s xff_hops=%d", e.status_code, body.name.strip()[:40], ip,
                                              len([x for x in (request.headers.get("x-forwarded-for") or "").split(",") if x.strip()]))
        raise


@router.post("/logout")
async def logout(request: Request, user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    token = (request.headers.get("authorization") or "").split(" ", 1)[-1].strip()
    await db.admin_sessions.delete_one({"token": token})
    return {"ok": True}


@router.get("/me")
async def me(user: dict = Depends(current_admin)):
    return admin_public(user)


@router.get("/updates")
async def updates(user: dict = Depends(current_admin)):
    """Riwayat pembaruan sistem + mana yang belum dibaca admin ini."""
    from ..changelog import CHANGELOG, LATEST_ID
    seen = int(user.get("updatesSeen") or 0)
    return {"latest": LATEST_ID, "seen": seen, "unread": sum(1 for e in CHANGELOG if e["id"] > seen),
            "items": [{**e, "isNew": e["id"] > seen} for e in CHANGELOG]}


@router.post("/updates/seen")
async def updates_seen(user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    from ..changelog import LATEST_ID
    await db.admin_users.update_one({"_id": user["_id"]}, {"$set": {"updatesSeen": LATEST_ID}})
    return {"ok": True, "seen": LATEST_ID}


@router.get("/meta")
async def meta(user: dict = Depends(current_admin)):
    return {"areas": list(AREAS), "roles": list(ADMIN_ROLES), "publicBaseUrl": config.public_base_url}


@router.get("/preview-config")
async def preview_config(user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    """Pengaturan program yang sedang aktif, untuk mode Pratinjau Customer (data dummy, tanpa tulis DB)."""
    from ..db import FEEDBACK_TAGS, PRODUCT_TAGS, PRODUCT_TAGS_BY_GROUP, SERVICE_TAGS, SERVICE_TAGS_BY_GROUP, SOURCES
    s = await get_settings(db)
    return {
        "settings": {k: s[k] for k in ("stampsPerReward", "rewardTitle", "rewardValueRp", "rewardTiers", "welcomeVoucher", "joinGift", "rewardRedeemAfterDays",
                                       "rewardVoucherValidDays", "redeemCountdownSec", "feedbackPrompt", "feedbackRequired",
                                       "activePromoCode", "activePromoQuestion")},
        "meta": {"sources": list(SOURCES), "feedbackTags": list(FEEDBACK_TAGS), "productTags": list(PRODUCT_TAGS), "serviceTags": list(SERVICE_TAGS),
                 "productTagsByGroup": {k: list(v) for k, v in PRODUCT_TAGS_BY_GROUP.items()},
                 "serviceTagsByGroup": {k: list(v) for k, v in SERVICE_TAGS_BY_GROUP.items()},
                 "ratingScale": RATING_SCALE, "ratingGroups": RATING_GROUPS},
        "program": program_status(s),
    }


# ---------- Ringkasan ----------

@router.get("/summary")
async def summary(
    from_: str | None = Query(default=None, alias="from"), to: str | None = None, area: str | None = None,
    user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db),
):
    from_, to = day_range(from_, to, 29)
    data = await analytics.summary(db, from_, to, area, area_filter(user))
    if not can_see_full_phone(user):
        for f in data["flagged"]:
            f["phone"] = mask_phone(f["phone"])
    data["velocity"] = await analytics.velocity_alerts(db)
    data["program"] = program_status(await get_settings(db))
    return data


# ---------- Outlet ----------

class OutletIn(BaseModel):
    code: str = Field(min_length=2, max_length=20)
    name: str = Field(min_length=2, max_length=80)
    area: str
    city: str | None = None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    priceZone: str = "bandung"
    active: bool = True


class TxIn(BaseModel):
    day: str
    transactions: int | None = Field(ge=0, default=None)
    revenue: int | None = Field(ge=0, default=None)
    rewardsGiven: int | None = Field(ge=0, default=None)  # hadiah gratis yang benar-benar keluar (laporan Ops)


@router.get("/outlets")
async def list_outlets(user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    return [outlet_admin(o) async for o in db.outlets.find(area_filter(user)).sort("code", 1)]


@router.post("/outlets")
async def create_outlet(body: OutletIn, user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    if body.area not in AREAS:
        raise HTTPException(422, {"code": "bad_area", "message": "Area tidak dikenal."})
    if await db.outlets.find_one({"code": body.code.upper()}):
        raise HTTPException(409, {"code": "dup_code", "message": "Kode outlet sudah ada."})
    doc = {"_id": new_id("out"), **body.model_dump(), "code": body.code.upper(), "qrToken": new_qr_token(),
           "oldTokens": [], "createdAt": iso(now_utc())}
    await db.outlets.insert_one(doc)
    await audit(db, user, "outlet.create", doc["_id"], {"code": doc["code"]})
    return outlet_admin(doc)


@router.put("/outlets/{outlet_id}")
async def update_outlet(outlet_id: str, body: OutletIn, user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    o = await db.outlets.find_one({"_id": outlet_id})
    if not o:
        raise HTTPException(404, {"code": "not_found", "message": "Outlet tidak ditemukan."})
    dup = await db.outlets.find_one({"code": body.code.upper(), "_id": {"$ne": outlet_id}})
    if dup:
        raise HTTPException(409, {"code": "dup_code", "message": "Kode outlet sudah ada."})
    await db.outlets.update_one({"_id": outlet_id}, {"$set": {**body.model_dump(), "code": body.code.upper()}})
    await audit(db, user, "outlet.update", outlet_id, body.model_dump())
    return outlet_admin(await db.outlets.find_one({"_id": outlet_id}))


@router.get("/outlets/{outlet_id}")
async def outlet_detail(outlet_id: str, from_: str | None = Query(default=None, alias="from"), to: str | None = None,
                        user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    o = await db.outlets.find_one({"_id": outlet_id, **area_filter(user)})
    if not o:
        raise HTTPException(404, {"code": "not_found", "message": "Outlet tidak ditemukan."})
    from_, to = day_range(from_, to, 29)
    detail = await analytics.outlet_detail(db, o, from_, to)
    return {"outlet": outlet_admin(o), **detail}


@router.post("/outlets/{outlet_id}/rotate-qr")
async def rotate_qr(outlet_id: str, user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    o = await db.outlets.find_one({"_id": outlet_id})
    if not o:
        raise HTTPException(404, {"code": "not_found", "message": "Outlet tidak ditemukan."})
    token = new_qr_token()
    await db.outlets.update_one({"_id": outlet_id}, {"$set": {"qrToken": token, "qrRotatedAt": iso(now_utc())},
                                                    "$push": {"oldTokens": o["qrToken"]}})
    await audit(db, user, "outlet.rotate_qr", outlet_id, {"old": o["qrToken"], "new": token})
    return outlet_admin(await db.outlets.find_one({"_id": outlet_id}))


@router.post("/outlets/{outlet_id}/transactions")
async def set_transactions(outlet_id: str, body: TxIn, user: dict = Depends(WRITE), db: AsyncIOMotorDatabase = Depends(get_db)):
    o = await db.outlets.find_one({"_id": outlet_id, **area_filter(user)})
    if not o:
        raise HTTPException(404, {"code": "not_found", "message": "Outlet tidak ditemukan."})
    day = parse_day(body.day, today_wib())
    upd = {k: v for k, v in body.model_dump().items() if k != "day" and v is not None}
    await db.outlet_transactions.update_one(
        {"outletId": outlet_id, "day": day},
        {"$set": {**upd, "updatedBy": user["name"], "updatedAt": iso(now_utc())}},
        upsert=True,
    )
    return {"ok": True}


# ---------- Lapis 3: nomor crew & rekonsiliasi hadiah ----------

class StaffIn(BaseModel):
    phone: str
    name: str | None = Field(default=None, max_length=60)
    outletCode: str | None = None
    note: str | None = Field(default=None, max_length=120)


@router.get("/staff")
async def list_staff(user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    return [{**s, "id": s.pop("_id")} async for s in db.staff_numbers.find({}).sort("addedAt", -1)]


@router.post("/staff")
async def add_staff(body: StaffIn, user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    phone = normalize_phone(body.phone)
    if not phone:
        raise HTTPException(422, {"code": "bad_phone", "message": "Nomor tidak valid."})
    if await db.staff_numbers.find_one({"phone": phone}):
        raise HTTPException(409, {"code": "dup", "message": "Nomor sudah terdaftar sebagai crew."})
    doc = {"_id": new_id("stf"), "phone": phone, "name": body.name, "outletCode": (body.outletCode or "").upper() or None,
           "note": body.note, "addedBy": user["name"], "addedAt": iso(now_utc())}
    await db.staff_numbers.insert_one(doc)
    # Member yang sudah ada dengan nomor ini: tandai staff, voucher yang belum dipakai dihanguskan
    m = await db.members.find_one({"phone": phone})
    if m:
        await db.members.update_one({"_id": m["_id"]}, {"$set": {"isStaff": True}})
        await db.stamps.update_many({"memberId": m["_id"]}, {"$set": {"isStaff": True}})
        await db.vouchers.update_many({"memberId": m["_id"], "status": {"$in": ["active", "scheduled"]}}, {"$set": {"status": "expired", "note": "staff"}})
    await audit(db, user, "staff.add", doc["_id"], {"phone": phone, "name": body.name})
    doc["id"] = doc.pop("_id")
    return doc


@router.delete("/staff/{staff_id}")
async def remove_staff(staff_id: str, user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    s = await db.staff_numbers.find_one({"_id": staff_id})
    if not s:
        raise HTTPException(404, {"code": "not_found", "message": "Tidak ditemukan."})
    await db.staff_numbers.delete_one({"_id": staff_id})
    await db.members.update_one({"phone": s["phone"]}, {"$set": {"isStaff": False}})
    await audit(db, user, "staff.remove", staff_id, {"phone": s["phone"]})
    return {"ok": True}


@router.get("/reconciliation")
async def reconciliation(from_: str | None = Query(default=None, alias="from"), to: str | None = None,
                         user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    from_, to = day_range(from_, to, 13)
    data = await analytics.reconciliation(db, from_, to, area_filter(user))
    alerts = [{**a, "id": a.pop("_id")} async for a in db.alerts.find({"day": {"$gte": from_, "$lte": to}}).sort("at", -1).limit(100)]
    for a in alerts:
        a.pop("memberId", None)
    return {**data, "alerts": alerts, "from": from_, "to": to}


@router.get("/outlets/{outlet_id}/sticker.pdf")
async def sticker(outlet_id: str, variant: str = "a6", user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    o = await db.outlets.find_one({"_id": outlet_id, **area_filter(user)})
    if not o:
        raise HTTPException(404, {"code": "not_found", "message": "Outlet tidak ditemukan."})
    settings = await get_settings(db)
    fn = tentcard_pdf if variant == "tent" else sticker_pdf
    pdf = fn(o, outlet_url(o["qrToken"]), settings)
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="stiker-{o["code"]}-{variant}.pdf"'})


@router.get("/stickers.zip")
async def stickers_zip(area: str | None = None, user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    q = area_filter(user)
    if area:
        q["area"] = area
    settings = await get_settings(db)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        async for o in db.outlets.find({**q, "active": True}):
            z.writestr(f"stiker-{o['code']}.pdf", sticker_pdf(o, outlet_url(o["qrToken"]), settings))
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="stiker-{area or "semua"}.zip"'})


@router.post("/outlets/import")
async def import_outlets(file: UploadFile, user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    """CSV: code,name,area,city,address,lat,lng,priceZone (koma atau titik koma)."""
    try:
        raw = (await file.read()).decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(422, {"code": "bad_file", "message": "File harus CSV teks (UTF-8)."})
    try:
        dialect = csv.Sniffer().sniff(raw[:2048], delimiters=";,")
    except csv.Error:
        dialect = csv.excel if raw.count(",") >= raw.count(";") else csv.excel_tab
        dialect = type("D", (csv.excel,), {"delimiter": "," if raw.count(",") >= raw.count(";") else ";"})
    reader = csv.DictReader(io.StringIO(raw), dialect=dialect)
    if not reader.fieldnames or "code" not in [f.strip() for f in reader.fieldnames]:
        raise HTTPException(422, {"code": "bad_header", "message": "Header CSV harus memuat kolom code, name, area."})
    created, updated, errors = 0, 0, []
    for i, row in enumerate(reader, start=2):
        row = {(k or "").strip(): (v or "").strip() for k, v in row.items()}
        code = row.get("code", "").upper()
        if not code or not row.get("name") or row.get("area") not in AREAS:
            errors.append(f"Baris {i}: code/name/area tidak valid")
            continue
        try:
            lat = float(row["lat"].replace(",", ".")) if row.get("lat") else None
            lng = float(row["lng"].replace(",", ".")) if row.get("lng") else None
        except ValueError:
            errors.append(f"Baris {i}: lat/lng bukan angka")
            continue
        doc = {
            "name": row["name"], "area": row["area"], "city": row.get("city") or row["area"], "address": row.get("address"),
            "lat": lat, "lng": lng,
            "priceZone": row.get("priceZone") or ("bandung" if row["area"] == "Bandung" else "jabodetabek"), "active": True,
        }
        existing = await db.outlets.find_one({"code": code})
        if existing:
            await db.outlets.update_one({"_id": existing["_id"]}, {"$set": doc})
            updated += 1
        else:
            await db.outlets.insert_one({"_id": new_id("out"), "code": code, **doc, "qrToken": new_qr_token(), "oldTokens": [], "createdAt": iso(now_utc())})
            created += 1
    await audit(db, user, "outlet.import", None, {"created": created, "updated": updated})
    return {"created": created, "updated": updated, "errors": errors}


# ---------- Member ----------

@router.get("/members")
async def list_members(q: str | None = None, flagged: bool = False, page: int = 1, size: int = 50,
                       user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    query: dict = {"deletedAt": {"$exists": False}}
    af = area_filter(user)
    if af:
        ids = [o["_id"] async for o in db.outlets.find(af, {"_id": 1})]
        query["firstOutletId"] = {"$in": ids}
    if q:
        phone = normalize_phone(q)
        if phone:
            query["phone"] = phone
        else:
            import re as _re
            query["$or"] = [{"name": {"$regex": _re.escape(q), "$options": "i"}}, {"phone": {"$regex": _re.escape(q)}}]
    page, size = max(1, page), min(max(1, size), 200)
    total = await db.members.count_documents(query)
    cur = db.members.find(query).sort("lastVisitAt", -1).skip((page - 1) * size).limit(size)
    full = can_see_full_phone(user)
    return {"total": total, "page": page, "items": [member_admin(m, full) async for m in cur]}


@router.get("/members/{member_id}")
async def member_detail(member_id: str, user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    m = await db.members.find_one({"_id": member_id})
    if not m:
        raise HTTPException(404, {"code": "not_found", "message": "Member tidak ditemukan."})
    outlets = {o["_id"]: o["name"] async for o in db.outlets.find({}, {"name": 1})}
    stamps = [{"at": s["at"], "outlet": outlets.get(s["outletId"], s.get("outletCode")), "granted": s["granted"],
               "reason": s.get("reason"), "flags": s.get("flags", []), "distanceM": s.get("distanceM"), "promoCode": s.get("promoCode")}
              async for s in db.stamps.find({"memberId": member_id}).sort("at", -1).limit(100)]
    vouchers = [voucher_public(v) async for v in db.vouchers.find({"memberId": member_id}).sort("createdAt", -1)]
    feedback = [{"at": f["at"], "outlet": outlets.get(f["outletId"]), "rating": f.get("rating"), "service": f.get("service"),
                 "tag": ", ".join(f.get("tags") or ([f["tag"]] if f.get("tag") else [])), "comment": f.get("comment")}
                async for f in db.feedback.find({"memberId": member_id}).sort("at", -1)]
    return {"member": member_admin(m, can_see_full_phone(user)), "stamps": stamps, "vouchers": vouchers, "feedback": feedback}


class AdjustIn(BaseModel):
    delta: int = Field(ge=-5, le=5)
    reason: str = Field(min_length=3, max_length=200)


class ManualVoucherIn(BaseModel):
    title: str = Field(min_length=3, max_length=80)
    valueRp: int = Field(ge=0)
    minSpendRp: int = Field(ge=0, default=0)
    validDays: int = Field(ge=1, le=90, default=14)
    reason: str = Field(min_length=3, max_length=200)


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=200)


@router.post("/members/{member_id}/adjust-stamps")
async def adjust_stamps(member_id: str, body: AdjustIn, user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    m = await db.members.find_one({"_id": member_id})
    if not m:
        raise HTTPException(404, {"code": "not_found", "message": "Member tidak ditemukan."})
    settings = await get_settings(db)
    new_active = int(m.get("stampsActive", 0)) + body.delta
    reward = None
    if new_active >= int(settings["stampsPerReward"]):
        reward = await create_reward_voucher(db, member_id, settings)
        new_active -= int(settings["stampsPerReward"])
    new_active = max(0, new_active)
    await db.members.update_one({"_id": member_id}, {"$set": {"stampsActive": new_active}, "$inc": {"stampsTotal": max(body.delta, 0)}})
    await audit(db, user, "member.adjust_stamps", member_id, {"delta": body.delta, "reason": body.reason, "reward": bool(reward)})
    return {"ok": True, "stampsActive": new_active, "rewardIssued": bool(reward)}


@router.post("/members/{member_id}/voucher")
async def manual_voucher(member_id: str, body: ManualVoucherIn, user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    if not await db.members.find_one({"_id": member_id}):
        raise HTTPException(404, {"code": "not_found", "message": "Member tidak ditemukan."})
    today = today_wib()
    doc = {"_id": new_id("vch"), "memberId": member_id, "type": "campaign", "title": body.title, "valueRp": body.valueRp,
           "minSpendRp": body.minSpendRp, "validFrom": today, "validTo": add_days(today, body.validDays), "status": "active",
           "campaignCode": "MANUAL", "createdAt": iso(now_utc()), "createdBy": user["name"]}
    await db.vouchers.insert_one(doc)
    await audit(db, user, "member.manual_voucher", member_id, {"title": body.title, "reason": body.reason})
    return voucher_public(doc)


@router.post("/members/{member_id}/block")
async def block_member(member_id: str, body: ReasonIn, user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    m = await db.members.find_one({"_id": member_id})
    if not m:
        raise HTTPException(404, {"code": "not_found", "message": "Member tidak ditemukan."})
    new_val = not m.get("blocked", False)
    await db.members.update_one({"_id": member_id}, {"$set": {"blocked": new_val}})
    await audit(db, user, "member.block" if new_val else "member.unblock", member_id, {"reason": body.reason})
    return {"ok": True, "blocked": new_val}


@router.delete("/members/{member_id}")
async def delete_member(member_id: str, reason: str = Query(min_length=3), user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    """Hapus = anonimkan (nomor diganti hash, perangkat dilepas); stamp agregat tetap untuk statistik."""
    m = await db.members.find_one({"_id": member_id})
    if not m:
        raise HTTPException(404, {"code": "not_found", "message": "Member tidak ditemukan."})
    from ..services.privacy import erase_member
    await erase_member(db, m, user["name"])
    await audit(db, user, "member.delete", member_id, {"reason": reason})
    return {"ok": True}


# ---------- Voucher & campaign ----------

class CampaignIn(BaseModel):
    code: str = Field(min_length=2, max_length=20)
    title: str = Field(min_length=3, max_length=80)
    valueRp: int = Field(ge=0)
    minSpendRp: int = Field(ge=0, default=0)
    validFrom: str
    validTo: str
    segment: str = "semua"  # semua | area | dorman30 | minVisits | nomor
    area: str | None = None
    minVisits: int | None = None
    maxIssue: int | None = Field(default=None, ge=1, le=100000)  # batas jumlah terbit (member terbaru kunjungannya didahulukan)
    phones: str | None = Field(default=None, max_length=20000)   # segmen "nomor": daftar 08xxx dipisah baris/koma


@router.get("/vouchers/stats")
async def voucher_stats(user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    out: dict = {}
    async for row in db.vouchers.aggregate([{"$group": {"_id": {"type": "$type", "status": "$status"}, "n": {"$sum": 1}}}]):
        out.setdefault(row["_id"]["type"], {})[row["_id"]["status"]] = row["n"]
    campaigns = [c async for c in db.campaigns.find({}).sort("createdAt", -1)]
    for c in campaigns:
        c["id"] = c.pop("_id")
        c["used"] = await db.vouchers.count_documents({"campaignCode": c["code"], "status": "used"})
        c["activeLeft"] = await db.vouchers.count_documents({"campaignCode": c["code"], "status": {"$in": ["active", "scheduled"]}})
    return {"byType": out, "campaigns": campaigns}


@router.post("/campaigns")
async def create_campaign(body: CampaignIn, user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    code = body.code.upper()
    vf, vt = parse_day(body.validFrom, today_wib()), parse_day(body.validTo, today_wib())
    if vt < vf:
        raise HTTPException(422, {"code": "bad_range", "message": "Tanggal 'sampai' harus setelah 'mulai'."})
    if body.segment == "area" and body.area not in AREAS:
        raise HTTPException(422, {"code": "bad_area", "message": "Pilih area untuk segmen area."})
    if await db.campaigns.find_one({"code": code}):
        raise HTTPException(409, {"code": "dup", "message": "Kode campaign sudah ada."})
    q: dict = {"blocked": {"$ne": True}, "optIn": True}
    not_found: list[str] = []
    if body.segment == "area":
        ids = [o["_id"] async for o in db.outlets.find({"area": body.area}, {"_id": 1})]
        q["firstOutletId"] = {"$in": ids}
    elif body.segment == "dorman30":
        q["lastVisitAt"] = {"$lt": add_days(today_wib(), -30)}
    elif body.segment == "minVisits":
        q["visits"] = {"$gte": int(body.minVisits or 1)}
    elif body.segment == "nomor":
        import re as _re
        raw = [x for x in _re.split(r"[\s,;]+", body.phones or "") if x]
        phones = []
        for x in raw:
            n = normalize_phone(x)
            if n and n not in phones:
                phones.append(n)
        if not phones:
            raise HTTPException(422, {"code": "no_phones", "message": "Isi minimal satu nomor 08xxxxxxxx."})
        q = {"phone": {"$in": phones}}  # nomor tertentu: abaikan opt-in/blokir, ini kiriman langsung
        found = {m["phone"] async for m in db.members.find(q, {"phone": 1})}
        not_found = [p for p in phones if p not in found]
    cur = db.members.find(q, {"_id": 1}).sort("lastVisitAt", -1)
    if body.maxIssue:
        cur = cur.limit(int(body.maxIssue))
    member_ids = [m["_id"] async for m in cur]
    camp = {"_id": new_id("cmp"), **body.model_dump(exclude={"phones"}), "code": code, "validFrom": vf, "validTo": vt,
            "issued": len(member_ids), "notFound": not_found, "createdAt": iso(now_utc()), "createdBy": user["name"]}
    await db.campaigns.insert_one(camp)
    n = await create_campaign_vouchers(db, camp, member_ids)
    await audit(db, user, "campaign.create", camp["_id"], {"code": code, "issued": n, "segment": body.segment})
    camp["id"] = camp.pop("_id")
    return camp


@router.post("/campaigns/{campaign_id}/revoke")
async def revoke_campaign(campaign_id: str, body: ReasonIn, user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    """Tarik campaign: voucher yang belum dipakai (aktif/terjadwal) dihanguskan; yang sudah ditukar tetap tercatat."""
    camp = await db.campaigns.find_one({"_id": campaign_id})
    if not camp:
        raise HTTPException(404, {"code": "not_found", "message": "Campaign tidak ditemukan."})
    res = await db.vouchers.update_many(
        {"campaignCode": camp["code"], "status": {"$in": ["active", "scheduled"]}},
        {"$set": {"status": "expired", "revokedAt": iso(now_utc()), "revokedBy": user["name"], "note": body.reason}},
    )
    await db.campaigns.update_one({"_id": campaign_id}, {"$set": {"revokedAt": iso(now_utc()), "revokedBy": user["name"], "revokeReason": body.reason}})
    await audit(db, user, "campaign.revoke", campaign_id, {"code": camp["code"], "revoked": res.modified_count, "reason": body.reason})
    return {"ok": True, "revoked": res.modified_count}


@router.delete("/campaigns/{campaign_id}")
async def delete_campaign(campaign_id: str, reason: str = Query(min_length=3), user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    """Hapus campaign beserta vouchernya — hanya bila belum ada yang ditukar (jejak penukaran tidak boleh hilang)."""
    camp = await db.campaigns.find_one({"_id": campaign_id})
    if not camp:
        raise HTTPException(404, {"code": "not_found", "message": "Campaign tidak ditemukan."})
    used = await db.vouchers.count_documents({"campaignCode": camp["code"], "status": "used"})
    if used:
        raise HTTPException(409, {"code": "has_used", "message": f"{used} voucher sudah ditukar — gunakan 'Tarik' agar riwayat penukaran tetap ada."})
    res = await db.vouchers.delete_many({"campaignCode": camp["code"]})
    await db.campaigns.delete_one({"_id": campaign_id})
    await audit(db, user, "campaign.delete", campaign_id, {"code": camp["code"], "deleted": res.deleted_count, "reason": reason})
    return {"ok": True, "deleted": res.deleted_count}


@router.post("/vouchers/{voucher_id}/void")
async def void_voucher(voucher_id: str, body: ReasonIn, user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    """Hanguskan satu voucher member (mis. salah terbit). Voucher yang sudah ditukar tidak bisa dihanguskan."""
    v = await db.vouchers.find_one({"_id": voucher_id})
    if not v:
        raise HTTPException(404, {"code": "not_found", "message": "Voucher tidak ditemukan."})
    if v["status"] == "used":
        raise HTTPException(409, {"code": "used", "message": "Voucher sudah ditukar, tidak bisa dihanguskan."})
    await db.vouchers.update_one({"_id": voucher_id}, {"$set": {"status": "expired", "revokedAt": iso(now_utc()), "revokedBy": user["name"], "note": body.reason}})
    await audit(db, user, "voucher.void", voucher_id, {"memberId": v["memberId"], "title": v["title"], "reason": body.reason})
    return {"ok": True}


class WipeIn(BaseModel):
    confirm: str


@router.post("/wipe-test-data")
async def wipe_test_data(body: WipeIn, user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    """Hapus data uji sebelum pilot: member, stamp, voucher, feedback, campaign, alert, transaksi outlet, kunci.
    Outlet, akun admin, nomor crew, dan pengaturan dipertahankan. Hanya Manager; konfirmasi ketik HAPUS."""
    if body.confirm.strip().upper() != "HAPUS":
        raise HTTPException(422, {"code": "confirm", "message": "Ketik HAPUS untuk konfirmasi."})
    removed = {}
    for coll in ["members", "stamps", "vouchers", "feedback", "campaigns", "alerts", "outlet_transactions", "stamp_locks", "job_log"]:
        res = await db[coll].delete_many({})
        removed[coll] = res.deleted_count
    await audit(db, user, "data.wipe_test", None, removed)
    return {"ok": True, "removed": removed}


# ---------- Rating ----------

@router.get("/feedback")
async def list_feedback(from_: str | None = Query(default=None, alias="from"), to: str | None = None, max_rating: int | None = None,
                        user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    from_, to = day_range(from_, to, 29)
    q: dict = {"at": wib_range(from_, to), **area_filter(user)}
    if max_rating:
        q["rating"] = {"$lte": max_rating, "$ne": None}
    outlets = {o["_id"]: o["name"] async for o in db.outlets.find({}, {"name": 1})}
    items, per_outlet, dist, dist_s, tags = [], {}, {i: 0 for i in range(1, 6)}, {i: 0 for i in range(1, 6)}, {}
    groups = {"puas": 0, "biasa": 0, "tidak_puas": 0}
    groups_s = {"puas": 0, "biasa": 0, "tidak_puas": 0}
    async for f in db.feedback.find(q).sort("at", -1).limit(1000):
        ftags = f.get("tags") or ([f["tag"]] if f.get("tag") else [])
        items.append({"at": f["at"], "outlet": outlets.get(f["outletId"]), "area": f.get("area"), "rating": f.get("rating"),
                      "service": f.get("service"), "tags": ftags, "comment": f.get("comment")})
        po = per_outlet.setdefault(f["outletId"], {"outlet": outlets.get(f["outletId"]), "n": 0, "sum": 0, "ns": 0, "sums": 0, "puas": 0, "total": 0})
        po["total"] += 1
        if f.get("rating"):
            po["n"] += 1
            po["sum"] += f["rating"]
            po["puas"] += 1 if f["rating"] >= 4 else 0
            dist[f["rating"]] += 1
            groups[rating_group(f["rating"])] += 1
        if f.get("service"):
            po["ns"] += 1
            po["sums"] += f["service"]
            dist_s[f["service"]] += 1
            groups_s[rating_group(f["service"])] += 1
        for t in ftags:
            tags[t] = tags.get(t, 0) + 1
    per = sorted(({"outlet": v["outlet"], "n": v["total"], "avg": round(v["sum"] / v["n"], 2) if v["n"] else None,
                   "avgService": round(v["sums"] / v["ns"], 2) if v["ns"] else None, "csatPct": round(v["puas"] / v["n"] * 100, 1) if v["n"] else None}
                  for v in per_outlet.values()), key=lambda r: -r["n"])
    return {"items": items, "perOutlet": per, "distribution": dist, "distributionService": dist_s,
            "groups": groups, "groupsService": groups_s, "tags": tags, "scale": RATING_SCALE, "groupLabels": RATING_GROUPS}


# ---------- Pengaturan & admin users ----------

@router.get("/settings")
async def read_settings(user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    s = await get_settings(db)
    s.pop("_id", None)
    s["_program"] = program_status(s)
    return s


def _flatten(d: dict, prefix: str = "") -> dict:
    out = {}
    for k, v in d.items():
        if k == "_id":
            continue
        if isinstance(v, dict):
            out.update(_flatten(v, f"{prefix}{k}."))
        else:
            out[f"{prefix}{k}"] = v
    return out


def _join_gift_update(body: dict, current: dict) -> dict:
    jg = {**current, **{k: v for k, v in body.items() if k in DEFAULT_SETTINGS["joinGift"]}}
    jg["enabled"] = bool(jg.get("enabled"))
    if jg.get("kind") not in ("discount", "product"):
        raise HTTPException(422, {"code": "bad_join_gift", "message": "Bentuk hadiah gabung harus potongan atau gratis produk."})
    try:
        for k in ("valueRp", "minSpendRp", "perOutletPerDay"):
            jg[k] = int(jg.get(k) or 0)
    except (TypeError, ValueError):
        raise HTTPException(422, {"code": "bad_join_gift", "message": "Nilai, minimal belanja, dan kuota hadiah gabung harus angka."})
    if min(jg["valueRp"], jg["minSpendRp"], jg["perOutletPerDay"]) < 0:
        raise HTTPException(422, {"code": "bad_join_gift", "message": "Angka hadiah gabung tidak boleh negatif."})
    opts = jg.get("options") or []
    if isinstance(opts, str):
        opts = opts.split(",")
    jg["options"] = list(dict.fromkeys(str(o).strip()[:40] for o in opts if str(o).strip()))[:6]
    jg["title"] = str(jg.get("title") or "").strip()[:60]
    if jg["enabled"]:
        if jg["kind"] == "discount":
            if jg["valueRp"] <= 0:
                raise HTTPException(422, {"code": "bad_join_gift", "message": "Isi nilai potongan hadiah gabung."})
            if jg["minSpendRp"] and jg["minSpendRp"] <= jg["valueRp"]:
                raise HTTPException(422, {"code": "bad_join_gift", "message": "Minimal belanja harus lebih besar dari nilai potongan."})
            jg["options"] = []
            jg["title"] = jg["title"] or "Potongan gabung"
        else:
            if not jg["title"]:
                raise HTTPException(422, {"code": "bad_join_gift", "message": "Isi nama produk gratis untuk hadiah gabung."})
            if len(jg["options"]) == 1:
                raise HTTPException(422, {"code": "bad_join_gift", "message": "Pilihan menu hadiah gabung minimal 2 (atau kosongkan)."})
            jg["minSpendRp"] = 0
    return jg


def _tiers_text(tiers) -> str:
    return " | ".join(f"{t['stamps']}: {t['title']}" + (f" ({'/'.join(t['options'])})" if t.get("options") else "") for t in tiers or [])


def _tiers_update(body: dict, current: dict) -> dict:
    """Validasi & simpan tangga hadiah. Tingkat terakhir = panjang kartu; kolom lama ikut disamakan."""
    if "rewardTiers" in body:
        raw = body.get("rewardTiers") or []
        if not isinstance(raw, list) or not raw:
            raise HTTPException(422, {"code": "bad_tiers", "message": "Minimal satu tingkat hadiah."})
        if len(raw) > 6:
            raise HTTPException(422, {"code": "bad_tiers", "message": "Maksimal 6 tingkat hadiah."})
        tiers = []
        for t in raw:
            try:
                st, title, val = int(t.get("stamps")), str(t.get("title") or "").strip()[:60], int(t.get("valueRp") or 0)
            except (TypeError, ValueError, AttributeError):
                raise HTTPException(422, {"code": "bad_tiers", "message": "Jumlah stamp dan nilai hadiah harus angka."})
            opts = t.get("options") or []
            if isinstance(opts, str):
                opts = opts.split(",")
            opts = list(dict.fromkeys(str(o).strip()[:40] for o in opts if str(o).strip()))[:6]
            if st < 1 or st > 12:
                raise HTTPException(422, {"code": "bad_tiers", "message": "Jumlah stamp per tingkat harus 1–12."})
            if not title:
                raise HTTPException(422, {"code": "bad_tiers", "message": "Nama hadiah tiap tingkat wajib diisi."})
            if val < 0:
                raise HTTPException(422, {"code": "bad_tiers", "message": "Nilai hadiah tidak boleh negatif."})
            if len(opts) == 1:
                raise HTTPException(422, {"code": "bad_tiers", "message": f"Pilihan menu di stamp ke-{st} minimal 2 (atau kosongkan)."})
            tiers.append({"stamps": st, "title": title, "options": opts, "valueRp": val})
        tiers.sort(key=lambda t: t["stamps"])
        if len({t["stamps"] for t in tiers}) != len(tiers):
            raise HTTPException(422, {"code": "bad_tiers", "message": "Dua tingkat tidak boleh di jumlah stamp yang sama."})
    elif any(k in body for k in ("stampsPerReward", "rewardTitle", "rewardValueRp")):
        # Cara lama (hanya hadiah utama): ubah tingkat terakhir, buang tingkat yang melewati panjang kartu baru
        try:
            per = int(body.get("stampsPerReward", current["stampsPerReward"]))
            val = int(body.get("rewardValueRp", current["rewardValueRp"]) or 0)
        except (TypeError, ValueError):
            raise HTTPException(422, {"code": "bad_value", "message": "stampsPerReward dan rewardValueRp harus angka."})
        last = {"stamps": per, "title": str(body.get("rewardTitle", current["rewardTitle"])).strip(), "options": current["rewardTiers"][-1].get("options", []), "valueRp": val}
        tiers = [t for t in current["rewardTiers"][:-1] if t["stamps"] < per] + [last]
    else:
        return {}
    if tiers[-1]["stamps"] < 2:
        raise HTTPException(422, {"code": "bad_value", "message": "stampsPerReward minimal 2."})
    return {"rewardTiers": tiers if len(tiers) > 1 or tiers[0]["options"] else [],
            "stampsPerReward": tiers[-1]["stamps"], "rewardTitle": tiers[-1]["title"], "rewardValueRp": tiers[-1]["valueRp"]}


def _settings_diff(before: dict, after: dict) -> list[dict]:
    before, after = {**before, "rewardTiers": _tiers_text(before.get("rewardTiers"))}, {**after, "rewardTiers": _tiers_text(after.get("rewardTiers"))}
    before.pop("officialProgram", None); after.pop("officialProgram", None)
    b, a = _flatten(before), _flatten(after)
    return [{"key": k, "label": SETTING_LABELS.get(k, k), "from": b.get(k), "to": a.get(k)} for k in a if b.get(k) != a.get(k)]


@router.put("/settings")
async def write_settings(body: dict, user: dict = Depends(LEAD), db: AsyncIOMotorDatabase = Depends(get_db)):
    allowed = {k for k in DEFAULT_SETTINGS if k != "_id"}
    upd = {k: v for k, v in body.items() if k in allowed}
    if "welcomeVoucher" in upd:
        upd["welcomeVoucher"] = {**DEFAULT_SETTINGS["welcomeVoucher"], **(upd["welcomeVoucher"] or {})}
    if "joinGift" in upd:
        upd["joinGift"] = _join_gift_update(upd["joinGift"] or {}, (await get_settings(db))["joinGift"])
    for k in ("stampsPerReward", "maxStampsPerOutletPerDay", "maxStampsPerDay", "minMinutesBetweenStamps", "geofenceM",
              "noLocationStampsPer7d", "retentionInactiveMonths", "rewardVoucherValidDays", "redeemCountdownSec", "rewardRedeemAfterDays", "maxRedemptionsPerOutletPerDay"):
        if k in upd:
            try:
                upd[k] = int(upd[k])
            except (TypeError, ValueError):
                raise HTTPException(422, {"code": "bad_value", "message": f"{k} harus angka."})
    upd.update(_tiers_update(body, await get_settings(db)))
    if upd.get("geofenceMode", "tolak") not in ("tolak", "tandai"):
        raise HTTPException(422, {"code": "bad_value", "message": "geofenceMode harus 'tolak' atau 'tandai'."})
    for k in ("noLocationStampsPer7d", "retentionInactiveMonths", "geofenceM"):
        if upd.get(k, 0) < 0:
            raise HTTPException(422, {"code": "bad_value", "message": f"{k} tidak boleh negatif."})
    if upd.get("stampsPerReward", 5) < 2:
        raise HTTPException(422, {"code": "bad_value", "message": "stampsPerReward minimal 2."})
    before = await get_settings(db)
    await db.settings.update_one({"_id": "main"}, {"$set": upd}, upsert=True)
    s = await get_settings(db)
    await audit(db, user, "settings.update", None, {"changes": _settings_diff(before, s)})
    s.pop("_id", None)
    s["_program"] = program_status(s)
    return s


class AdminUserIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    role: str
    areas: list[str] = []
    pin: str | None = None
    email: str | None = None
    title: str | None = Field(default=None, max_length=60)  # jabatan, mis. Marketing Manager (hanya label; akses ditentukan role)


async def _clean_email(db: AsyncIOMotorDatabase, email: str | None, exclude_id: str | None = None) -> str | None:
    """Email akun admin: dipakai untuk login, jadi wajib (di produksi), valid, dan unik."""
    import re as _re
    email = (email or "").strip().lower() or None
    if not email:
        if config.require_admin_email:
            raise HTTPException(422, {"code": "email_required", "message": "Email wajib diisi. Email dipakai untuk login."})
        return None
    if not _re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]{2,}", email) or len(email) > 120:
        raise HTTPException(422, {"code": "bad_email", "message": "Format email tidak valid."})
    q: dict = {"email": {"$regex": f"^{_re.escape(email)}$", "$options": "i"}}
    if exclude_id:
        q["_id"] = {"$ne": exclude_id}
    if await db.admin_users.find_one(q):
        raise HTTPException(409, {"code": "dup_email", "message": "Email ini sudah dipakai akun lain."})
    return email


@router.get("/users")
async def list_users(user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    return [{**admin_public(u), "email": u.get("email")} async for u in db.admin_users.find({}).sort("name", 1)]


@router.post("/users")
async def create_user(body: AdminUserIn, user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    if body.role not in ADMIN_ROLES:
        raise HTTPException(422, {"code": "bad_role", "message": "Role tidak dikenal."})
    if await db.admin_users.find_one({"name": body.name}):
        raise HTTPException(409, {"code": "dup", "message": "Nama sudah dipakai."})
    if not body.pin:
        raise HTTPException(422, {"code": "pin_required", "message": "PIN wajib diisi (4–6 angka)."})
    if body.role == "Area" and not body.areas:
        raise HTTPException(422, {"code": "area_required", "message": "Role Area wajib memilih minimal satu area."})
    email = await _clean_email(db, body.email)
    doc = {"_id": new_id("adm"), "name": body.name, "role": body.role, "areas": body.areas, "email": email, "title": (body.title or "").strip() or None,
           "pinHash": new_pin_hash(body.pin), "active": True, "failedAttempts": 0, "lockedUntil": None, "createdAt": iso(now_utc())}
    await db.admin_users.insert_one(doc)
    await audit(db, user, "user.create", doc["_id"], {"name": body.name, "role": body.role})
    return admin_public(doc)


@router.put("/users/{user_id}")
async def update_user(user_id: str, body: AdminUserIn, user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    if body.role not in ADMIN_ROLES:
        raise HTTPException(422, {"code": "bad_role", "message": "Role tidak dikenal."})
    upd = {"name": body.name, "role": body.role, "areas": body.areas, "email": await _clean_email(db, body.email, user_id), "title": (body.title or "").strip() or None}
    if body.pin:
        upd["pinHash"] = new_pin_hash(body.pin)
        upd["failedAttempts"] = 0
        upd["lockedUntil"] = None
    res = await db.admin_users.update_one({"_id": user_id}, {"$set": upd})
    if not res.matched_count:
        raise HTTPException(404, {"code": "not_found", "message": "User tidak ditemukan."})
    await audit(db, user, "user.update", user_id, {"role": body.role, "pinReset": bool(body.pin)})
    return admin_public(await db.admin_users.find_one({"_id": user_id}))


@router.post("/users/{user_id}/reset-pin")
async def reset_user_pin(user_id: str, user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    """Manager membuat PIN sementara 6 angka untuk anggota tim; PIN hanya ditampilkan sekali di respons ini."""
    import secrets
    u = await db.admin_users.find_one({"_id": user_id})
    if not u:
        raise HTTPException(404, {"code": "not_found", "message": "User tidak ditemukan."})
    pin = "".join(secrets.choice("0123456789") for _ in range(6))
    await db.admin_users.update_one({"_id": user_id}, {"$set": {"pinHash": new_pin_hash(pin), "failedAttempts": 0, "lockedUntil": None, "mustChangePin": True}})
    await db.admin_sessions.delete_many({"userId": user_id})  # sesi lama user tsb ditutup
    await audit(db, user, "user.reset_pin", user_id, {"name": u["name"]})
    return {"ok": True, "name": u["name"], "pin": pin}


class ChangePinIn(BaseModel):
    oldPin: str
    newPin: str


@router.post("/me/pin")
async def change_my_pin(body: ChangePinIn, request: Request, user: dict = Depends(current_admin), db: AsyncIOMotorDatabase = Depends(get_db)):
    from ..utils import verify_pin
    if not verify_pin(body.oldPin.strip(), user["pinHash"]):
        raise HTTPException(401, {"code": "bad_pin", "message": "PIN lama salah."})
    if body.newPin.strip() == body.oldPin.strip():
        raise HTTPException(422, {"code": "same_pin", "message": "PIN baru harus berbeda."})
    await db.admin_users.update_one({"_id": user["_id"]}, {"$set": {"pinHash": new_pin_hash(body.newPin.strip()), "mustChangePin": False}})
    keep = (request.headers.get("authorization") or "").split(" ", 1)[-1].strip()
    await db.admin_sessions.delete_many({"userId": user["_id"], "token": {"$ne": keep}})
    await audit(db, user, "user.change_own_pin", user["_id"])
    return {"ok": True}


@router.post("/users/{user_id}/toggle-active")
async def toggle_user(user_id: str, user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    u = await db.admin_users.find_one({"_id": user_id})
    if not u:
        raise HTTPException(404, {"code": "not_found", "message": "User tidak ditemukan."})
    if u["_id"] == user["_id"]:
        raise HTTPException(400, {"code": "self", "message": "Tidak bisa menonaktifkan akun sendiri."})
    await db.admin_users.update_one({"_id": user_id}, {"$set": {"active": not u.get("active", True)}})
    await db.admin_sessions.delete_many({"userId": user_id})
    await audit(db, user, "user.toggle_active", user_id)
    return admin_public(await db.admin_users.find_one({"_id": user_id}))


@router.get("/audit")
async def audit_list(user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    rows = [{**a, "id": a.pop("_id")} async for a in db.audit_log.find({}).sort("at", -1).limit(200)]
    outlets = {o["_id"]: f'{o["code"]} {o["name"]}' async for o in db.outlets.find({}, {"code": 1, "name": 1})}
    members = {m["_id"]: (m.get("name") or m.get("phone")) async for m in db.members.find({}, {"name": 1, "phone": 1})}
    users = {u["_id"]: u["name"] async for u in db.admin_users.find({}, {"name": 1})}
    for r in rows:
        t = r.get("target")
        r["targetName"] = outlets.get(t) or members.get(t) or users.get(t) or (r.get("detail") or {}).get("name") or (r.get("detail") or {}).get("code") or t
    return rows


# ---------- Job & export ----------

@router.post("/jobs/{job}/run")
async def run_job(job: str, user: dict = Depends(MGR)):
    fn = JOBS.get(job)
    if not fn:
        raise HTTPException(404, {"code": "not_found", "message": "Job tidak dikenal."})
    return await fn(force=True)


def _csv(rows: list[dict], headers: list[str]) -> StreamingResponse:
    buf = io.StringIO()
    buf.write("﻿")
    w = csv.DictWriter(buf, fieldnames=headers, delimiter=";", extrasaction="ignore")
    w.writeheader()
    for r in rows:
        w.writerow(r)
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8")


@router.get("/export/{kind}.csv")
async def export(kind: str, from_: str | None = Query(default=None, alias="from"), to: str | None = None, full: bool = False,
                 user: dict = Depends(PRIV), db: AsyncIOMotorDatabase = Depends(get_db)):
    # Nomor WA lengkap hanya untuk Manager dan harus diminta eksplisit (full=1); selain itu disamarkan.
    if full and user["role"] != "Manager":
        raise HTTPException(403, {"code": "forbidden", "message": "Ekspor nomor lengkap hanya untuk Manager."})
    from_, to = day_range(from_, to, 89)
    outlets = {o["_id"]: o["code"] async for o in db.outlets.find({}, {"code": 1})}
    if kind == "members":
        rows = [{"id": m["_id"], "phone": m["phone"] if full else mask_phone(m["phone"]), "name": m.get("name"), "city": m.get("city"), "source": m.get("source"),
                 "joinedAt": m.get("joinedAt"), "firstOutlet": outlets.get(m.get("firstOutletId")), "visits": m.get("visits", 0),
                 "stampsActive": m.get("stampsActive", 0), "stampsTotal": m.get("stampsTotal", 0), "rewardsEarned": m.get("rewardsEarned", 0),
                 "lastVisitAt": m.get("lastVisitAt"), "optIn": m.get("optIn", True), "blocked": m.get("blocked", False)}
                async for m in db.members.find({"deletedAt": {"$exists": False}})]
        resp = _csv(rows, list(rows[0].keys()) if rows else ["id"])
    elif kind == "stamps":
        rows = [{"id": s["_id"], "at": s["at"], "day": s["day"], "hour": s.get("hour"), "memberId": s["memberId"], "outlet": s.get("outletCode"),
                 "area": s.get("area"), "granted": s["granted"], "reason": s.get("reason"), "flags": ",".join(s.get("flags") or []),
                 "distanceM": s.get("distanceM"), "promoCode": s.get("promoCode"), "isNewMember": s.get("isNewMember")}
                async for s in db.stamps.find({"day": {"$gte": from_, "$lte": to}})]
        resp = _csv(rows, ["id", "at", "day", "hour", "memberId", "outlet", "area", "granted", "reason", "flags", "distanceM", "promoCode", "isNewMember"])
    elif kind == "feedback":
        rows = [{"at": f["at"], "memberId": f["memberId"], "outlet": f.get("outletCode"), "area": f.get("area"), "rating": f.get("rating"),
                 "ratingGroup": rating_group(f["rating"]) if f.get("rating") else None, "service": f.get("service"), "tags": ",".join(f.get("tags") or []), "comment": f.get("comment")}
                async for f in db.feedback.find({"at": wib_range(from_, to)})]
        resp = _csv(rows, ["at", "memberId", "outlet", "area", "rating", "ratingGroup", "service", "tags", "comment"])
    elif kind == "vouchers":
        rows = [{"id": v["_id"], "memberId": v["memberId"], "type": v["type"], "title": v["title"], "valueRp": v.get("valueRp"), "validFrom": v["validFrom"],
                 "validTo": v["validTo"], "status": v["status"], "usedAt": v.get("usedAt"), "usedOutlet": v.get("usedOutletName"), "campaignCode": v.get("campaignCode")}
                async for v in db.vouchers.find({"createdAt": wib_range(from_, to)})]
        resp = _csv(rows, ["id", "memberId", "type", "title", "valueRp", "validFrom", "validTo", "status", "usedAt", "usedOutlet", "campaignCode"])
    else:
        raise HTTPException(404, {"code": "not_found", "message": "Jenis export tidak dikenal."})
    resp.headers["Content-Disposition"] = f'attachment; filename="{kind}{"-NOMOR-LENGKAP-RAHASIA" if full and kind == "members" else ""}-{from_}-{to}.csv"'
    await audit(db, user, f"export.{kind}", None, {"from": from_, "to": to, "nomorLengkap": bool(full and kind == "members"), "baris": len(rows)})
    return resp


# ---------- Data contoh ----------

@router.post("/seed")
async def seed(user: dict = Depends(MGR), db: AsyncIOMotorDatabase = Depends(get_db)):
    """Isi outlet pilot Braga; hanya bila belum ada outlet."""
    if await db.outlets.count_documents({}) > 0:
        raise HTTPException(409, {"code": "not_empty", "message": "Database sudah berisi outlet."})
    sample = [
        ("BDG-BRG-01", "Gerobak AA – Braga", "Bandung", "Bandung", -6.9175, 107.6098),
        ("BDG-BRG-02", "Gerobak AA – Asia Afrika", "Bandung", "Bandung", -6.9218, 107.6070),
        ("BDG-BRG-03", "Gerobak AA – Alun-alun", "Bandung", "Bandung", -6.9219, 107.6071),
        ("BDG-DGO-01", "Gerobak AA – Dago", "Bandung", "Bandung", -6.8853, 107.6134),
        ("JKT-MGD-01", "Gerobak AA – Margonda", "Depok", "Depok", -6.3860, 106.8290),
    ]
    docs = [{"_id": new_id("out"), "code": c, "name": n, "area": a, "city": ct, "address": None, "lat": la, "lng": ln,
             "priceZone": "bandung" if a == "Bandung" else "jabodetabek", "active": True, "qrToken": new_qr_token(), "oldTokens": [], "createdAt": iso(now_utc())}
            for c, n, a, ct, la, ln in sample]
    await db.outlets.insert_many(docs)
    await audit(db, user, "seed", None, {"outlets": len(docs)})
    return {"outlets": [outlet_admin(d) for d in docs]}
