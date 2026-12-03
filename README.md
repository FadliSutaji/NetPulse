# NetPulse

NetPulse memantau CPU, RAM, dan heartbeat server. Dashboard menampilkan riwayat metrik dan peringatan. Admin dapat membuka sesi SSH melalui browser untuk mesin yang sudah dikonfigurasi.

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

Login sebagai admin, pilih **Tambah Server**, lalu pilih salah satu cara pendaftaran:

1. **Pasang Otomatis via SSH (rekomendasi jika port 22 VM dapat dijangkau backend):** Masukkan nama, IP, username, dan password SSH VM, konfirmasi fingerprint host key, dan backend akan memasang agent sekaligus mendaftarkan pin Terminal SSH secara otomatis. Password SSH hanya dipakai sekali dan tidak disimpan.
2. **Install Cepat 1 Baris (Linux & Windows / di balik NAT):** Salin perintah `curl` (Ubuntu/Linux) atau `irm` (Windows PowerShell) bertoken satu kali (berlaku 15 menit) dan jalankan di terminal VM target untuk memasang agent, service background, dan pin SSH awal secara otomatis.

Untuk instalasi manual, salin server key ke `agent/config.json` dengan URL API pusat `/api/v1/ingest` dan ikuti panduan [Ubuntu dan Windows](agent/README.md).

## Terminal SSH

Buka detail mesin sebagai admin dan pilih **Terminal SSH**. Pada konfigurasi per VM, tombol membuka halaman HTTPS VM itu di tab baru. Login di halaman tersebut, lalu gunakan kredensial akun SSH mesin tujuan. Setiap layanan Terminal perlu origin HTTPS yang sesuai, host key tepercaya, dan akses ke port SSH target. Gunakan [panduan Terminal SSH](docs/terminal-ssh.md) untuk memasang backend yang melayani terminal dan menautkan kartu Vercel. Simpan token, password, dan server key di konfigurasi privat. Lihat juga [konfigurasi keamanan](SECURITY_SETUP.md).

## Tim pengembang

- **Fadli Sutaji Muidita** — Project Lead & Core Backend
- **Haikal** — Monitoring Agent & Telemetry Ingestion
- **Reihan** — Frontend Dashboard & Alert Notifier

Lihat [spesifikasi proyek](spec.md) untuk konteks desain awal.
