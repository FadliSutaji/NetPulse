# Dashboard NetPulse

Dashboard Next.js untuk monitoring, pengelolaan server, dan Terminal SSH.

~~~bash
npm ci
npm run dev
~~~

Buka `http://localhost:3000`. Dashboard memakai backend pada port 8000 secara default. Untuk API lain, isi `NEXT_PUBLIC_API_URL` di `.env.local` dengan URL yang berakhiran `/api/v1`.

Pada Vercel, gunakan root repo `./` agar `vercel.json` memilih service `frontend/`. Set `NEXT_PUBLIC_API_URL` ke API HTTPS VPS sebelum build. Untuk terminal mandiri per VM, isi `NEXT_PUBLIC_TERMINAL_URLS` sesuai [panduan Terminal SSH](../docs/terminal-ssh.md). Perubahan variabel `NEXT_PUBLIC_*` berlaku setelah build baru.

Untuk menjalankan build produksi sendiri, gunakan `npm run build` lalu `npm start`. `npm run demo` menjalankan prototipe Node yang terpisah. Untuk memakai data asli, login dengan akun backend dan pastikan indikator **Live Backend API** tampil.

Lihat [panduan deployment utama](../README.md).
