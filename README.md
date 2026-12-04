# NetPulse

NetPulse memantau CPU, RAM, dan heartbeat server. Dashboard menampilkan riwayat metrik dan alert. Admin bisa mendaftarkan VM dan membuka Terminal SSH dari browser.

## Arsitektur deployment VPS

```mermaid
flowchart LR
    B[Browser] -->|HTTPS sutaji.web.id| C[Cloudflare]
    C --> F[cloudflared di VM fadli]
    F -->|Tailscale| N[Nginx di VPS b1-5]
    N -->|Halaman dashboard| D[Next.js port host 3001]
    N -->|API dan WebSocket| A[FastAPI port host 8000]
    A --> P[TimescaleDB]
    A -->|SSH port 22| V[VM tujuan yang dapat dijangkau]
    V -->|Telemetri| A
```

VPS `b1-5` menjalankan Nginx, dashboard Next.js di container `netpulse-dashboard-ssh`, API FastAPI di `netpulse-backend`, dan TimescaleDB PostgreSQL 16 di `netpulse-db`. Nginx meneruskan `/` ke `127.0.0.1:3001` dan `/api/` ke `127.0.0.1:8000`. Gunakan `NEXT_PUBLIC_API_URL=/api/v1` saat membangun frontend untuk deployment satu origin.

Konektor Cloudflare di VM `fadli` meneruskan trafik ke Nginx VPS lewat Tailscale. Jika VM itu mati, jalur publik domain terputus sementara aplikasi tetap berjalan di VPS. Untuk menjalankan konektor langsung di VPS, uji akses keluar ke Cloudflare melalui TCP `7844` sebelum memindahkan rute. Tes dari VPS ini sebelumnya timeout.

### Verifikasi deployment

- Nginx dan API merespons HTTP 200 saat diperiksa. TimescaleDB berstatus healthy.
- Snapshot 33 modul Python dari backend VPS cocok dengan GitHub setelah PR #1. GitHub kemudian menambahkan dukungan beberapa origin HTTPS untuk terminal. Terapkan perubahan tersebut ke image backend sebelum menggunakan daftar origin.
- Kedua salinan `agent.py` di VPS, yaitu `/opt/netpulse-agent/agent.py` dan `/var/www/NetPulse/agent/agent.py`, punya hash yang sama dengan versi GitHub saat dibandingkan. Agent di `/opt` dijalankan oleh `netpulse-agent.service`. Salinan lain terdeteksi berjalan dalam sesi pengguna.
- Build dashboard aktif saat diperiksa memakai image `f8dfb6ae1d42` dan build ID `N6cBjrfBK-tjm8FBWwBzR`. Ada kecocokan penanda fitur dengan branch `feature/easy-vm-onboarding`. Source frontend di `main` berasal dari commit `39532be` pada branch itu. Commit yang menghasilkan image VPS belum teridentifikasi.
- Terminal SSH lewat domain sudah berhasil untuk VPS sendiri menurut hasil uji pengguna. Koneksi ke tiap VM lokal perlu diuji dari backend. OpenAPI mencantumkan rute onboarding, metrik layanan, dan antarmuka SNMP. Pengiriman metrik SNMP belum diverifikasi.

## Menjalankan NetPulse

1. Siapkan Docker Compose. Untuk instalasi baru, salin `backend/.env.example` ke `.env` di root repo dan isi `SECRET_KEY` acak, `BOOTSTRAP_ADMIN_PASSWORD`, dan kredensial database. Pertahankan pengaturan database dan volume yang digunakan pada deployment lama.
2. Jalankan `docker compose up -d --build backend`. Cek API dengan `curl -fsS http://127.0.0.1:8000/`.
3. Untuk pengembangan frontend, jalankan `npm ci` dan `npm run dev` dari `frontend/`. Untuk deployment Nginx, `frontend/Dockerfile` menghasilkan build standalone dengan API relatif `/api/v1`.
4. Daftarkan mesin sebagai admin, lalu gunakan onboarding atau pasang agent sesuai [panduan Ubuntu dan Windows](agent/README.md). Agent mengirim metrik dan heartbeat ke `/api/v1/ingest`. Simpan server key, password, dan token di konfigurasi privat.
5. Isi `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` jika ingin mengaktifkan notifikasi Telegram. Lihat [konfigurasi keamanan](SECURITY_SETUP.md).

## Terminal SSH

Browser membuka WebSocket HTTPS ke NetPulse. Backend di VPS kemudian menyambung ke port SSH VM tujuan. Agent monitoring mengirim telemetri secara terpisah. Untuk VM di jaringan lain, gunakan alamat yang dapat dijangkau dari container backend, seperti IP Tailscale VM pada tailnet yang sama. Daftarkan host key target sebelum login ke terminal.

Set `TERMINAL_ORIGIN=https://sutaji.web.id` di konfigurasi backend. Compose override bisa menimpa nilai `.env`. Setelah backend mendukung daftar origin, kamu bisa memasukkan beberapa URL HTTPS yang dipisahkan koma. Setiap alamat IP yang digunakan melalui HTTPS membutuhkan sertifikat yang dipercaya browser dan mencakup IP itu. Lihat [panduan Terminal SSH dan Nginx](docs/terminal-ssh.md).

Untuk diagnosis, cek status WebSocket di DevTools. `403` perlu diperiksa dari sisi origin dan otorisasi. `101` mengonfirmasi WebSocket terbuka. Jika sesi kemudian putus, cek jangkauan port SSH dari backend, host key, dan login VM tujuan.

## Opsi dashboard Vercel

`vercel.json` mendefinisikan frontend Next.js di `frontend/`. Hubungkan repo dengan root `./`, set `NEXT_PUBLIC_API_URL` ke URL API HTTPS yang bisa dijangkau browser, lalu redeploy. Periksa CORS backend untuk origin Vercel, login, daftar VM, dan heartbeat.

Terminal bawaan memakai dashboard dan API pada origin yang sama. Jika dashboard Vercel memakai URL API berbeda, gunakan `NEXT_PUBLIC_TERMINAL_URLS` untuk menautkan kartu ke halaman terminal HTTPS yang terkonfigurasi. Format JSON dan contoh ada di [panduan Terminal SSH](docs/terminal-ssh.md). VPS tetap memerlukan jalur HTTPS yang dapat dijangkau untuk API dan terminal.

Migrasi penuh memerlukan desain ulang. API membutuhkan database terpisah, pemeriksaan heartbeat dan alert membutuhkan worker atau job terjadwal, dan terminal membutuhkan akses jaringan ke port 22 VM lokal. Vercel mendukung WebSocket dengan [batas durasi Function](https://vercel.com/changelog/websocket-support-is-now-generally-available). Repo ini mendefinisikan deployment Vercel untuk dashboard.

## Tim pengembang

- **Fadli Sutaji Muidita** — Project Lead & Core Backend
- **Haikal** — Monitoring Agent & Telemetry Ingestion
- **Reihan** — Frontend Dashboard & Alert Notifier

Lihat [spesifikasi proyek](spec.md) untuk konteks desain awal.
