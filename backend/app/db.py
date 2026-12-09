"""Koneksi MongoDB (Motor), index, dan pengaturan default."""
from __future__ import annotations

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

from .config import config
from .utils import hash_pin, iso, now_utc

_client: AsyncIOMotorClient | None = None
_db: AsyncIOMotorDatabase | None = None
DB_STATUS = {"mode": "unknown", "persistent": False, "detail": ""}

DEFAULT_SETTINGS: dict = {
    "_id": "main",
    "appName": "Stamp Bojot",
    "stampsPerReward": 5,
    "rewardTitle": "Cimol Bojot kecil gratis",
    "rewardValueRp": 6000,
    # Tangga hadiah dalam satu kartu: [{stamps, title, options[], valueRp}]. Kosong = satu hadiah di stamp terakhir
    # (stampsPerReward/rewardTitle/rewardValueRp). Tingkat terakhir = panjang kartu; setelah itu kartu mulai lagi dari 0.
    "rewardTiers": [],
    "maxStampsPerOutletPerDay": 1,
    "maxStampsPerDay": 2,
    "minMinutesBetweenStamps": 20,
    "geofenceM": 300,
    "geofenceMode": "tolak",        # tolak = scan dari luar radius tidak dapat stamp; tandai = hanya dicatat
    "noLocationStampsPer7d": 1,     # stamp tanpa data lokasi yang masih diterima per member per 7 hari (0 = lokasi selalu wajib)
    "privacyController": "CRK Group, pengelola Cimol Bojot AA",
    "privacyContact": "",           # kontak permintaan data pribadi (WA/email), tampil di halaman Kebijakan Privasi
    "retentionInactiveMonths": 24,  # akun tanpa kunjungan selama ini dihapus otomatis (0 = tidak)
    "welcomeVoucher": {
        "enabled": True,
        "title": "Potongan 3.000",
        "valueRp": 3000,
        "minSpendRp": 15000,
        "startAfterDays": 3,
        "validDays": 7,
    },
    "rewardVoucherValidDays": 30,
    "rewardRedeemAfterDays": 1,          # Lapis 1: reward baru bisa ditukar H+1 (crew harus "kembali besok")
    "maxRedemptionsPerOutletPerDay": 10,  # Lapis 1: kuota penukaran per gerobak per hari; lebih → ditolak + alert
    "redeemCountdownSec": 180,
    "feedbackPrompt": True,
    "feedbackRequired": True,  # rating rasa + pelayanan wajib sebelum voucher bisa ditukar
    "activePromoCode": "",
    "activePromoQuestion": "",
    "adminEmail": "",
    "outletSessionMinutes": 60,
    "flagJauhThreshold": 3,
    "flagDeviceThreshold": 3,
}

ADMIN_ROLES = ("Manager", "Marketing Team Leader", "CRM Lead", "Area")  # Manager = akses penuh; Marketing Team Leader & CRM Lead = operasional
AREAS = ("Jakarta", "Bandung", "Bekasi", "Depok", "Bogor", "Tangsel", "Tangerang")
SOURCES = ("Lewat gerobak", "Instagram", "TikTok", "Teman", "GoFood/GrabFood", "Lainnya")
# Skala kepuasan 1–5 dengan emoji & label; dikelompokkan: 1–2 Tidak puas, 3 Biasa, 4–5 Puas
RATING_SCALE = [
    {"value": 1, "emoji": "😖", "label": "Kecewa", "group": "tidak_puas"},
    {"value": 2, "emoji": "😕", "label": "Kurang", "group": "tidak_puas"},
    {"value": 3, "emoji": "🙂", "label": "Biasa aja", "group": "biasa"},
    {"value": 4, "emoji": "😄", "label": "Puas", "group": "puas"},
    {"value": 5, "emoji": "🤩", "label": "Puas banget", "group": "puas"},
]
RATING_GROUPS = {"tidak_puas": "Tidak puas", "biasa": "Biasa", "puas": "Puas"}
# Tag mengikuti emoji yang dipilih: Kecewa/Kurang → keluhan, Biasa aja → campuran, Puas/Puas banget → pujian
PRODUCT_TAGS_BY_GROUP = {
    "tidak_puas": ("Kurang panas", "Kurang bumbu", "Porsi kurang", "Terlalu asin", "Kurang kenyal"),
    "biasa": ("Bumbu pas", "Kurang panas", "Kurang bumbu", "Porsi kurang"),
    "puas": ("Enak banget", "Bumbu pas", "Masih panas", "Porsi pas"),
}
SERVICE_TAGS_BY_GROUP = {
    "tidak_puas": ("Antre lama", "Crew kurang ramah", "Gerobak kurang bersih", "Pesanan salah", "Pembayaran ribet"),
    "biasa": ("Crew ramah", "Antre lama", "Gerobak kurang bersih"),
    "puas": ("Crew ramah", "Cepat dilayani", "Gerobak bersih", "Dibantu pilih menu"),
}
PRODUCT_TAGS = tuple(dict.fromkeys(t for g in PRODUCT_TAGS_BY_GROUP.values() for t in g))
SERVICE_TAGS = tuple(dict.fromkeys(t for g in SERVICE_TAGS_BY_GROUP.values() for t in g))
FEEDBACK_TAGS = PRODUCT_TAGS + SERVICE_TAGS


def rating_group(v: int) -> str:
    return "tidak_puas" if v <= 2 else ("biasa" if v == 3 else "puas")


def get_db() -> AsyncIOMotorDatabase:
    global _client, _db
    if _db is None:
        if config.use_mock_db:
            use_mock_client()
        else:
            _client = AsyncIOMotorClient(config.mongo_url, tz_aware=True, serverSelectionTimeoutMS=5000)
            _db = _client[config.mongo_db]
    return _db


def use_mock_client() -> None:
    """Database in-memory (mongomock). Data hilang saat proses berhenti."""
    global _client, _db
    from mongomock_motor import AsyncMongoMockClient
    _client = AsyncMongoMockClient(tz_aware=True)
    _db = _client[config.mongo_db]


async def connect_or_fallback() -> AsyncIOMotorDatabase:
    """Coba MongoDB; bila tidak terjangkau, jatuh ke mock agar aplikasi tetap bisa dicoba."""
    import logging
    log = logging.getLogger("db")
    db = get_db()
    if config.use_mock_db:
        log.warning("USE_MOCK_DB=true — database in-memory, DATA TIDAK TERSIMPAN setelah restart.")
        DB_STATUS.update(mode="in-memory", persistent=False, detail="USE_MOCK_DB=true")
        return db
    try:
        await db.command("ping")
        host = config.mongo_url.split("@")[-1].split("/")[0]
        log.info("MongoDB terhubung: %s", host)
        DB_STATUS.update(mode="mongodb", persistent=True, detail=host)
        return db
    except Exception as e:  # noqa: BLE001
        log.error("MongoDB tidak terjangkau (%s). Beralih ke database in-memory — DATA TIDAK TERSIMPAN. "
                  "Isi MONGO_URL yang benar untuk produksi.", e)
        DB_STATUS.update(mode="in-memory", persistent=False, detail="MongoDB tidak terjangkau: " + type(e).__name__)
        use_mock_client()
        return get_db()


def set_db(db: AsyncIOMotorDatabase) -> None:
    """Dipakai test untuk menyuntikkan database mock."""
    global _db
    _db = db


async def ensure_indexes(db: AsyncIOMotorDatabase) -> None:
    await db.outlets.create_index("qrToken", unique=True)
    await db.outlets.create_index("code", unique=True)
    await db.members.create_index("phone", unique=True)
    await db.members.create_index("deviceTokens")
    await db.stamps.create_index([("memberId", 1), ("day", 1)])
    await db.stamps.create_index([("outletId", 1), ("at", -1)])
    await db.stamps.create_index("requestId")
    await db.vouchers.create_index([("memberId", 1), ("status", 1)])
    await db.feedback.create_index([("outletId", 1), ("at", -1)])
    await db.admin_sessions.create_index("token", unique=True)
    await db.job_log.create_index([("job", 1), ("day", 1)])
    await db.staff_numbers.create_index("phone", unique=True)
    await db.outlet_transactions.create_index([("outletId", 1), ("day", 1)], unique=True)


def reward_tiers(settings: dict) -> list[dict]:
    """Tangga hadiah yang berlaku, urut naik. Selalu minimal satu tingkat."""
    tiers = []
    for t in settings.get("rewardTiers") or []:
        try:
            tiers.append({"stamps": int(t["stamps"]), "title": str(t["title"]).strip(),
                          "options": [str(o).strip() for o in (t.get("options") or []) if str(o).strip()],
                          "valueRp": int(t.get("valueRp") or 0)})
        except (KeyError, TypeError, ValueError):
            continue
    tiers = sorted((t for t in tiers if t["stamps"] >= 1 and t["title"]), key=lambda t: t["stamps"])
    if not tiers:
        tiers = [{"stamps": int(settings.get("stampsPerReward", 5)), "title": settings.get("rewardTitle", ""),
                  "options": [], "valueRp": int(settings.get("rewardValueRp", 0) or 0)}]
    return tiers


async def get_settings(db: AsyncIOMotorDatabase) -> dict:
    doc = await db.settings.find_one({"_id": "main"})
    merged = {**DEFAULT_SETTINGS, **(doc or {})}
    merged["welcomeVoucher"] = {**DEFAULT_SETTINGS["welcomeVoucher"], **(merged.get("welcomeVoucher") or {})}
    # Tingkat terakhir menentukan panjang kartu & hadiah utama, supaya seluruh sistem membaca satu sumber
    tiers = reward_tiers(merged)
    merged["rewardTiers"] = tiers
    merged["stampsPerReward"], merged["rewardTitle"], merged["rewardValueRp"] = tiers[-1]["stamps"], tiers[-1]["title"], tiers[-1]["valueRp"]
    return merged


async def _apply_admin_profiles(db: AsyncIOMotorDatabase) -> None:
    """Lengkapi email & jabatan akun admin dari ADMIN_PROFILES (tanpa menimpa yang sudah terisi, tanpa mengubah role/PIN)."""
    import logging
    import re
    log = logging.getLogger("db")
    for part in (config.admin_profiles or "").split(";"):
        bits = [b.strip() for b in part.split("|")]
        if len(bits) < 2 or not bits[0] or not bits[1]:
            continue
        name, email, title = bits[0], bits[1].lower(), (bits[2] if len(bits) > 2 else "")
        u = await db.admin_users.find_one({"name": {"$regex": f"^{re.escape(name)}$", "$options": "i"}})
        if not u:
            log.warning("ADMIN_PROFILES: akun bernama %r tidak ditemukan, dilewati", name)
            continue
        upd = {}
        if not u.get("email"):
            if await db.admin_users.find_one({"_id": {"$ne": u["_id"]}, "email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}}):
                log.warning("ADMIN_PROFILES: email untuk %r sudah dipakai akun lain, dilewati", name)
            else:
                upd["email"] = email
        if title and not u.get("title"):
            upd["title"] = title[:60]
        if upd:
            await db.admin_users.update_one({"_id": u["_id"]}, {"$set": upd})
            log.warning("ADMIN_PROFILES: akun %r dilengkapi (%s), role=%s aktif=%s", u["name"], ", ".join(upd), u.get("role"), u.get("active", True))
    missing = [u["name"] async for u in db.admin_users.find({"active": {"$ne": False}, "$or": [{"email": None}, {"email": ""}, {"email": {"$exists": False}}]}, {"name": 1})]
    if missing:
        log.warning("Akun admin aktif tanpa email (masih login dengan nama): %s", ", ".join(missing))


async def bootstrap(db: AsyncIOMotorDatabase) -> None:
    """Index, settings default, dan admin pertama bila belum ada."""
    await ensure_indexes(db)
    if not await db.settings.find_one({"_id": "main"}):
        await db.settings.insert_one({**DEFAULT_SETTINGS, "adminEmail": config.admin_email})
    if config.reset_admin_pin:
        import logging
        res = await db.admin_users.update_one(
            {"_id": "adm_default"},
            {"$set": {"pinHash": hash_pin(config.default_admin_pin), "role": "Manager", "active": True,
                      "failedAttempts": 0, "lockedUntil": None}},
        )
        logging.getLogger("db").warning(
            "RESET_ADMIN_PIN=true: PIN akun 'Admin' di-set ulang ke DEFAULT_ADMIN_PIN (%s). "
            "Segera hapus variabel RESET_ADMIN_PIN setelah berhasil login.", "ditemukan" if res.matched_count else "akun belum ada, dibuat baru")
    await _apply_admin_profiles(db)
    # Akun bawaan selalu Manager (migrasi dari versi awal yang memakai CRM Lead)
    await db.admin_users.update_one({"_id": "adm_default", "role": {"$ne": "Manager"}}, {"$set": {"role": "Manager"}})
    # Role Viewer sudah dihapus: akun lama dinonaktifkan (hak aksesnya tidak dinaikkan diam-diam) dan sesinya dicabut
    legacy = [u["_id"] async for u in db.admin_users.find({"role": "Viewer", "active": {"$ne": False}}, {"_id": 1})]
    if legacy:
        await db.admin_users.update_many({"_id": {"$in": legacy}}, {"$set": {"active": False, "deactivatedReason": "Role Viewer dihapus"}})
        await db.admin_sessions.delete_many({"userId": {"$in": legacy}})
    if await db.admin_users.count_documents({}) == 0:
        await db.admin_users.insert_one(
            {
                "_id": "adm_default",
                "name": config.default_admin_name,
                "role": "Manager",
                "areas": [],
                "pinHash": hash_pin(config.default_admin_pin),
                "active": True,
                "failedAttempts": 0,
                "lockedUntil": None,
                "createdAt": iso(now_utc()),
            }
        )


# Program resmi (spec). Dipakai untuk peringatan bila pengaturan produksi menyimpang (mis. nilai uji internal tertinggal).
SPEC_PROGRAM = {
    "stampsPerReward": 5,
    "rewardTitle": "Cimol Bojot kecil gratis",
    "rewardValueRp": 6000,
    "welcomeVoucher": {"enabled": True, "title": "Potongan 3.000", "valueRp": 3000, "minSpendRp": 15000, "startAfterDays": 3, "validDays": 7},
    "rewardRedeemAfterDays": 1,
    "maxRedemptionsPerOutletPerDay": 10,
    "minMinutesBetweenStamps": 20,
    "maxStampsPerDay": 2,
    "rewardTiers": [],
}

SETTING_LABELS = {
    "rewardTiers": "Tangga hadiah",
    "stampsPerReward": "Stamp per reward", "rewardTitle": "Judul reward", "rewardValueRp": "Nilai reward (Rp)",
    "rewardVoucherValidDays": "Masa berlaku voucher reward (hari)", "rewardRedeemAfterDays": "Reward bisa ditukar setelah (hari)",
    "maxRedemptionsPerOutletPerDay": "Kuota penukaran/gerobak/hari", "maxStampsPerOutletPerDay": "Maks. stamp/outlet/hari",
    "maxStampsPerDay": "Maks. stamp/hari", "minMinutesBetweenStamps": "Jeda minimal (menit)", "geofenceM": "Radius lokasi (m)",
    "geofenceMode": "Scan dari luar radius", "noLocationStampsPer7d": "Stamp tanpa lokasi / 7 hari",
    "privacyController": "Pengendali data", "privacyContact": "Kontak privasi", "retentionInactiveMonths": "Hapus akun tidak aktif (bulan)",
    "redeemCountdownSec": "Hitung mundur tukar (detik)", "feedbackPrompt": "Tanya rating", "feedbackRequired": "Rating wajib",
    "activePromoCode": "Kode promo aktif", "activePromoQuestion": "Pertanyaan promo", "adminEmail": "Email digest",
    "welcomeVoucher.enabled": "Balik Lagi aktif", "welcomeVoucher.title": "Balik Lagi: judul", "welcomeVoucher.valueRp": "Balik Lagi: nilai (Rp)",
    "welcomeVoucher.minSpendRp": "Balik Lagi: min. belanja (Rp)", "welcomeVoucher.startAfterDays": "Balik Lagi: mulai setelah (hari)",
    "welcomeVoucher.validDays": "Balik Lagi: berlaku (hari)",
}


def program_status(settings: dict) -> dict:
    """Kalimat program + daftar penyimpangan dari program resmi."""
    from .utils import format_rp
    wv = settings.get("welcomeVoucher", {})
    tiers = reward_tiers(settings)
    ladder = " · ".join(f"{t['stamps']} stamp = {t['title']}" + (f" (pilih: {', '.join(t['options'])})" if t["options"] else "") for t in tiers)
    text = (f"{ladder} (Rp{format_rp(settings['rewardValueRp'])}), {'bisa ditukar di hari yang sama' if int(settings.get('rewardRedeemAfterDays', 0) or 0) == 0 else ('ditukar besok harinya' if int(settings.get('rewardRedeemAfterDays')) == 1 else 'ditukar ' + str(settings.get('rewardRedeemAfterDays')) + ' hari kemudian')}"
            + (f" · Balik Lagi {wv.get('title')}" + (f", min. Rp{format_rp(wv.get('minSpendRp', 0))}" if wv.get('minSpendRp') else "") + f", mulai {wv.get('startAfterDays')} hari setelah daftar, berlaku {wv.get('validDays')} hari" if wv.get("enabled") else " · Balik Lagi nonaktif")
            + f" · kuota tukar {settings.get('maxRedemptionsPerOutletPerDay', 0) or '∞'}/gerobak/hari")
    deviations = []
    def chk(key, expected, actual):
        if actual != expected:
            deviations.append({"key": key, "label": SETTING_LABELS.get(key, key), "expected": expected, "actual": actual})
    official = settings.get("officialProgram")
    if official:
        # Program resmi yang ditetapkan Manager dari dashboard: dibandingkan apa adanya
        tt = lambda ts: " · ".join(f"{t['stamps']} stamp = {t['title']}" + (f" (pilih: {', '.join(t.get('options') or [])})" if t.get("options") else "") for t in ts or [])
        for k, v in official.get("values", {}).items():
            if k == "welcomeVoucher":
                for wk, wvv in v.items():
                    chk(f"welcomeVoucher.{wk}", wvv, wv.get(wk))
            elif k == "rewardTiers":
                chk("rewardTiers", tt(v), tt(tiers))
            else:
                chk(k, v, settings.get(k))
        return {"text": text, "deviations": deviations, "ok": not deviations, "custom": True, "setAt": official.get("at"), "setBy": official.get("by")}
    for k, v in SPEC_PROGRAM.items():
        if k == "rewardTiers":
            continue  # tingkat tambahan boleh; yang dicek hanya hadiah utama (stamp terakhir)
        if k == "welcomeVoucher":
            for wk, wvv in v.items():
                chk(f"welcomeVoucher.{wk}", wvv, wv.get(wk))
        elif k == "maxRedemptionsPerOutletPerDay":
            if int(settings.get(k, 0) or 0) == 0 or int(settings.get(k, 0)) > 30:
                deviations.append({"key": k, "label": SETTING_LABELS[k], "expected": "≤ 30", "actual": settings.get(k)})
        elif k == "rewardTitle":
            if "cimol bojot kecil" not in str(settings.get(k, "")).lower():
                deviations.append({"key": k, "label": SETTING_LABELS[k], "expected": v, "actual": settings.get(k)})
        else:
            chk(k, v, settings.get(k))
    return {"text": text, "deviations": deviations, "ok": not deviations, "custom": False}
