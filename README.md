# NetPulse

NetPulse memantau CPU, RAM, dan heartbeat server. Dashboard menampilkan riwayat metrik dan peringatan. Admin dapat membuka sesi SSH melalui browser untuk mesin yang sudah dikonfigurasi.

## Deployment VPS yang digunakan pada 4 Desember 2026

Frontend dan backend berjalan pada VPS Ubuntu yang sama. Nginx meneruskan permintaan dashboard di `/` ke `127.0.0.1:3001` (container `netpulse-dashboard-ssh`, port internal 3000) dan permintaan `/api/` ke `127.0.0.1:8000` (container `netpulse-backend`). Proses Node lain juga mendengarkan pada port 3000 host. Konfigurasi Nginx yang diperiksa menggunakan port 3001 untuk dashboard.

| Komponen | Hasil pemeriksaan di VPS |
|---|---|
| Dashboard dan API | Halaman utama lewat Nginx dan pemeriksaan kesehatan langsung pada backend sama-sama mengembalikan HTTP 200. |
| Database | Container `netpulse-db` menggunakan TimescaleDB berbasis PostgreSQL 16 dan berstatus `healthy`. |
| Agent | Satu proses berjalan dari `/var/www/NetPulse/agent` dalam sesi pengguna. Proses lain di `/opt/netpulse-agent` dikelola oleh `netpulse-agent.service`. Tujuan telemetri masing-masing perlu diperiksa sebelum mengelola kedua proses. |
| Akses administrasi | Login SSH ke VPS melalui Tailscale berhasil. |

Skema OpenAPI backend memuat `/api/v1/metrics/services`, `/api/v1/metrics/snmp/interfaces`, serta endpoint onboarding untuk token pendaftaran, pemeriksaan SSH, dan provisioning SSH. Pemeriksaan ini memastikan rute tersedia. Pengiriman metrik SNMP dan sesi terminal SSH melalui dashboard VPS masih memerlukan pengujian langsung.

Source backend pada snapshot ini berasal dari 33 modul Python di container aktif (image ID diawali `4665d52e92f0`). Dua file berbeda dari salinan host setelah normalisasi akhir baris, yaitu `app/config.py` dan `app/routers/metrics.py`. Snapshot memakai versi container untuk keduanya. Tes onboarding berasal dari folder backend di host. Kedua kandidat source frontend pada host belum terverifikasi terhadap build dashboard yang berjalan (image ID diawali `f8dfb6ae1d42`).

## Arsitektur

| Komponen | Lokasi | Tugas |
|---|---|---|
| Dashboard Next.js | Vercel atau server sendiri | Menampilkan metrik, mengelola server, dan membuka Terminal SSH |
| FastAPI dan TimescaleDB | VPS pusat | Menerima telemetri, menyimpan data, dan memproses alert |
| Agent Python | Setiap mesin yang dipantau | Mengirim metrik dan heartbeat menggunakan key per server |
| Terminal NetPulse dan OpenSSH | VM tujuan, atau mesin yang dapat menjangkau target | Menjalankan sesi SSH setelah admin login |

Agent Ubuntu dan Windows dapat mengirim telemetri melalui HTTPS meskipun berada di jaringan berbeda. Untuk akses terminal mandiri, setiap VM dapat menjalankan layanan Terminal dan Cloudflare Tunnel dengan hostname sendiri. VPS pusat tetap menerima telemetri meski VM lokal mati.

## Menjalankan backend

Siapkan Docker dengan plugin Compose. Dari root repo, salin konfigurasi contoh bila `.env` belum ada.

~~~bash
test -f .env || (umask 077; cp backend/.env.example .env)
openssl rand -hex 32
~~~

Masukkan hasil acak ke `SECRET_KEY`, isi `BOOTSTRAP_ADMIN_PASSWORD` dengan password baru minimal 12 karakter, dan atur kredensial PostgreSQL. Pada deployment lama, pertahankan pengaturan database dan volume yang sudah digunakan. Isi `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` jika ingin mengaktifkan alert Telegram.

~~~bash
docker compose up -d --build
curl -fsS http://127.0.0.1:8000/
~~~

API tersedia di port 8000, dengan dokumentasi di `/docs`. Untuk akses lintas jaringan, sediakan HTTPS menuju API. Batasi akses jaringan ke PostgreSQL dan port backend langsung pada VPS.

## Menjalankan dashboard lokal

~~~bash
cd frontend
npm ci
npm run dev
~~~

Buka `http://localhost:3000` jika API berjalan di mesin yang sama. Untuk API lain, isi `NEXT_PUBLIC_API_URL` di `frontend/.env.local`. Login dengan akun backend. Akun hasil registrasi mendapat role viewer. Prototipe Node tersedia lewat `npm run demo`. Perubahan dalam mode demo hanya berlaku untuk data simulasi.

## Deploy dashboard ke Vercel

1. Hubungkan repo GitHub ke Vercel dan pilih branch produksi, biasanya `main`. Pertahankan **Root Directory** di `./`. Konfigurasi `vercel.json` menunjuk service Next.js ke `frontend/`.
2. Di **Settings → Environment Variables**, set `NEXT_PUBLIC_API_URL` ke alamat HTTPS API VPS, misalnya `https://api.example.com/api/v1`. Pilih **Config** untuk variabel publik.
3. Jika tiap VM punya halaman Terminal sendiri, tambahkan `NEXT_PUBLIC_TERMINAL_URLS` dengan JSON yang memetakan UUID kartu pusat ke URL Terminal. Lihat [contoh dan langkah setup](docs/terminal-ssh.md).
4. Push perubahan ke branch produksi untuk memicu build jika integrasi Git aktif. Jika yang berubah hanya environment variable, redeploy dari Vercel. Setelah deployment **Ready**, cek login, daftar server, dan heartbeat.

## Daftarkan server dan jalankan agent

Login sebagai admin, pilih **Tambah Server**, dan salin server key ke `agent/config.json` milik mesin tersebut. Gunakan URL API pusat dengan path `/api/v1/ingest`. Agent di VPS pusat dapat memakai `http://127.0.0.1:8000/api/v1/ingest`. Panduan [Ubuntu dan Windows](agent/README.md) mencakup cara membuat environment Python dan memverifikasi heartbeat.

## Terminal SSH

Buka detail mesin sebagai admin dan pilih **Terminal SSH**. Pada konfigurasi per VM, tombol membuka halaman HTTPS VM itu di tab baru. Login di halaman tersebut, lalu gunakan kredensial akun SSH mesin tujuan. Setiap layanan Terminal perlu origin HTTPS yang sesuai, host key tepercaya, dan akses ke port SSH target. Gunakan [panduan Terminal SSH](docs/terminal-ssh.md) untuk memasang backend yang melayani terminal dan menautkan kartu Vercel. Simpan token, password, dan server key di konfigurasi privat. Lihat juga [konfigurasi keamanan](SECURITY_SETUP.md).

## Tim pengembang

- **Fadli Sutaji Muidita** — Project Lead & Core Backend
- **Haikal** — Monitoring Agent & Telemetry Ingestion
- **Reihan** — Frontend Dashboard & Alert Notifier

Lihat [spesifikasi proyek](spec.md) untuk konteks desain awal.
