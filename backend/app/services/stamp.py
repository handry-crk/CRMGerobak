"""Inti CRM: identifikasi member, pemberian stamp, aturan anti-abuse, respons halaman customer."""
from __future__ import annotations

from datetime import timedelta

from motor.motor_asyncio import AsyncIOMotorDatabase

from ..utils import (
    add_days, day_str, haversine_m, hour_wib, iso, mask_phone, new_id, new_token, normalize_phone, now_utc,
    parse_iso, today_wib,
)
from .voucher import create_join_gift, create_reward_voucher, create_welcome_voucher, member_vouchers, voucher_public


class StampError(Exception):
    def __init__(self, message: str, code: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status = status


def member_public(m: dict) -> dict:
    return {
        "id": m["_id"],
        "maskedPhone": mask_phone(m["phone"]),
        "name": m.get("name"),
        "stampsActive": m.get("stampsActive", 0),
        "stampsTotal": m.get("stampsTotal", 0),
        "visits": m.get("visits", 0),
        "joinedAt": m.get("joinedAt"),
        "city": m.get("city"),
        "rewardsEarned": m.get("rewardsEarned", 0),
        "memberNo": "SB-" + m["_id"].split("_")[-1][-6:].upper(),  # nomor kartu (bukan data sensitif)
        "optIn": m.get("optIn", True),
        "isStaff": bool(m.get("isStaff")),
        "profileDone": bool(m.get("name")) and bool(m.get("source")),
    }


async def outlet_by_token(db: AsyncIOMotorDatabase, qr_token: str) -> dict:
    outlet = await db.outlets.find_one({"qrToken": qr_token})
    if outlet and outlet.get("active", True):
        return outlet
    replaced = await db.outlets.find_one({"oldTokens": qr_token})
    if replaced or (outlet and not outlet.get("active", True)):
        raise StampError(
            "Minta crew menunjukkan stiker QR yang baru ya, Kak.", "qr_replaced", 410
        )
    raise StampError("Scan ulang stiker QR di gerobak, atau minta crew menunjukkan stikernya.", "qr_unknown", 404)


def reward_tiers_of(settings: dict) -> list[dict]:
    from ..db import reward_tiers
    return reward_tiers(settings)


def join_gift_public(settings: dict) -> dict | None:
    from ..db import join_gift_label
    jg = settings.get("joinGift") or {}
    if not jg.get("enabled"):
        return None
    return {"kind": jg.get("kind"), "title": jg.get("title"), "valueRp": jg.get("valueRp"), "minSpendRp": jg.get("minSpendRp"), "label": join_gift_label(jg)}


def outlet_public(o: dict, settings: dict) -> dict:
    return {
        "id": o["_id"],
        "code": o["code"],
        "name": o["name"],
        "area": o["area"],
        "city": o.get("city"),
        "stampsPerReward": settings["stampsPerReward"],
        "rewardTitle": settings["rewardTitle"],
        "rewardTiers": reward_tiers_of(settings),
        "promoCode": settings.get("activePromoCode") or None,
        "promoQuestion": settings.get("activePromoQuestion") or None,
        "feedbackPrompt": settings.get("feedbackPrompt", True),
        "redeemCountdownSec": settings.get("redeemCountdownSec", 180),
        "welcomeVoucher": settings["welcomeVoucher"],
        "joinGift": join_gift_public(settings),
        "locationCheck": settings.get("geofenceMode", "tolak") == "tolak" and o.get("lat") is not None and o.get("lng") is not None,
    }


def _norm_name(x: str | None) -> str:
    import re as _re
    return _re.sub(r"\s+", " ", (x or "").strip().lower())


def verify_claim(member: dict, name: str | None) -> None:
    """Masuk ke akun yang sudah ada dari perangkat yang belum dikenal: nomor saja tidak cukup (nomor WA mudah
    diketahui orang lain) — nama panggilan saat daftar harus cocok. Maks 5 percobaan per nomor per jam."""
    from ..security import rate_limiter
    if not member.get("name"):
        return  # akun lama tanpa nama
    if not rate_limiter.hit(f"claim:{member['phone']}", 5, 3600):
        raise StampError("Terlalu banyak percobaan. Coba lagi dalam 1 jam ya, Kak.", "claim_locked", 429)
    if _norm_name(name) != _norm_name(member["name"]):
        raise StampError("Nomor ini sudah gabung. Isi nama panggilan yang sama seperti saat gabung ya, Kak.", "name_mismatch", 403)


async def find_member_by_device(db: AsyncIOMotorDatabase, device_token: str | None) -> dict | None:
    if not device_token:
        return None
    return await db.members.find_one({"deviceTokens": device_token})


async def find_or_create_member(
    db: AsyncIOMotorDatabase, phone_raw: str, outlet: dict, settings: dict, opt_in: bool | None = None,
    name: str | None = None,
) -> tuple[dict, bool, dict | None]:
    phone = normalize_phone(phone_raw)
    if not phone:
        raise StampError("Nomor WhatsApp-nya belum pas, Kak. Tulis mulai 08, contoh 081234567890.", "bad_phone", 422)
    member = await db.members.find_one({"phone": phone})
    if member:
        verify_claim(member, name)
        return member, False, None
    name = (name or "").strip()[:40]
    if not name:
        raise StampError("Nama panggilannya diisi dulu ya, Kak.", "need_name", 422)
    now = now_utc()
    is_staff = await db.staff_numbers.find_one({"phone": phone}) is not None
    from .privacy import POLICY_VERSION, erased_trace
    trace = await erased_trace(db, phone)  # nomor ini pernah menghapus akunnya (≤90 hari): tanpa voucher sambutan lagi
    member = {
        "consentAt": iso(now), "policyVersion": POLICY_VERSION,
        "isStaff": is_staff,
        "_id": new_id("mbr"),
        "phone": phone,
        "name": name,
        "city": outlet.get("city") or outlet.get("area"),
        "joinedAt": iso(now),
        "joinedDay": today_wib(),
        "firstOutletId": outlet["_id"],
        "source": None,
        "profileSkips": 0,
        "optIn": True if opt_in is None else bool(opt_in),
        "stampsActive": 0,
        "stampsTotal": 0,
        "visits": 0,
        "lastVisitAt": None,
        "lastOutletId": None,
        "deviceTokens": [],
        "blocked": bool(trace and trace.get("blocked")),
        "welcomeBlocked": bool(trace),  # pernah hapus akun ≤90 hari: tanpa hadiah gabung & voucher sambutan
        "createdAt": iso(now),
    }
    try:
        await db.members.insert_one(member)
    except Exception:
        # Balapan: nomor sama baru saja dibuat oleh request lain
        existing = await db.members.find_one({"phone": phone})
        if existing:
            return existing, False, None
        raise
    welcome = None if (is_staff or trace) else await create_welcome_voucher(db, member["_id"], settings)
    return member, True, welcome


async def attach_device(db: AsyncIOMotorDatabase, member: dict, device_token: str | None) -> tuple[str, bool]:
    """Pastikan perangkat tercatat; kembalikan (token, perangkat_baru)."""
    tokens = member.get("deviceTokens") or []
    if device_token and device_token in tokens:
        return device_token, False
    token = device_token or new_token()
    # Maksimal 5 perangkat terakhir per member
    new_tokens = (tokens + [token])[-5:]
    await db.members.update_one({"_id": member["_id"]}, {"$set": {"deviceTokens": new_tokens}})
    member["deviceTokens"] = new_tokens
    return token, bool(tokens)  # perangkat "baru" hanya bila sebelumnya sudah ada perangkat lain


async def evaluate_rules(db: AsyncIOMotorDatabase, member: dict, outlet: dict, settings: dict) -> tuple[bool, str | None, str | None]:
    """Kembalikan (granted, reason_code, friendly_message)."""
    if member.get("blocked"):
        return False, "blocked", "Akun ini sedang ditinjau. Hubungi WhatsApp resmi Cimol Bojot AA ya, Kak."
    today = today_wib()
    today_granted = [s async for s in db.stamps.find({"memberId": member["_id"], "day": today, "granted": True})]
    per_outlet = sum(1 for s in today_granted if s["outletId"] == outlet["_id"])
    if per_outlet >= int(settings["maxStampsPerOutletPerDay"]):
        return False, "already_today", "Stamp hari ini di gerobak ini udah masuk, Kak. Besok mampir lagi ya 😄"
    if len(today_granted) >= int(settings["maxStampsPerDay"]):
        return False, "over_limit", "Stamp hari ini udah maksimal, Kak. Besok lanjut lagi ya!"
    last = await db.stamps.find_one({"memberId": member["_id"], "granted": True}, sort=[("at", -1)])
    if last:
        gap = now_utc() - parse_iso(last["at"])
        min_gap = timedelta(minutes=int(settings["minMinutesBetweenStamps"]))
        if gap < min_gap:
            sisa = max(1, int((min_gap - gap).total_seconds() // 60) + 1)
            return False, "too_fast", f"Stamp berikutnya bisa diambil {sisa} menit lagi ya, Kak."
    return True, None, None


async def impossible_travel(db: AsyncIOMotorDatabase, member_id: str, outlet: dict, distance: int) -> str | None:
    """Deteksi GPS palsu: bandingkan dengan scan member ini dalam 12 jam terakhir. Bila perpindahan minimal yang
    tersirat > 5 km dan butuh kecepatan > 150 km/jam, lokasi yang dilaporkan tidak mungkin benar.
    Contoh: scan dari rumah ditolak (12 km), 3 menit kemudian "sudah" di gerobak."""
    now = now_utc()
    since = iso(now - timedelta(hours=12))
    async for s in db.stamps.find({"memberId": member_id, "at": {"$gte": since}, "distanceM": {"$ne": None}, "flags": {"$ne": "gps_curiga"}}).sort("at", -1).limit(10):
        if s["outletId"] == outlet["_id"]:
            moved = abs(int(s["distanceM"]) - distance)
        else:
            o = await db.outlets.find_one({"_id": s["outletId"]})
            if not o or o.get("lat") is None or o.get("lng") is None:
                continue
            moved = haversine_m(float(o["lat"]), float(o["lng"]), float(outlet["lat"]), float(outlet["lng"])) - int(s["distanceM"]) - distance
        moved -= 2 * 1000  # toleransi akurasi GPS di kedua pembacaan
        hours = max((now - parse_iso(s["at"])).total_seconds(), 1) / 3600
        if moved > 5000 and moved / 1000 / hours > 150:
            return f"pindah ≥{moved / 1000:.0f} km dalam {max(1, round(hours * 60))} menit"
    return None


async def process_stamp(
    db: AsyncIOMotorDatabase,
    settings: dict,
    qr_token: str,
    request_id: str,
    phone: str | None = None,
    device_token: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
    promo_code: str | None = None,
    ip: str | None = None,
    opt_in: bool | None = None,
    name: str | None = None,
    acc: float | None = None,
) -> dict:
    outlet = await outlet_by_token(db, qr_token)

    # Lokasi: jarak HP ke gerobak. Koordinat HP tidak disimpan, hanya jaraknya.
    block_mode = settings.get("geofenceMode", "tolak") == "tolak"
    has_coords = outlet.get("lat") is not None and outlet.get("lng") is not None
    distance, far = None, False
    untrusted = lat is not None and lng is not None and not (acc and acc > 0)
    if untrusted and block_mode:
        lat = lng = None  # sensor lokasi asli selalu melaporkan akurasi; koordinat tanpa akurasi tidak dipercaya
    if lat is not None and lng is not None and has_coords:
        distance = round(haversine_m(lat, lng, float(outlet["lat"]), float(outlet["lng"])))
        margin = min(max(float(acc or 0), 0.0), 1000.0)  # toleransi ketidakakuratan GPS, dibatasi 1 km
        far = distance - margin > int(settings["geofenceM"])
    no_loc = has_coords and (lat is None or lng is None)
    FAR_MSG = "Stamp cuma bisa diambil di gerobak ya, Kak. Scan lagi pas mampir 😄"

    member = await find_member_by_device(db, device_token)
    is_new = False
    welcome = None
    if member is None:
        if not phone:
            return {
                "needPhone": True,
                "outlet": outlet_public(outlet, settings),
            }
        if block_mode and far and not await db.members.find_one({"phone": normalize_phone(phone) or ""}):
            raise StampError(FAR_MSG, "jauh", 403)  # pendaftaran baru hanya di gerobak
        member, is_new, welcome = await find_or_create_member(db, phone, outlet, settings, opt_in, name)
    elif phone:
        # Perangkat dikenal tapi nomor yang diketik berbeda → pindah ke akun nomor tersebut
        other = normalize_phone(phone)
        if other and other != member["phone"]:
            member, is_new, welcome = await find_or_create_member(db, phone, outlet, settings, opt_in, name)

    # Idempotensi: requestId sama dalam 5 menit → hasil yang sama
    if request_id:
        since = iso(now_utc() - timedelta(minutes=5))
        dup = await db.stamps.find_one({"requestId": request_id, "memberId": member["_id"], "at": {"$gte": since}})
        if dup:
            if promo_code is not None:
                # Toggle promo dari halaman hasil: catat/hapus kode promo pada stamp yang sama
                active_promo = (settings.get("activePromoCode") or "").upper()
                code = promo_code.strip().upper() or None
                dup["promoCode"] = code if code and code == active_promo else None
                await db.stamps.update_one({"_id": dup["_id"]}, {"$set": {"promoCode": dup["promoCode"]}})
            fresh = await db.members.find_one({"_id": member["_id"]})
            return await build_response(db, settings, outlet, fresh, dup, is_new=False, welcome=None,
                                        device_token=device_token or (fresh.get("deviceTokens") or [None])[-1])

    token, device_new = await attach_device(db, member, device_token)
    granted, reason, message = await evaluate_rules(db, member, outlet, settings)
    if granted and block_mode:
        if far:
            granted, reason, message = False, "jauh", FAR_MSG
        elif no_loc:
            used = await db.stamps.count_documents({"memberId": member["_id"], "granted": True, "noLocation": True,
                                                    "day": {"$gte": add_days(today_wib(), -6)}})
            if used >= int(settings.get("noLocationStampsPer7d", 1)):
                granted, reason, message = False, "need_location", "Izinkan lokasi dulu ya, Kak"
    suspicious = None
    if granted and block_mode and distance is not None and not far:
        suspicious = await impossible_travel(db, member["_id"], outlet, distance)
        if suspicious:
            granted, reason, message = False, "lokasi_tidak_wajar", "Lokasi Kakak belum bisa dipastikan, jadi stamp kali ini belum masuk. Scan lagi di kunjungan berikutnya ya."
    if granted:
        # Kunci atomik per member-outlet-hari: request kembar yang datang bersamaan hanya satu yang lolos
        try:
            await db.stamp_locks.insert_one({"_id": f"{member['_id']}:{outlet['_id']}:{today_wib()}", "at": iso(now_utc())})
        except Exception:  # DuplicateKeyError
            if int(settings["maxStampsPerOutletPerDay"]) <= 1:
                granted, reason, message = False, "already_today", "Stamp hari ini di gerobak ini udah masuk, Kak. Besok mampir lagi ya 😄"

    flags: list[str] = []
    if far:
        flags.append("jauh")
    if no_loc:
        flags.append("tanpa_lokasi")
    if untrusted:
        flags.append("lokasi_tanpa_akurasi")
    if suspicious:
        flags.append("gps_curiga")
    if device_new:
        flags.append("device_baru")
    if reason == "too_fast":
        flags.append("cepat")
    if reason == "over_limit":
        flags.append("over_limit")

    now = now_utc()
    promo = (promo_code or "").strip().upper() or None
    active_promo = (settings.get("activePromoCode") or "").upper()
    if promo and promo != active_promo:
        promo = None
    stamp = {
        "_id": new_id("stp"),
        "memberId": member["_id"],
        "outletId": outlet["_id"],
        "outletCode": outlet["code"],
        "area": outlet["area"],
        "at": iso(now),
        "day": day_str(now),
        "hour": hour_wib(now),
        "promoCode": promo,
        "distanceM": distance,
        "accuracyM": round(acc) if acc is not None and distance is not None else None,
        "noLocation": no_loc,
        "flags": flags,
        "granted": granted,
        "reason": reason,
        "message": message,
        "requestId": request_id,
        "ip": ip,
        "isNewMember": is_new,
        "isStaff": bool(member.get("isStaff")),
    }
    await db.stamps.insert_one(stamp)
    if suspicious:
        await db.alerts.insert_one({
            "_id": new_id("alr"), "type": "gps_curiga", "outletId": outlet["_id"], "outletCode": outlet["code"], "memberId": member["_id"],
            "day": stamp["day"], "at": stamp["at"], "note": f"Lokasi tidak wajar ({mask_phone(member['phone'])}): {suspicious}",
        })

    reward = None
    # Scan yang ditolak karena lokasi bukan kunjungan
    update: dict = {"$set": {} if reason in ("jauh", "need_location", "lokasi_tidak_wajar") else {"lastVisitAt": iso(now), "lastOutletId": outlet["_id"]}}
    tier_hit = None
    if granted:
        stamps_active = int(member.get("stampsActive", 0)) + 1
        inc = {"stampsTotal": 1, "visits": 1}
        from ..db import reward_tiers
        tiers_now = reward_tiers(settings)
        tier_hit = next((t for t in tiers_now if t["stamps"] == stamps_active), None)
        if not tier_hit and stamps_active > tiers_now[-1]["stamps"]:
            tier_hit = tiers_now[-1]  # kartu dipendekkan saat member sudah melewatinya → tetap dapat hadiah utama
        if tier_hit:
            if member.get("isStaff"):
                inc["rewardsSkippedStaff"] = 1  # Lapis 3: crew/keluarga tidak dapat voucher
            else:
                reward = await create_reward_voucher(db, member["_id"], settings, tier_hit)
                inc["rewardsEarned"] = 1
        if stamps_active >= int(settings["stampsPerReward"]):
            stamps_active = 0  # kartu penuh → mulai lagi
        update["$set"]["stampsActive"] = stamps_active
        update["$inc"] = inc
    if not update["$set"]:
        update.pop("$set")
    if update:
        await db.members.update_one({"_id": member["_id"]}, update)
    # Hadiah gabung: hanya bila stamp pertama benar-benar masuk (di gerobak)
    join_gift = await create_join_gift(db, member, outlet, settings, token) if (granted and is_new) else None
    fresh = await db.members.find_one({"_id": member["_id"]})
    return await build_response(db, settings, outlet, fresh, stamp, is_new, welcome, token, reward, tier_hit, join_gift)


async def pending_review(db: AsyncIOMotorDatabase, member_id: str, exclude_stamp_id: str | None = None, days: int = 14) -> dict | None:
    """Kunjungan terakhir (≤14 hari) yang belum dinilai lengkap (rasa &/atau pelayanan).
    Ditanya di kunjungan berikutnya / halaman saya — setelah dilayani & dimakan, bukan saat antre."""
    from ..utils import add_days, format_tanggal
    since = add_days(today_wib(), -days)
    cur = db.stamps.find({"memberId": member_id, "granted": True, "day": {"$gte": since}}).sort("at", -1).limit(10)
    async for s in cur:
        if s["_id"] == exclude_stamp_id:
            continue
        fb = await db.feedback.find_one({"stampId": s["_id"]}) or {}
        need_taste, need_service = not fb.get("rating"), not fb.get("service")
        if not need_taste and not need_service:
            return None  # kunjungan terakhir sudah lengkap → tidak ada yang tertunda
        outlet = await db.outlets.find_one({"_id": s["outletId"]}, {"name": 1})
        today = today_wib()
        when = "tadi" if s["day"] == today else ("kemarin" if s["day"] == add_days(today, -1) else format_tanggal(s["day"]))
        return {"stampId": s["_id"], "outletName": outlet["name"] if outlet else s.get("outletCode"), "day": s["day"],
                "whenText": when, "needTaste": need_taste, "needService": need_service}
    return None


# alias lama
pending_taste = pending_review


async def build_response(
    db, settings, outlet, member, stamp, is_new, welcome, device_token, reward=None, tier_hit=None, join_gift=None
) -> dict:
    from ..db import reward_tiers
    tiers = reward_tiers(settings)
    vouchers = await member_vouchers(db, member["_id"])
    per_reward = int(settings["stampsPerReward"])
    active = int(member.get("stampsActive", 0))
    nxt = next((t for t in tiers if t["stamps"] > active), tiers[-1])   # hadiah berikutnya di kartu ini
    sisa = nxt["stamps"] - active
    card_full = bool(stamp["granted"] and tier_hit and tier_hit["stamps"] >= per_reward)
    if stamp["granted"] and member.get("isStaff"):
        headline = "Stamp tercatat. Nomor ini terdaftar sebagai crew, jadi tanpa voucher ya."
    elif stamp["granted"]:
        if reward:
            if card_full:
                headline = f"{per_reward} stamp penuh! {reward['title']} buat Kakak."
            else:
                headline = f"Stamp ke-{active} masuk! Kakak dapet {reward['title']}."
            if reward.get("status") == "scheduled":
                headline += " Bisa ditukar mulai besok ya."
        elif is_new and join_gift:
            headline = "Stamp pertama masuk! Ini hadiah gabung buat Kakak."
        elif is_new:
            headline = "Stamp pertama dapet, Kak! Makasih udah gabung."
        else:
            headline = f"Stamp ke-{active} dapet, Kak! {sisa} lagi buat {nxt['title']}."
    else:
        headline = stamp.get("message") or "Stamp belum bisa diambil sekarang."

    ask_profile = (
        int(member.get("visits", 0)) >= 2
        and not member.get("source")
        and int(member.get("profileSkips", 0)) < 2
    )
    return {
        "needPhone": False,
        "granted": stamp["granted"],
        "reason": stamp.get("reason"),
        "headline": headline,
        "isNewMember": is_new,
        "rewardIssued": bool(reward),
        "cardFull": card_full,
        "rewardTiers": tiers,
        "nextReward": {"stamps": nxt["stamps"], "title": nxt["title"], "left": sisa},
        "stampId": stamp["_id"],
        "stampsActive": active,
        "stampsPerReward": per_reward,
        "stampsTotal": int(member.get("stampsTotal", 0)),
        "deviceToken": device_token,
        "member": member_public(member),
        "outlet": outlet_public(outlet, settings),
        "vouchers": vouchers,
        "welcomeVoucher": next((v for v in vouchers if v["type"] == "balik_lagi"), None) if is_new else None,
        "joinGift": voucher_public(join_gift) if join_gift else None,
        "askProfile": ask_profile,
        "askFeedback": bool(settings.get("feedbackPrompt", True)) and stamp["granted"] and not member.get("isStaff"),
        "feedbackRequired": bool(settings.get("feedbackRequired", True)) and stamp["granted"] and not member.get("isStaff"),
        # Kunjungan sebelumnya yang belum dinilai (rasa/pelayanan) — ditanya sekarang, setelah dilayani & dimakan
        "pendingReview": None if member.get("isStaff") else await pending_review(db, member["_id"], exclude_stamp_id=stamp["_id"]),
    }
