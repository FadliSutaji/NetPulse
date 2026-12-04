# NetPulse

NetPulse memantau CPU, RAM, dan heartbeat server. Dashboard menampilkan riwayat metrik dan peringatan. Admin dapat membuka sesi SSH melalui browser untuk mesin yang sudah dikonfigurasi.

## Deployment VPS yang digunakan pada 4 Desember 2026

Dashboard, API, dan database berjalan pada satu VPS Ubuntu. Nginx menjadi pintu masuk untuk dashboard dan API.

| Komponen | Konfigurasi VPS yang terverifikasi |
|---|---|
| Dashboard Next.js | Nginx meneruskan `/` ke `127.0.0.1:3001`. Port itu terhubung ke port internal 3000 pada container `netpulse-dashboard-ssh`. Halaman utama lewat Nginx merespons HTTP 200. |
| API FastAPI | Nginx meneruskan `/api/` ke `127.0.0.1:8000`, tempat container `netpulse-backend` melayani API. Pemeriksaan kesehatan langsung merespons HTTP 200. |
| Database | Container `netpulse-db` menjalankan TimescaleDB berbasis PostgreSQL 16 dan berstatus `healthy` saat diperiksa. |
| Agent | Ada dua proses. Agent di `/opt/netpulse-agent` dikelola oleh `netpulse-agent.service`. Agent di `/var/www/NetPulse/agent` berjalan dalam sesi pengguna. Tujuan telemetri masing-masing belum diperiksa. |
| Akses administrasi | Login SSH ke VPS melalui Tailscale berhasil. |

OpenAPI pada backend aktif mencantumkan rute metrik layanan, metrik antarmuka SNMP, token pendaftaran VM, pemeriksaan SSH, dan provisioning SSH. Pengiriman metrik SNMP dan sesi terminal SSH dari dashboard VPS masih memerlukan pengujian langsung.

Semua 33 modul Python dari snapshot container backend aktif (image `4665d52e92f0`) serta `agent.py` dan `requirements.txt` dari `/var/www/NetPulse/agent` cocok dengan `main` setelah [PR #1](https://github.com/FadliSutaji/NetPulse/pull/1) digabung. Dashboard aktif memakai image `f8dfb6ae1d42` dengan Next.js build ID `N6cBjrfBK-tjm8FBWwBzR`. Pencarian gabungan pada build aktif menemukan kecocokan dengan setidaknya satu dari dua penanda frontend di branch [`feature/easy-vm-onboarding`](https://github.com/FadliSutaji/NetPulse/tree/feature/easy-vm-onboarding/frontend), yaitu teks `Direktori Terminal SSH` atau rute `/onboarding/ssh/probe`. Source frontend di main diambil dari commit 39532be pada branch tersebut. Rute onboarding yang dipanggil frontend tersedia di API VPS. Commit yang menghasilkan image aktif belum teridentifikasi.

Bagian berikut menjelaskan pilihan arsitektur dan cara instalasi NetPulse, termasuk deployment melalui Vercel dan Cloudflare Tunnel.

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
