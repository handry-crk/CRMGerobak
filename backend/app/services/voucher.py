"""Voucher: welcome (Balik Lagi), reward 5 stamp, campaign; aktivasi & kedaluwarsa."""
from __future__ import annotations

from datetime import timedelta

from motor.motor_asyncio import AsyncIOMotorDatabase

from ..utils import add_days, format_rp, format_tanggal, iso, new_id, new_redeem_code, now_utc, today_wib, wib_range, wib_day_of


def voucher_public(v: dict, settings: dict | None = None) -> dict:
    return {
        "id": v["_id"],
        "type": v["type"],
        # Nama lama "Voucher Balik Lagi: Potongan 3.000" diringkas; nilainya sudah tampil terpisah
        "title": "Potongan Balik Lagi" if v["type"] == "balik_lagi" and v.get("minSpendRp") and str(v["title"]).startswith("Voucher Balik Lagi") else v["title"],
        "valueRp": v.get("valueRp", 0),
        "minSpendRp": v.get("minSpendRp", 0),
        "validFrom": v["validFrom"],
        "validTo": v["validTo"],
        "validFromText": format_tanggal(v["validFrom"]),
        "validToText": format_tanggal(v["validTo"]),
        # Lewat tanggal tapi job kedaluwarsa belum jalan (mis. hadiah gabung yang hanya berlaku hari itu) → tampil hangus
        "status": "expired" if v["status"] in ("active", "scheduled") and v["validTo"] < today_wib() else v["status"],
        "usedAt": v.get("usedAt"),
        "usedOutletName": v.get("usedOutletName"),
        "redeemCode": v.get("redeemCode"),
        "redeemExpiresAt": v.get("redeemExpiresAt"),
        "campaignCode": v.get("campaignCode"),
        "description": " · ".join(x for x in (
            f"Min. belanja Rp{format_rp(v['minSpendRp'])}" if v.get("minSpendRp") else "",
            f"hari ini saja di {v['onlyOutletName']}" if v.get("onlyOutletName") else "",
        ) if x),
        "onlyOutletName": v.get("onlyOutletName"),
        "onlyOutletId": v.get("onlyOutletId"),
        # Untuk layar penukaran: apa yang harus dilakukan crew
        "isDiscount": v["type"] in ("balik_lagi", "campaign", "gabung") and int(v.get("valueRp", 0)) > 0 and int(v.get("minSpendRp", 0)) > 0,
        "crewInstruction": (
            f"Kurangi total belanja Rp{format_rp(v.get('valueRp', 0))} (min. belanja Rp{format_rp(v['minSpendRp'])})"
            if v.get("minSpendRp") else f"Berikan {v.get('choice') or v['title']}"
        ),
        # Hadiah dengan pilihan menu: customer memilih satu saat menukar
        "options": v.get("options") or [],
        "choice": v.get("choice"),
        "tierStamps": v.get("tierStamps"),
    }


async def create_join_gift(db: AsyncIOMotorDatabase, member: dict, outlet: dict, settings: dict, device_token: str | None) -> dict | None:
    """Hadiah gabung: langsung bisa ditukar, hanya hari ini dan hanya di gerobak tempat gabung.
    Pengaman (belum ada OTP): satu per HP, nomor crew & nomor yang pernah dihapus tidak dapat, kuota penukaran per gerobak."""
    cfg = settings.get("joinGift") or {}
    if not cfg.get("enabled") or member.get("isStaff") or member.get("welcomeBlocked"):
        return None
    if device_token:
        import hashlib
        key = hashlib.sha256(("gift:" + device_token).encode()).hexdigest()
        try:
            await db.join_gift_devices.insert_one({"_id": key, "memberId": member["_id"], "at": iso(now_utc())})
        except Exception:
            return None  # HP ini sudah pernah dapat hadiah gabung (akun lain)
    today = today_wib()
    product = cfg.get("kind") == "product"
    doc = {
        "_id": new_id("vch"),
        "memberId": member["_id"],
        "type": "gabung",
        "title": (cfg.get("title") or ("Produk gratis" if product else "Potongan gabung")).strip()[:60],
        "valueRp": int(cfg.get("valueRp") or 0),
        "minSpendRp": 0 if product else int(cfg.get("minSpendRp") or 0),
        "options": list(cfg.get("options") or []) if product else [],
        "onlyOutletId": outlet["_id"],
        "onlyOutletName": outlet["name"],
        "validFrom": today,
        "validTo": today,
        "status": "active",
        "createdAt": iso(now_utc()),
    }
    await db.vouchers.insert_one(doc)
    return doc


async def create_welcome_voucher(db: AsyncIOMotorDatabase, member_id: str, settings: dict) -> dict | None:
    cfg = settings["welcomeVoucher"]
    if not cfg.get("enabled"):
        return None
    today = today_wib()
    valid_from = add_days(today, int(cfg["startAfterDays"]))
    valid_to = add_days(valid_from, int(cfg["validDays"]))
    doc = {
        "_id": new_id("vch"),
        "memberId": member_id,
        "type": "balik_lagi",
        "title": "Potongan Balik Lagi" if cfg.get("minSpendRp") else f"Balik Lagi: {cfg['title']}",
        "valueRp": int(cfg["valueRp"]),
        "minSpendRp": int(cfg["minSpendRp"]),
        "validFrom": valid_from,
        "validTo": valid_to,
        "status": "active" if valid_from <= today else "scheduled",
        "createdAt": iso(now_utc()),
    }
    await db.vouchers.insert_one(doc)
    return doc


async def create_reward_voucher(db: AsyncIOMotorDatabase, member_id: str, settings: dict, tier: dict | None = None) -> dict:
    tier = tier or {"stamps": settings["stampsPerReward"], "title": settings["rewardTitle"], "options": [], "valueRp": settings["rewardValueRp"]}
    today = today_wib()
    valid_from = add_days(today, int(settings.get("rewardRedeemAfterDays", 0)))
    doc = {
        "_id": new_id("vch"),
        "memberId": member_id,
        "type": "stamp_reward",
        "title": tier["title"],
        "valueRp": int(tier.get("valueRp") or 0),
        "options": list(tier.get("options") or []),
        "tierStamps": int(tier["stamps"]),
        "minSpendRp": 0,
        "validFrom": valid_from,
        "validTo": add_days(valid_from, int(settings["rewardVoucherValidDays"])),
        "status": "active" if valid_from <= today else "scheduled",
        "createdAt": iso(now_utc()),
    }
    await db.vouchers.insert_one(doc)
    return doc


async def create_campaign_vouchers(db: AsyncIOMotorDatabase, campaign: dict, member_ids: list[str]) -> int:
    today = today_wib()
    docs = []
    for mid in member_ids:
        docs.append(
            {
                "_id": new_id("vch"),
                "memberId": mid,
                "type": "campaign",
                "title": campaign["title"],
                "valueRp": int(campaign.get("valueRp", 0)),
                "minSpendRp": int(campaign.get("minSpendRp", 0)),
                "validFrom": campaign["validFrom"],
                "validTo": campaign["validTo"],
                "status": "active" if campaign["validFrom"] <= today else "scheduled",
                "campaignCode": campaign["code"],
                "createdAt": iso(now_utc()),
            }
        )
    if docs:
        await db.vouchers.insert_many(docs)
    return len(docs)


async def member_vouchers(db: AsyncIOMotorDatabase, member_id: str, include_history: bool = False) -> list[dict]:
    q: dict = {"memberId": member_id}
    if not include_history:
        q["status"] = {"$in": ["active", "scheduled"]}
        q["validTo"] = {"$gte": today_wib()}  # yang sudah lewat tidak ditampilkan walau job kedaluwarsa belum jalan
    cur = db.vouchers.find(q).sort("createdAt", -1)
    return [voucher_public(v) async for v in cur]


async def activate_due_vouchers(db: AsyncIOMotorDatabase) -> int:
    today = today_wib()
    res = await db.vouchers.update_many(
        {"status": "scheduled", "validFrom": {"$lte": today}}, {"$set": {"status": "active"}}
    )
    return res.modified_count


async def expire_vouchers(db: AsyncIOMotorDatabase) -> int:
    today = today_wib()
    res = await db.vouchers.update_many(
        {"status": {"$in": ["active", "scheduled"]}, "validTo": {"$lt": today}},
        {"$set": {"status": "expired"}},
    )
    return res.modified_count


class RedeemError(Exception):
    def __init__(self, message: str, code: str = "redeem_failed"):
        super().__init__(message)
        self.message = message
        self.code = code


async def redeem_voucher(
    db: AsyncIOMotorDatabase, member: dict, voucher_id: str, qr_token: str, settings: dict, choice: str | None = None
) -> dict:
    """Penukaran: voucher aktif + member sedang di gerobak (ada scan ≤ outletSessionMinutes lalu)."""
    voucher = await db.vouchers.find_one({"_id": voucher_id, "memberId": member["_id"]})
    if not voucher:
        raise RedeemError("Voucher ini nggak ketemu, Kak. Buka lagi halaman Stamp & voucher saya ya.", "not_found")
    today = today_wib()
    if voucher["status"] == "used":
        raise RedeemError("Voucher ini udah ditukar sebelumnya, Kak.", "used")
    if voucher["status"] == "expired" or voucher["validTo"] < today:
        raise RedeemError("Voucher ini udah lewat masa berlakunya. Kumpulin stamp lagi buat hadiah berikutnya ya, Kak.", "expired")
    if voucher["status"] == "scheduled" or voucher["validFrom"] > today:
        raise RedeemError(f"Voucher ini baru bisa dipakai mulai {format_tanggal(voucher['validFrom'])} ya, Kak.", "not_yet")

    options = voucher.get("options") or []
    choice = (choice or "").strip() or None
    if options and choice not in options:
        raise RedeemError("Pilih menunya dulu ya, Kak.", "need_choice")
    if not options:
        choice = None

    outlet = await db.outlets.find_one({"qrToken": qr_token, "active": True})
    if not outlet:
        raise RedeemError("Scan QR gerobak dulu ya, Kak.", "no_outlet")
    if voucher.get("onlyOutletId") and voucher["onlyOutletId"] != outlet["_id"]:
        raise RedeemError(f"Hadiah gabung cuma bisa dipakai hari ini di {voucher.get('onlyOutletName') or 'gerobak tempat gabung'} ya, Kak.", "wrong_outlet")
    since = iso(now_utc() - timedelta(minutes=int(settings.get("outletSessionMinutes", 60))))
    recent = await db.stamps.find_one(
        {"memberId": member["_id"], "outletId": outlet["_id"], "at": {"$gte": since}}
    )
    if not recent:
        raise RedeemError("Scan QR gerobak dulu ya, Kak.", "no_outlet")

    if settings.get("feedbackRequired", True) and not member.get("isStaff"):
        # Yang wajib: penilaian kunjungan SEBELUMNYA (rasa & pelayanan) — kunjungan hari ini belum bisa dinilai
        # karena voucher potongan dipakai sebelum bayar/dilayani.
        from .stamp import pending_review
        if await pending_review(db, member["_id"], exclude_stamp_id=recent["_id"]):
            raise RedeemError("Nilai kunjungan sebelumnya dulu ya, Kak, biar voucher bisa ditukar.", "need_review")

    # Lapis 1: kuota penukaran per gerobak per hari. Hadiah gabung punya kuota sendiri.
    is_join = voucher["type"] == "gabung"
    quota = int(((settings.get("joinGift") or {}).get("perOutletPerDay") if is_join else settings.get("maxRedemptionsPerOutletPerDay", 0)) or 0)
    if quota:
        used_today = await db.vouchers.count_documents(
            {"status": "used", "usedOutletId": outlet["_id"], "usedAt": wib_range(today, today), "type": "gabung" if is_join else {"$ne": "gabung"}}
        )
        if used_today >= quota and is_join:
            await db.alerts.insert_one({
                "_id": new_id("alr"), "type": "join_quota", "outletId": outlet["_id"], "outletCode": outlet["code"], "memberId": member["_id"],
                "day": today, "at": iso(now_utc()), "note": f"Kuota {quota} hadiah gabung/hari tercapai",
            })
            raise RedeemError("Hadiah gabung di gerobak ini hari ini sudah habis, Kak. Stamp Kakak tetap masuk.", "join_quota")
        if used_today >= quota:
            await db.alerts.insert_one({
                "_id": new_id("alr"), "type": "redeem_quota", "outletId": outlet["_id"], "outletCode": outlet["code"], "memberId": member["_id"],
                "day": today, "at": iso(now_utc()), "note": f"Kuota {quota} penukaran/hari tercapai",
            })
            raise RedeemError("Penukaran di gerobak ini hari ini sudah penuh, Kak. Voucher tetap aman, coba besok ya.", "quota")

    now = now_utc()
    code = new_redeem_code()
    expires = iso(now + timedelta(seconds=int(settings.get("redeemCountdownSec", 180))))
    await db.vouchers.update_one(
        {"_id": voucher_id, "status": "active"},
        {
            "$set": {
                "status": "used",
                "usedAt": iso(now),
                "usedOutletId": outlet["_id"],
                "usedOutletName": outlet["name"],
                "redeemCode": code,
                "redeemExpiresAt": expires,
                "choice": choice,
            }
        },
    )
    fresh = await db.vouchers.find_one({"_id": voucher_id})
    if fresh.get("status") != "used" or fresh.get("redeemCode") != code:
        raise RedeemError("Voucher ini udah ditukar sebelumnya, Kak.", "used")
    return voucher_public(fresh)
