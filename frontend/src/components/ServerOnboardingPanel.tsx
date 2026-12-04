"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  createEnrollTokenApi,
  createServerApi,
  EnrollCommandResult,
  getApiBaseUrl,
  probeSshHostApi,
  provisionViaSshApi,
  ServerItem,
  SSHProbeResult,
  SSHProvisionResult,
} from "@/lib/api";

interface ServerOnboardingPanelProps {
  existingServer?: ServerItem;
  onCompleted: () => Promise<void> | void;
  onClose?: () => void;
}

type OnboardingTab = "ssh" | "oneliner";

export default function ServerOnboardingPanel({
  existingServer,
  onCompleted,
  onClose,
}: ServerOnboardingPanelProps) {
  const [activeTab, setActiveTab] = useState<OnboardingTab>("ssh");

  // Shared fields
  const [serverName, setServerName] = useState(existingServer?.name || "");
  const [serverIp, setServerIp] = useState(existingServer?.ip_address || "");
  const [apiBaseUrl, setApiBaseUrl] = useState(() => getApiBaseUrl());

  // Tab 1: SSH auto-install state
  const [sshPort, setSshPort] = useState("22");
  const [sshUsername, setSshUsername] = useState("ubuntu");
  const [sshPassword, setSshPassword] = useState("");
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<SSHProbeResult | null>(null);
  const [provisioning, setProvisioning] = useState(false);
  const [provisionResult, setProvisionResult] = useState<SSHProvisionResult | null>(null);

  // Tab 2: One-line installer state
  const [createdServer, setCreatedServer] = useState<ServerItem | null>(existingServer || null);
  const [enrollLoading, setEnrollLoading] = useState(false);
  const [enrollResult, setEnrollResult] = useState<EnrollCommandResult | null>(null);

  // UI feedback
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  };

  const handleProbeSsh = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setProbeResult(null);
    setProbing(true);
    try {
      const result = await probeSshHostApi(serverIp.trim(), Number(sshPort) || 22);
      setProbeResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memeriksa host key SSH.");
    } finally {
      setProbing(false);
    }
  };

  const handleProvisionSsh = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!probeResult) return;
    setError("");
    setProvisioning(true);
    try {
      const result = await provisionViaSshApi({
        name: serverName.trim(),
        ip_address: serverIp.trim(),
        ssh_port: Number(sshPort) || 22,
        ssh_username: sshUsername.trim(),
        ssh_password: sshPassword,
        trusted_public_key: probeResult.public_key,
        api_base_url: apiBaseUrl.trim() || undefined,
        server_id: existingServer?.id,
      });
      setSshPassword("");
      setProvisionResult(result);
      await onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memasang agent melalui SSH.");
    } finally {
      setProvisioning(false);
    }
  };

  const handleGenerateOneLiner = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError("");
    setEnrollLoading(true);
    try {
      let target = createdServer;
      if (!target) {
        if (!serverName.trim() || !serverIp.trim()) {
          setError("Nama server dan IP address wajib diisi.");
          return;
        }
        target = await createServerApi(serverName.trim(), serverIp.trim());
        setCreatedServer(target);
        await onCompleted();
      }
      const cmdRes = await createEnrollTokenApi(target.id, apiBaseUrl.trim() || undefined);
      setEnrollResult(cmdRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat perintah instalasi.");
    } finally {
      setEnrollLoading(false);
    }
  };

  return (
    <div className="space-y-4 text-np-ink">
      {/* Tab switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-np-line bg-np-surface p-1">
        <button
          type="button"
          onClick={() => {
            setActiveTab("ssh");
            setError("");
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
            activeTab === "ssh"
              ? "bg-np-ink text-np-paper shadow-sm"
              : "text-np-muted hover:text-np-ink"
          }`}
        >
          <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
          Pasang Otomatis via SSH
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab("oneliner");
            setError("");
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
            activeTab === "oneliner"
              ? "bg-np-ink text-np-paper shadow-sm"
              : "text-np-muted hover:text-np-ink"
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          Install Cepat 1 Baris
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          {error}
        </div>
      )}

      {activeTab === "ssh" ? (
        provisionResult ? (
          <div className="space-y-4">
            <div className="space-y-2 rounded-xl border border-np-line bg-np-cream p-4 text-xs text-np-ink">
              <p className="text-sm font-semibold text-np-ink">
                VM {provisionResult.server.name} siap dipantau!
              </p>
              <ul className="space-y-1 text-np-muted">
                <li>
                  • Service Agent:{" "}
                  <code className="rounded bg-np-paper px-1.5 py-0.5 font-mono text-np-ink border border-np-line">
                    {provisionResult.service_mode}
                  </code>
                </li>
                <li>
                  • Telemetri Awal:{" "}
                  <span
                    className={
                      provisionResult.telemetry_verified
                        ? "font-semibold text-emerald-700"
                        : "font-semibold text-amber-700"
                    }
                  >
                    {provisionResult.telemetry_verified
                      ? "Terkirim & Terverifikasi"
                      : "Menunggu pengiriman periodik"}
                  </span>
                </li>
                <li>
                  • Pin Host Key Terminal SSH:{" "}
                  <span
                    className={
                      provisionResult.ssh_host_pinned
                        ? "font-semibold text-emerald-700"
                        : "font-semibold text-amber-700"
                    }
                  >
                    {provisionResult.ssh_host_pinned
                      ? "Aktif (siap pakai)"
                      : "Belum dipin (port non-22)"}
                  </span>
                </li>
                <li>
                  • Target API Ingest:{" "}
                  <code className="font-mono text-np-ink">{provisionResult.ingest_url}</code>
                </li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-2">
              {!existingServer && (
                <Link
                  href={`/servers/${provisionResult.server.id}`}
                  className="rounded-xl border border-np-line bg-np-paper px-4 py-2 text-xs font-semibold text-np-ink hover:bg-np-surface"
                >
                  Buka Detail Server
                </Link>
              )}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-np-ink px-5 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800"
                >
                  Selesai &amp; Tutup
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={probeResult ? handleProvisionSsh : handleProbeSsh} className="space-y-3.5">
            <p className="text-xs text-np-muted">
              Backend terhubung ke SSH VM untuk memasang agent dan mendaftarkan pin Terminal SSH secara otomatis. Password SSH hanya dipakai sekali dan tidak disimpan.
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-np-ink">
                  Nama Server / VM
                </label>
                <input
                  type="text"
                  required
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                  placeholder="VM-Ubuntu-01"
                  className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-np-ink">
                    IP Address VM
                  </label>
                  <input
                    type="text"
                    required
                    value={serverIp}
                    onChange={(e) => {
                      setServerIp(e.target.value);
                      setProbeResult(null);
                    }}
                    placeholder="100.x.x.x"
                    className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-np-ink">
                    Port SSH
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="65535"
                    required
                    value={sshPort}
                    onChange={(e) => {
                      setSshPort(e.target.value);
                      setProbeResult(null);
                    }}
                    className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 text-sm text-np-ink focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-np-ink">
                  Username SSH
                </label>
                <input
                  type="text"
                  required
                  value={sshUsername}
                  onChange={(e) => setSshUsername(e.target.value)}
                  placeholder="ubuntu / root"
                  className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-np-ink">
                  Password SSH
                </label>
                <input
                  type="password"
                  required={Boolean(probeResult)}
                  value={sshPassword}
                  onChange={(e) => setSshPassword(e.target.value)}
                  placeholder="Password akun VM"
                  className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-np-ink">
                URL API Backend (yang diakses dari VM)
              </label>
              <input
                type="url"
                required
                value={apiBaseUrl}
                onChange={(e) => setApiBaseUrl(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 font-mono text-xs text-np-ink focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
              />
            </div>

            {probeResult && (
              <div className="space-y-1 rounded-xl border border-np-line bg-np-cream p-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-np-ink">
                  <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  Konfirmasi Host Key SSH ({probeResult.algorithm})
                </p>
                <p className="break-all font-mono text-[11px] text-np-ink">
                  Fingerprint: {probeResult.fingerprint_sha256}
                </p>
                <p className="text-[11px] text-np-muted">
                  Pastikan fingerprint sesuai VM Anda sebelum menekan Konfirmasi &amp; Pasang Otomatis.
                </p>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-np-line bg-np-paper px-4 py-2 text-xs font-medium text-np-ink hover:bg-np-surface"
                >
                  Batal
                </button>
              )}
              {probeResult ? (
                <>
                  <button
                    type="button"
                    disabled={probing || provisioning}
                    onClick={handleProbeSsh}
                    className="rounded-xl border border-np-line bg-np-paper px-3.5 py-2 text-xs font-medium text-np-ink hover:bg-np-surface disabled:opacity-50"
                  >
                    Cek Ulang Key
                  </button>
                  <button
                    type="submit"
                    disabled={provisioning}
                    className="rounded-xl bg-np-ink px-4 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800 disabled:opacity-50"
                  >
                    {provisioning ? "Memasang Agent..." : "Konfirmasi & Pasang Otomatis"}
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  disabled={probing}
                  className="rounded-xl bg-np-ink px-4 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800 disabled:opacity-50"
                >
                  {probing ? "Memeriksa SSH..." : "Cek Host Key SSH"}
                </button>
              )}
            </div>
          </form>
        )
      ) : enrollResult ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-np-line bg-np-cream p-3 text-xs text-np-ink">
            Perintah berlaku satu kali hingga{" "}
            <strong>{new Date(enrollResult.expires_at).toLocaleTimeString("id-ID")}</strong>.
            Salin dan jalankan di terminal VM target (mendukung Linux &amp; Windows).
          </div>

          {enrollResult.is_loopback_warning && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                URL API saat ini menunjuk ke <code>localhost/127.0.0.1</code>. Jika VM berada di mesin lain, ganti URL API Backend ke IP/domain VPS lalu klik <strong>Buat Ulang Perintah</strong>.
              </span>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-np-ink">Ubuntu / Linux (bash)</span>
              <button
                type="button"
                onClick={() => copyText("linux", enrollResult.linux_command)}
                className="flex items-center gap-1 rounded-lg border border-np-line bg-np-surface px-2.5 py-1 text-[11px] font-medium text-np-ink hover:bg-np-cream"
              >
                {copiedId === "linux" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedId === "linux" ? "Tersalin" : "Salin"}
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto rounded-xl bg-np-ink p-3 font-mono text-[11px] text-np-cream">
              {enrollResult.linux_command}
            </pre>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-np-ink">Windows (PowerShell)</span>
              <button
                type="button"
                onClick={() => copyText("windows", enrollResult.windows_command)}
                className="flex items-center gap-1 rounded-lg border border-np-line bg-np-surface px-2.5 py-1 text-[11px] font-medium text-np-ink hover:bg-np-cream"
              >
                {copiedId === "windows" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedId === "windows" ? "Tersalin" : "Salin"}
              </button>
            </div>
            <pre className="mt-1.5 overflow-x-auto rounded-xl bg-np-ink p-3 font-mono text-[11px] text-np-cream">
              {enrollResult.windows_command}
            </pre>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">
              <label className="block text-[11px] font-medium text-np-muted">
                Ubah URL API Backend
              </label>
              <input
                type="url"
                value={apiBaseUrl}
                onChange={(e) => setApiBaseUrl(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-1.5 font-mono text-xs text-np-ink focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
              />
            </div>
            <button
              type="button"
              disabled={enrollLoading}
              onClick={() => handleGenerateOneLiner()}
              className="flex items-center gap-1.5 rounded-xl border border-np-line bg-np-paper px-3 py-2 text-xs font-semibold text-np-ink hover:bg-np-surface disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${enrollLoading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Buat Ulang Perintah
            </button>
          </div>

          {createdServer?.api_key && (
            <details className="rounded-xl border border-np-line bg-np-surface p-3 text-xs">
              <summary className="cursor-pointer font-semibold text-np-ink">
                Konfigurasi Manual (X-Server-Key &amp; config.json)
              </summary>
              <div className="mt-3 space-y-2">
                <div className="flex items-center gap-2">
                  <code className="flex-1 overflow-x-auto rounded-lg border border-np-line bg-np-paper px-2.5 py-1.5 font-mono text-[11px] text-np-ink">
                    {createdServer.api_key}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText("key", createdServer.api_key || "")}
                    className="rounded-lg bg-np-ink px-2.5 py-1.5 text-[11px] font-medium text-np-paper hover:bg-neutral-800"
                  >
                    {copiedId === "key" ? "Tersalin" : "Copy"}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-np-ink p-2.5 font-mono text-[11px] text-np-cream">
{`{
  "api_url": "${enrollResult.ingest_url}",
  "server_key": "${createdServer.api_key}",
  "interval_seconds": 10
}`}
                </pre>
              </div>
            </details>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {!existingServer && createdServer && (
              <Link
                href={`/servers/${createdServer.id}`}
                className="rounded-xl border border-np-line bg-np-paper px-4 py-2 text-xs font-semibold text-np-ink hover:bg-np-surface"
              >
                Buka Detail Server
              </Link>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-np-ink px-5 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800"
              >
                Selesai &amp; Tutup
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleGenerateOneLiner} className="space-y-3.5">
          <p className="text-xs text-np-muted">
            Cocok untuk VM di balik NAT/firewall atau Windows Server. Cukup salin dan jalankan 1 baris perintah di VM target — agent &amp; pin SSH akan dipasang otomatis.
          </p>

          {!createdServer && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-np-ink">
                  Nama Server / VM Target
                </label>
                <input
                  type="text"
                  required
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                  placeholder="Contoh: VM-Ubuntu-01"
                  className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-np-ink">
                  Alamat IP Server
                </label>
                <input
                  type="text"
                  required
                  value={serverIp}
                  onChange={(e) => setServerIp(e.target.value)}
                  placeholder="Contoh: 192.168.1.50"
                  className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-np-ink">
              URL API Backend (yang diakses dari VM)
            </label>
            <input
              type="url"
              required
              value={apiBaseUrl}
              onChange={(e) => setApiBaseUrl(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-np-line bg-np-surface px-3 py-2 font-mono text-xs text-np-ink focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-np-line bg-np-paper px-4 py-2 text-xs font-medium text-np-ink hover:bg-np-surface"
              >
                Batal
              </button>
            )}
            <button
              type="submit"
              disabled={enrollLoading}
              className="rounded-xl bg-np-ink px-4 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800 disabled:opacity-50"
            >
              {enrollLoading ? "Membuat Perintah..." : "Buat Perintah 1 Baris"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
