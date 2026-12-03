# Agent NetPulse

Agent Python mengirim CPU, RAM, Disk, Network I/O, Uptime, dan Load Average ke backend NetPulse. Jalankan satu agent per mesin, dengan server key dari kartu yang didaftarkan untuk mesin itu.

> **Cara cepat:** Dari dashboard NetPulse (login sebagai `admin`), Anda dapat memasang agent secara otomatis melalui **Pasang Otomatis via SSH** atau menggunakan **Install Cepat 1 Baris** (Linux/Windows) tanpa konfigurasi manual. Langkah di bawah dipakai jika ingin memasang secara manual.

## Ubuntu

Jalankan dari direktori `agent/`.

~~~bash
python3 -m venv venv
./venv/bin/python -m pip install -r requirements.txt
test -f config.json || (umask 077; cp config.json.example config.json)
~~~

## Windows Server

Jalankan dari PowerShell di direktori `agent/` setelah Python tersedia.

~~~powershell
py -3 -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
if (-not (Test-Path config.json)) { Copy-Item config.json.example config.json }
~~~

## Konfigurasi dan tes

Edit `config.json` dengan URL API pusat dan key dari dashboard.

~~~json
{
  "api_url": "https://api.example.com/api/v1/ingest",
  "server_key": "ISI_DENGAN_SERVER_KEY",
  "interval_seconds": 10
}
~~~

Jika agent dan backend berjalan pada host Linux yang sama dengan API di port 8000, gunakan `http://127.0.0.1:8000/api/v1/ingest`.

Dari direktori `agent/`, jalankan `./venv/bin/python agent.py` di Ubuntu atau `.\venv\Scripts\python.exe agent.py` di Windows. Pastikan log menampilkan `200 OK` dan heartbeat kartu server terus maju. Tekan **Ctrl+C** untuk menghentikan tes di terminal.

Lihat [arsitektur dan deployment NetPulse](../README.md).
