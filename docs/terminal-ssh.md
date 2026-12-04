# Memasang terminal SSH NetPulse di VPS

Untuk deployment pusat, buka dashboard HTTPS dan arahkan WebSocket `/api/` ke backend di VPS. Backend itu menyambung ke VM tujuan. Satu VPS dapat melayani banyak VM selama port SSH mereka dapat dijangkau dari container backend. Lihat [arsitektur VPS](../README.md#arsitektur-deployment-vps).

`TERMINAL_ORIGIN` menerima satu URL HTTPS atau daftar URL HTTPS yang dipisahkan koma pada backend terbaru. Setiap origin harus cocok dengan alamat browser. Deploy backend yang mendukung daftar sebelum mengisi lebih dari satu alamat.


## Dashboard Vercel dengan satu tunnel per VM

Jalankan dashboard Node dan backend Terminal NetPulse pada setiap VM yang ingin mandiri. Daftarkan mesin itu di database backend lokal, gunakan IP yang bisa dijangkau backend lokal (misalnya `127.0.0.1` jika backend berjalan langsung di host), dan pin host key memakai UUID kartu lokal. Agent monitoring tetap mengirim ke VPS pusat.

Pada setiap Cloudflare Tunnel, arahkan hostname khusus ke reverse proxy lokal yang melayani dashboard dan `/api/` termasuk WebSocket. Aktifkan Cloudflare Access untuk hostname itu. Set `TERMINAL_ORIGIN` backend lokal ke origin HTTPS hostname tersebut tanpa path. Login admin lokal diperlukan di tab terminal.

Untuk backend yang berjalan langsung di Windows, `TERMINAL_HOSTS_DIR` menunjuk folder pin lokal dan `TERMINAL_ASSETS_DIR` menunjuk folder berisi `xterm.js`, `xterm.css`, dan `addon-fit.js`. Gunakan aset dari paket npm `@xterm/xterm@5.5.0` dan `@xterm/addon-fit@0.10.0` seperti pada Dockerfile. OpenSSH Server tetap menyediakan sesi SSH pada port 22.

Di Vercel set `NEXT_PUBLIC_TERMINAL_URLS` sebagai JSON dengan UUID kartu monitoring pusat sebagai key. Nilainya URL dashboard terminal VM. Parameter `terminalServer` berisi UUID kartu di backend terminal lokal. Kedua UUID bisa berbeda.

~~~json
{
  "UUID_KARTU_PUSAT_UBUNTU": "https://terminal-ubuntu.example.com/?terminalServer=UUID_KARTU_LOKAL_UBUNTU",
  "UUID_KARTU_PUSAT_WINDOWS": "https://terminal-windows.example.com/?terminalServer=UUID_KARTU_LOKAL_WINDOWS"
}
~~~

Redeploy frontend dan buka detail kartu sebagai admin. Tombol Terminal SSH membuka tab baru. Setelah login lokal, dashboard membuka detail kartu tujuan. Klik Terminal SSH pada halaman itu untuk memulai sesi. Pertahankan `NEXT_PUBLIC_API_URL` menunjuk API monitoring pusat. URL di variabel frontend dapat dibaca browser.

Terminal tersedia untuk admin pada halaman detail server di dashboard Node dan Next.js. Agent tidak perlu diperbarui. Contoh berikut menggunakan Nginx di VPS dan backend yang bisa diakses dari host melalui port 8000.

## 1. Siapkan dashboard HTTPS

Gunakan origin HTTPS yang dipercaya perangkat pengguna. Untuk akses melalui alamat IP privat, sertifikat perlu memuat IP tersebut di Subject Alternative Name dan perangkat pengguna perlu mempercayai CA penerbitnya. Gunakan virtual host HTTPS yang sama untuk dashboard dan API. Jika memakai Next.js, atur `NEXT_PUBLIC_API_URL=/api/v1` ketika membangun frontend. Dashboard Node otomatis memakai jalur ini pada HTTPS.

Tambahkan lokasi berikut di dalam blok `server` HTTPS Nginx yang melayani dashboard. Pertahankan lokasi frontend yang mengarah ke port 3000. Sesuaikan aturan yang sudah ada bila `location /api/` sudah didefinisikan.

~~~nginx
location /api/ {
    proxy_pass http://127.0.0.1:8000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 1000s;
    proxy_buffering off;
}
~~~

Uji dengan `sudo nginx -t && sudo systemctl reload nginx`. Arahkan pengguna ke HTTPS sebelum login. Ganti JWT SECRET_KEY yang sebelumnya terekspos dan login kembali sebelum mengaktifkan terminal.

## 2. Aktifkan satu VM

Dari folder deployment, tambahkan `TERMINAL_ORIGIN=https://10.33.109.90` ke .env jika itu alamat HTTPS dashboard, atau gunakan nama domain HTTPS sebenarnya. Nilai kosong menonaktifkan koneksi SSH.

Ambil ID server (UUID) lewat Network pada request metrics di halaman detail. Periksa IP yang tercantum di kartu. Di konsol tepercaya pada VM tujuan, baca `cat /etc/ssh/ssh_host_ed25519_key.pub`. File ini adalah identitas publik mesin. Pengguna tetap memakai password Ubuntu saat login.

Di VPS pusat:

~~~bash
cd /var/www/NetPulse
sudo install -d -m 755 terminal-hosts
sudoedit terminal-hosts/UUID_SERVER
~~~

Ganti UUID_SERVER pada nama file dengan UUID kartu. Isi satu baris berisi IP target, tipe key, dan isi public key yang sudah diverifikasi, misalnya:

~~~text
10.33.109.90 ssh-ed25519 GANTI_DENGAN_ISI_PUBLIC_KEY
~~~

Ulangi untuk VM lain. Backend container harus bisa menjangkau IP tersebut di TCP 22, dan OpenSSH pada target harus menerima password akun yang dipakai. Untuk VPS pusat, gunakan IP VPS yang bisa dijangkau dari container.

## 3. Jalankan dan uji

Dengan kode terbaru terpasang di folder deployment, jalankan:

~~~bash
sudo docker compose up -d --build --no-deps backend
curl -fsS http://127.0.0.1:8000/
~~~

Build memerlukan akses image Node dan Python, registry npm, repositori apt, dan PyPI. Jika jaringan VPS memblokir akses, build image untuk arsitektur VPS pada mesin yang dapat menjangkau registry, transfer melalui docker save/load, dan recreate backend dengan image yang sudah dibangun. Pastikan mount backend/app dan halaman frontend juga berisi kode baru.

Dashboard Node membaca demo-prototype.html saat setiap request. Untuk frontend Next.js lakukan build dan restart frontend. Dari browser buka dashboard HTTPS, login admin, pilih VM, buka Terminal SSH dan masukkan username serta password Ubuntu. Jalankan `hostname` dan `whoami` untuk memastikan tujuan dan akun. Gunakan Putuskan untuk menutup SSH. Menutup panel atau meninggalkan halaman juga menutup koneksi.

Jika terminal menolak host key, cocokkan identitas mesin dari konsol VM. Jika halaman terminal mengembalikan HTML dashboard atau 404, cek penerusan /api/ di Nginx. Jika HTTP 503 saat memuat xterm.js, periksa bahwa image backend telah dibangun dengan Dockerfile terbaru.
