"""UU PDP: penghapusan akun (anonimisasi), jejak anti-penyalahgunaan tanpa menyimpan nomor, dan retensi data."""
from __future__ import annotations

import hashlib
import hmac
from datetime import timedelta

from motor.motor_asyncio import AsyncIOMotorDatabase

from ..config import config
from ..utils import add_days, iso, now_utc, today_wib

POLICY_VERSION = "2026-12-08"
ERASED_KEEP_DAYS = 90          # jejak hash nomor yang dihapus (cegah daftar-hapus-daftar demi voucher)
ERASED_BLOCKED_KEEP_DAYS = 365  # bila akun sedang diblokir saat dihapus
IP_KEEP_DAYS = 90


def phone_hash(phone: str) -> str:
    """Hash satu arah ber-kunci: nomor tidak bisa dibaca kembali dari nilai ini."""
    return hmac.new(config.secret_key.encode(), phone.encode(), hashlib.sha256).hexdigest()


async def erase_member(db: AsyncIOMotorDatabase, member: dict, by: str) -> None:
    """Hapus data pribadi member: nomor, nama, perangkat, IP. Angka kunjungan tetap sebagai statistik anonim."""
    mid, phone, now = member["_id"], member.get("phone") or "", iso(now_utc())
    if phone and not phone.startswith("deleted:"):
        await db.erased_phones.update_one(
            {"_id": phone_hash(phone)}, {"$set": {"at": now, "blocked": bool(member.get("blocked"))}}, upsert=True)
    await db.members.update_one({"_id": mid}, {"$set": {
        "phone": f"deleted:{mid}", "name": None, "deviceTokens": [], "optIn": False, "blocked": True,
        "deletedAt": now, "deletedBy": by}})
    await db.vouchers.update_many({"memberId": mid, "status": {"$in": ["active", "scheduled"]}},
                                  {"$set": {"status": "expired", "note": "akun dihapus"}})
    await db.stamps.update_many({"memberId": mid}, {"$set": {"ip": None}})


async def erased_trace(db: AsyncIOMotorDatabase, phone: str) -> dict | None:
    return await db.erased_phones.find_one({"_id": phone_hash(phone)})


async def run_retention(db: AsyncIOMotorDatabase, settings: dict) -> dict:
    now = now_utc()
    out = {"inactiveErased": 0}
    months = int(settings.get("retentionInactiveMonths") or 0)
    if months > 0:
        cutoff = iso(now - timedelta(days=30 * months))
        q = {"deletedAt": {"$exists": False},
             "$or": [{"lastVisitAt": {"$lt": cutoff}}, {"lastVisitAt": None, "joinedAt": {"$lt": cutoff}}]}
        async for m in db.members.find(q):
            await erase_member(db, m, "retensi")
            out["inactiveErased"] += 1
    r = await db.stamps.update_many({"day": {"$lt": add_days(today_wib(), -IP_KEEP_DAYS)}, "ip": {"$ne": None}}, {"$set": {"ip": None}})
    out["ipCleared"] = r.modified_count
    r1 = await db.erased_phones.delete_many({"blocked": {"$ne": True}, "at": {"$lt": iso(now - timedelta(days=ERASED_KEEP_DAYS))}})
    r2 = await db.erased_phones.delete_many({"blocked": True, "at": {"$lt": iso(now - timedelta(days=ERASED_BLOCKED_KEEP_DAYS))}})
    out["tracesPurged"] = r1.deleted_count + r2.deleted_count
    from ..routers.riwayat import purge_activity
    out["activityPurged"] = await purge_activity(db)
    return out
