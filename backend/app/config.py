from pydantic_settings import BaseSettings, SettingsConfigDict


class Config(BaseSettings):
    """Konfigurasi runtime dari environment (.env)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Stamp Bojot"
    mongo_url: str = "mongodb://localhost:27017"
    mongo_db: str = "stamp_bojot"
    public_base_url: str = "http://localhost:5173"  # URL frontend; dipakai di QR stiker
    secret_key: str = "ganti-dengan-rahasia-panjang"
    default_admin_name: str = "Admin"
    default_admin_pin: str = "1234"
    reset_admin_pin: bool = False  # true = saat start, PIN akun "Admin" bawaan di-set ulang ke default_admin_pin & dibuka kuncinya
    metrics_api_key: str = "ganti-api-key-metrics"
    admin_email: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "Stamp Bojot <noreply@cimolbojotaa.com>"
    backup_dir: str = "backups"
    activity_keep_days: int = 180   # Log aktivitas admin disimpan selama ini (env ACTIVITY_KEEP_DAYS)
    enable_scheduler: bool = True
    use_mock_db: bool = False  # True = in-memory (mongomock) untuk coba cepat tanpa MongoDB; data hilang saat restart
    cors_origins: str = ""              # kosong = hanya origin sendiri (frontend disajikan dari server yang sama)
    # Isi sekali lewat variabel server: "Nama|email|jabatan;Nama2|email2|jabatan2". Hanya mengisi email/jabatan yang masih kosong.
    admin_profiles: str = ""
    require_admin_email: bool = True    # akun admin wajib punya email (dipakai untuk login)
    min_pin_length: int = 6             # PIN admin baru minimal 6 angka
    trusted_proxy_hops: int = 1         # jumlah proxy tepercaya di depan app (Railway = 1)
    enable_api_docs: bool = False       # /docs & /openapi.json hanya untuk development
    rate_limit_ip_per_min: int = 120     # banyak HP berbagi 1 IP publik (CGNAT operator) → jangan terlalu ketat
    rate_limit_phone_per_min: int = 10


config = Config()
