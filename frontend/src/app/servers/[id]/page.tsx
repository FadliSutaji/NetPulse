"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Bell,
  Check,
  Copy,
  Cpu,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AppShell from "@/components/AppShell";
import ServerOnboardingPanel from "@/components/ServerOnboardingPanel";
import {
  AlertLogItem,
  fetchAlertLogs,
  fetchServerMetrics,
  fetchServers,
  getApiBaseUrl,
  getAuthSession,
  MetricPoint,
  ServerItem,
  updateServerThresholdsApi,
} from "@/lib/api";

function getTerminalDestination(serverId: string): string | null {
  try {
    const destinations = JSON.parse(process.env.NEXT_PUBLIC_TERMINAL_URLS || "{}");
    const value = destinations?.[serverId];
    if (typeof value !== "string") return null;
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function ServerDetailContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const serverId = params.id as string;

  const [allServers, setAllServers] = useState<ServerItem[]>([]);
  const [server, setServer] = useState<ServerItem | null>(null);
  const [latest, setLatest] = useState<MetricPoint | null>(null);
  const [history, setHistory] = useState<MetricPoint[]>([]);
  const [alerts, setAlerts] = useState<AlertLogItem[]>([]);
  const [copied, setCopied] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(searchParams.get("action") === "terminal");
  const [onboardOpen, setOnboardOpen] = useState(searchParams.get("action") === "onboard");
  const [thresholdDraft, setThresholdDraft] = useState({
    cpu_threshold: "85",
    ram_threshold: "90",
    disk_threshold: "90",
  });
  const [thresholdDirty, setThresholdDirty] = useState(false);
  const [thresholdSaving, setThresholdSaving] = useState(false);
  const [thresholdMessage, setThresholdMessage] = useState("");
  const [error, setError] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      setError("");
      const serversList = await fetchServers();
      setAllServers(serversList);
      const found = serversList.find((s) => s.id === serverId) || null;
      setServer(found);
      if (found && !thresholdDirty) {
        setThresholdDraft({
          cpu_threshold: String(found.cpu_threshold),
          ram_threshold: String(found.ram_threshold),
          disk_threshold: String(found.disk_threshold),
        });
      }

      const { latest: latestPt, history: histSeries } = await fetchServerMetrics(serverId);
      setLatest(latestPt);
      setHistory(histSeries);

      const srvAlerts = await fetchAlertLogs(serverId);
      setAlerts(srvAlerts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data");
    }
  }, [serverId, thresholdDirty]);

  useEffect(() => {
    const session = getAuthSession();
    if (!session.token) {
      router.replace("/login");
      return;
    }
    setIsAdmin(session.user?.role === "admin");
    loadDetail();
    const interval = setInterval(loadDetail, 4000);
    return () => clearInterval(interval);
  }, [router, loadDetail]);

  const copyKey = () => {
    if (!server?.api_key) return;
    navigator.clipboard.writeText(server.api_key);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const saveThresholds = async (event: React.FormEvent) => {
    event.preventDefault();
    setThresholdSaving(true);
    setThresholdMessage("");
    try {
      const updated = await updateServerThresholdsApi(serverId, {
        cpu_threshold: Number(thresholdDraft.cpu_threshold),
        ram_threshold: Number(thresholdDraft.ram_threshold),
        disk_threshold: Number(thresholdDraft.disk_threshold),
      });
      setServer(updated);
      setThresholdDirty(false);
      setThresholdMessage("Threshold berhasil disimpan.");
    } catch (err) {
      setThresholdMessage(err instanceof Error ? err.message : "Gagal menyimpan threshold.");
    } finally {
      setThresholdSaving(false);
    }
  };

  if (!server) {
    return (
      <AppShell servers={allServers} activeServerId={serverId} alertsCount={alerts.length}>
        <div className="px-6 py-16 text-center text-sm text-np-muted">
          {error || "Memuat detail server..."}
        </div>
      </AppShell>
    );
  }

  const cpuVal = server.status === "OFFLINE" ? 0 : latest?.cpu_percent ?? 0;
  const ramVal = server.status === "OFFLINE" ? 0 : latest?.ram_percent ?? 0;
  const ramUsedGb =
    server.status === "OFFLINE"
      ? "0.0"
      : ((latest?.ram_used_bytes || 0) / 1024 ** 3).toFixed(2);
  const ramTotalGb = ((latest?.ram_total_bytes || 8589934592) / 1024 ** 3).toFixed(1);

  const chartData = history.map((pt) => ({
    timeLabel: new Date(pt.time).toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
    cpu: pt.cpu_percent,
    ram: pt.ram_percent,
  }));

  const terminalDestination = getTerminalDestination(server.id);
  const apiBase = getApiBaseUrl();
  const sameOriginTerminal =
    new URL(apiBase, window.location.origin).origin === window.location.origin;

  return (
    <AppShell servers={allServers} activeServerId={server.id} alertsCount={alerts.length}>
      {/* Warm Cream Top Header */}
      <section className="border-b border-np-line bg-np-cream px-5 py-6 sm:px-8">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <Link
              href="/dashboard?tab=servers"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-np-muted hover:text-np-ink transition"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Kembali ke Daftar Server
            </Link>

            <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-np-ink">{server.name}</h1>
              <span className="rounded-lg border border-np-line bg-np-paper px-2.5 py-1 font-mono text-xs text-np-ink">
                {server.ip_address || "IP tidak tercatat"}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  server.ssh_host_pinned
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-np-line bg-np-paper text-np-muted"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {server.ssh_host_pinned ? "SSH Terdaftar" : "SSH Belum Dipin"}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-bold ${
                  server.status === "ONLINE"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : server.status === "WARNING"
                    ? "border-amber-200 bg-amber-50 text-amber-900"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    server.status === "ONLINE"
                      ? "bg-emerald-600"
                      : server.status === "WARNING"
                      ? "bg-amber-600"
                      : "bg-rose-600"
                  }`}
                  aria-hidden="true"
                />
                {server.status}
              </span>
            </div>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2.5">
              {(terminalDestination || sameOriginTerminal) &&
                (terminalDestination ? (
                  <a
                    href={terminalDestination}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-np-ink px-4 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800 transition"
                  >
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    Terminal SSH
                  </a>
                ) : (
                  <button
                    type="button"
                    aria-expanded={terminalOpen}
                    onClick={() => setTerminalOpen(!terminalOpen)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-np-ink px-4 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800 transition"
                  >
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    {terminalOpen ? "Tutup Terminal" : "Terminal SSH"}
                  </button>
                ))}
              <button
                type="button"
                aria-expanded={onboardOpen}
                onClick={() => setOnboardOpen(!onboardOpen)}
                className="rounded-xl border border-np-line bg-np-paper px-4 py-2 text-xs font-semibold text-np-ink hover:bg-np-surface transition"
              >
                {onboardOpen ? "Tutup Panel Pemasangan" : "Pasang / Hubungkan Ulang VM"}
              </button>
            </div>
          )}
        </div>

        {isAdmin && !terminalDestination && sameOriginTerminal && terminalOpen && (
          <div className="mt-4">
            {window.location.protocol === "https:" ? (
              <iframe
                key={server.id}
                title="Terminal SSH"
                className="h-[65vh] w-full rounded-2xl border border-np-line bg-np-ink"
                src={`/api/v1/terminal/assets/index.html?${new URLSearchParams({
                  server: server.id,
                  name: server.name,
                })}`}
              />
            ) : (
              <p className="rounded-xl border border-np-line bg-np-paper px-4 py-2.5 text-xs text-np-muted">
                Buka dashboard melalui HTTPS untuk login Terminal SSH.
              </p>
            )}
          </div>
        )}

        {isAdmin && onboardOpen && (
          <div className="mt-4 rounded-2xl border border-np-line bg-np-paper p-5">
            <ServerOnboardingPanel
              existingServer={server}
              onCompleted={loadDetail}
              onClose={() => setOnboardOpen(false)}
            />
          </div>
        )}
      </section>

      <div className="space-y-6 px-5 py-6 sm:px-8">
        {error && (
          <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {error}
          </p>
        )}

        {/* Kartu Ringkasan Metrik Realtime */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-np-line bg-np-surface p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-np-muted">
              <span>REAL-TIME CPU LOAD</span>
              <Cpu className="h-4 w-4 text-np-ink" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-3xl font-bold text-np-ink">
              {cpuVal.toFixed(1)}%
            </p>
            <p className="mt-1 text-xs text-np-muted">
              Logical Cores: {latest?.cpu_cores || 1} vCPU (Batas: {server.cpu_threshold}%)
            </p>
          </div>

          <div className="rounded-2xl border border-np-line bg-np-surface p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-np-muted">
              <span>REAL-TIME MEMORY (RAM)</span>
              <HardDrive className="h-4 w-4 text-np-ink" aria-hidden="true" />
            </div>
            <p className="mt-2 font-mono text-3xl font-bold text-np-ink">
              {ramVal.toFixed(1)}%
            </p>
            <p className="mt-1 text-xs text-np-muted">
              Terpakai: {ramUsedGb} GB dari {ramTotalGb} GB (Batas: {server.ram_threshold}%)
            </p>
          </div>

          <div className="rounded-2xl border border-np-line bg-np-surface p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-np-muted">
              <span>AGENT AUTHENTICATION KEY</span>
              <Terminal className="h-4 w-4 text-np-ink" aria-hidden="true" />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 truncate rounded-lg border border-np-line bg-np-paper px-2.5 py-1.5 font-mono text-xs text-np-ink">
                {server.api_key || "API key hanya ditampilkan saat server dibuat"}
              </code>
              {server.api_key && (
                <button
                  type="button"
                  onClick={copyKey}
                  className="rounded-lg border border-np-line bg-np-paper p-1.5 text-np-ink hover:bg-np-cream transition"
                  title="Salin X-Server-Key"
                >
                  {copied ? (
                    <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-np-muted">
              Heartbeat Terakhir:{" "}
              <span className="font-medium text-np-ink">
                {server.last_seen_at
                  ? new Date(server.last_seen_at).toLocaleTimeString("id-ID")
                  : "Belum ada heartbeat"}
              </span>
            </p>
          </div>
        </div>

        {/* Extended VM Telemetry Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-np-line bg-np-paper p-5">
            <p className="text-xs font-semibold text-np-muted">ROOT DISK</p>
            <p className="mt-2 font-mono text-2xl font-bold text-np-ink">
              {latest?.disk_percent?.toFixed(1) ?? "—"}
              {latest?.disk_percent != null ? "%" : ""}
            </p>
            <p className="mt-1 text-xs text-np-muted">Batas alert: {server.disk_threshold}%</p>
          </div>

          <div className="rounded-2xl border border-np-line bg-np-paper p-5">
            <p className="text-xs font-semibold text-np-muted">DISK I/O</p>
            <p className="mt-2 font-mono text-xs font-medium text-np-ink">
              Baca: {((latest?.disk_read_bytes_per_sec ?? 0) / 1024 ** 2).toFixed(2)} MB/s
            </p>
            <p className="mt-1 font-mono text-xs font-medium text-np-ink">
              Tulis: {((latest?.disk_write_bytes_per_sec ?? 0) / 1024 ** 2).toFixed(2)} MB/s
            </p>
          </div>

          <div className="rounded-2xl border border-np-line bg-np-paper p-5">
            <p className="text-xs font-semibold text-np-muted">NETWORK BANDWIDTH</p>
            <p className="mt-2 font-mono text-xs font-medium text-np-ink">
              Kirim: {((latest?.network_sent_bytes_per_sec ?? 0) / 1024 ** 2).toFixed(2)} MB/s
            </p>
            <p className="mt-1 font-mono text-xs font-medium text-np-ink">
              Terima: {((latest?.network_recv_bytes_per_sec ?? 0) / 1024 ** 2).toFixed(2)} MB/s
            </p>
          </div>

          <div className="rounded-2xl border border-np-line bg-np-paper p-5">
            <p className="text-xs font-semibold text-np-muted">LOAD / UPTIME</p>
            <p className="mt-2 font-mono text-xs font-medium text-np-ink">
              Load 1/5/15m: {latest?.load_1m?.toFixed(2) ?? "—"} / {latest?.load_5m?.toFixed(2) ?? "—"} /{" "}
              {latest?.load_15m?.toFixed(2) ?? "—"}
            </p>
            <p className="mt-1 font-mono text-xs font-medium text-np-ink">
              Uptime: {latest?.uptime_seconds != null ? `${Math.floor(latest.uptime_seconds / 86400)} hari` : "—"}
            </p>
          </div>
        </div>

        {/* Threshold Form */}
        <form onSubmit={saveThresholds} className="rounded-2xl border border-np-line bg-np-surface p-5">
          <div className="flex flex-wrap items-end gap-4">
            {(["cpu_threshold", "ram_threshold", "disk_threshold"] as const).map((field) => (
              <label key={field} className="text-xs font-semibold text-np-ink">
                {field.replace("_threshold", "").toUpperCase()} threshold (%)
                <input
                  type="number"
                  min="1"
                  max="100"
                  step="0.5"
                  required
                  value={thresholdDraft[field]}
                  disabled={!isAdmin}
                  onChange={(e) => {
                    setThresholdDirty(true);
                    setThresholdMessage("");
                    setThresholdDraft((old) => ({ ...old, [field]: e.target.value }));
                  }}
                  className="mt-1 block w-28 rounded-xl border border-np-line bg-np-paper px-3 py-2 font-mono text-sm text-np-ink focus:border-np-ink focus:outline-none disabled:opacity-50"
                />
              </label>
            ))}
            {isAdmin && (
              <button
                type="submit"
                disabled={thresholdSaving}
                className="rounded-xl bg-np-ink px-4 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800 disabled:opacity-50 transition"
              >
                {thresholdSaving ? "Menyimpan..." : "Simpan Threshold"}
              </button>
            )}
            {thresholdMessage && (
              <span className="text-xs font-semibold text-emerald-700">{thresholdMessage}</span>
            )}
          </div>
        </form>

        {/* 2 Grafik Garis Real-Time (CPU & RAM) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-np-line bg-np-paper p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-np-ink">
                  <Cpu className="h-4 w-4 text-np-ink" aria-hidden="true" />
                  Tren Penggunaan CPU (%)
                </h3>
                <p className="text-xs text-np-muted">
                  Data deret waktu TimescaleDB (Auto-refresh)
                </p>
              </div>
              <RefreshCw className="h-4 w-4 animate-spin text-np-muted" aria-hidden="true" />
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="cpuGradLight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1f1f1f" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#1f1f1f" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e6df" />
                  <XAxis dataKey="timeLabel" stroke="#63635e" fontSize={11} tickMargin={8} />
                  <YAxis domain={[0, 100]} stroke="#63635e" fontSize={11} tickFormatter={(v) => `${v}%`} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#ffffff",
                      borderColor: "#e5e6df",
                      borderRadius: "12px",
                      color: "#1f1f1f",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="cpu"
                    name="CPU Usage (%)"
                    stroke="#1f1f1f"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#cpuGradLight)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl border border-np-line bg-np-paper p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-np-ink">
                  <HardDrive className="h-4 w-4 text-np-muted" aria-hidden="true" />
                  Tren Penggunaan Memory / RAM (%)
                </h3>
                <p className="text-xs text-np-muted">Kapasitas total: {ramTotalGb} GB</p>
              </div>
              <RefreshCw className="h-4 w-4 animate-spin text-np-muted" aria-hidden="true" />
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="ramGradLight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#63635e" stopOpacity={0.26} />
                      <stop offset="95%" stopColor="#63635e" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e6df" />
                  <XAxis dataKey="timeLabel" stroke="#63635e" fontSize={11} tickMargin={8} />
                  <YAxis domain={[0, 100]} stroke="#63635e" fontSize={11} tickFormatter={(v) => `${v}%`} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#ffffff",
                      borderColor: "#e5e6df",
                      borderRadius: "12px",
                      color: "#1f1f1f",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="ram"
                    name="RAM Usage (%)"
                    stroke="#63635e"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#ramGradLight)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Log Alert Khusus Server Ini */}
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-np-ink">
            <Bell className="h-4 w-4 text-np-muted" aria-hidden="true" />
            Log Peringatan Server ({server.name})
          </h3>

          <div className="mt-3 overflow-hidden rounded-2xl border border-np-line bg-np-paper">
            {alerts.length === 0 ? (
              <div className="p-6 text-center text-xs text-np-muted">
                Belum ada insiden pada server ini. Alert akan muncul saat agent melaporkan masalah.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-np-line bg-np-surface uppercase text-np-muted">
                    <tr>
                      <th className="px-4 py-3">Waktu</th>
                      <th className="px-4 py-3">Tipe</th>
                      <th className="px-4 py-3">Severity</th>
                      <th className="px-4 py-3">Detail Pesan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-np-line">
                    {alerts.map((a) => (
                      <tr key={a.id} className="hover:bg-np-cream/40">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-np-muted">
                          {new Date(a.triggered_at).toLocaleString("id-ID")}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-np-ink">
                          {a.alert_type}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                              a.severity === "CRITICAL"
                                ? "border-rose-200 bg-rose-50 text-rose-800"
                                : a.severity === "RESOLVED"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : "border-amber-200 bg-amber-50 text-amber-900"
                            }`}
                          >
                            {a.severity}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-np-muted">{a.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default function ServerDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-np-cream text-np-ink">
          <div className="flex items-center gap-2.5 text-sm text-np-muted">
            <Activity className="h-4 w-4 animate-pulse text-np-ink" aria-hidden="true" />
            <span>Memuat Detail Server...</span>
          </div>
        </div>
      }
    >
      <ServerDetailContent />
    </Suspense>
  );
}
