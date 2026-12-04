"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Cpu,
  HardDrive,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import AppShell, { DashboardTab } from "@/components/AppShell";
import ServerOnboardingPanel from "@/components/ServerOnboardingPanel";
import {
  AlertLogItem,
  deleteServerApi,
  fetchAlertLogs,
  fetchServerMetrics,
  fetchServers,
  getAuthSession,
  MetricPoint,
  ServerItem,
} from "@/lib/api";

const VALID_TABS: DashboardTab[] = ["overview", "servers", "onboarding", "alerts", "terminals"];

function normalizeTab(raw: string | null): DashboardTab {
  if (raw && (VALID_TABS as string[]).includes(raw)) {
    return raw as DashboardTab;
  }
  return "overview";
}

function FleetHealthGauge({ percent }: { percent: number }) {
  const totalTicks = 30;
  const filledTicks = Math.round((Math.max(0, Math.min(100, percent)) / 100) * totalTicks);
  const cx = 110;
  const cy = 104;
  const rInner = 68;
  const rOuter = 88;

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex items-end justify-center">
        <svg width="220" height="122" viewBox="0 0 220 122" aria-label={`Kesehatan fleet ${percent}%`}>
          {Array.from({ length: totalTicks }).map((_, idx) => {
            const angle = Math.PI - (idx / (totalTicks - 1)) * Math.PI;
            const x1 = cx + rInner * Math.cos(angle);
            const y1 = cy - rInner * Math.sin(angle);
            const x2 = cx + rOuter * Math.cos(angle);
            const y2 = cy - rOuter * Math.sin(angle);
            const isFilled = idx < filledTicks;
            return (
              <line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={isFilled ? "#1f1f1f" : "#d4d6c8"}
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            );
          })}
        </svg>
        <div className="absolute bottom-2 text-center">
          <p className="font-mono text-3xl font-bold tracking-tight text-np-ink">{percent}%</p>
          <p className="text-[11px] font-medium text-np-muted">Node beroperasi sehat</p>
        </div>
      </div>
    </div>
  );
}

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = normalizeTab(searchParams.get("tab"));

  const [servers, setServers] = useState<ServerItem[]>([]);
  const [latestMap, setLatestMap] = useState<Record<string, MetricPoint | null>>({});
  const [alerts, setAlerts] = useState<AlertLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ONLINE" | "WARNING" | "OFFLINE">("ALL");
  const [sortBy, setSortBy] = useState<"recent" | "name" | "cpu" | "ram">("recent");
  const [alertSeverityFilter, setAlertSeverityFilter] = useState<"ALL" | "CRITICAL" | "WARNING" | "RESOLVED">("ALL");
  const [alertServerFilter, setAlertServerFilter] = useState<string>("ALL");

  // Modal Tambah Server
  const [isAddOpen, setIsAddOpen] = useState(false);

  const loadDashboardData = useCallback(async () => {
    try {
      setError("");
      const srvList = await fetchServers();
      setServers(srvList);

      const metricsObj: Record<string, MetricPoint | null> = {};
      await Promise.all(
        srvList.map(async (srv) => {
          const { latest } = await fetchServerMetrics(srv.id);
          metricsObj[srv.id] = latest;
        })
      );
      setLatestMap(metricsObj);

      const alertList = await fetchAlertLogs();
      setAlerts(alertList);
      setLoading(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data");
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const session = getAuthSession();
    if (!session.token) {
      router.replace("/login");
      return;
    }
    setIsAdmin(session.user?.role === "admin");
    loadDashboardData();
    const timer = setInterval(loadDashboardData, 6000);
    return () => clearInterval(timer);
  }, [router, loadDashboardData]);

  const selectTab = (tab: DashboardTab) => {
    router.push(tab === "overview" ? "/dashboard" : `/dashboard?tab=${tab}`);
  };

  const handleDeleteServer = async (id: string, name: string) => {
    if (!confirm(`Hapus server "${name}" dari pemantauan NetPulse?`)) return;
    try {
      await deleteServerApi(id);
      await loadDashboardData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operasi gagal");
    }
  };

  const serverNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of servers) map[s.id] = s.name;
    return map;
  }, [servers]);

  const filteredServers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = servers.filter((srv) => {
      if (statusFilter !== "ALL" && srv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        srv.name.toLowerCase().includes(q) ||
        (srv.ip_address || "").toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "cpu") {
        const cpuA = a.status === "OFFLINE" ? 0 : latestMap[a.id]?.cpu_percent ?? 0;
        const cpuB = b.status === "OFFLINE" ? 0 : latestMap[b.id]?.cpu_percent ?? 0;
        return cpuB - cpuA;
      }
      if (sortBy === "ram") {
        const ramA = a.status === "OFFLINE" ? 0 : latestMap[a.id]?.ram_percent ?? 0;
        const ramB = b.status === "OFFLINE" ? 0 : latestMap[b.id]?.ram_percent ?? 0;
        return ramB - ramA;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [servers, searchQuery, statusFilter, sortBy, latestMap]);

  const filteredAlerts = useMemo(() => {
    return alerts.filter((item) => {
      if (alertSeverityFilter !== "ALL" && item.severity !== alertSeverityFilter) return false;
      if (alertServerFilter !== "ALL" && item.server_id !== alertServerFilter) return false;
      return true;
    });
  }, [alerts, alertSeverityFilter, alertServerFilter]);

  const onlineServers = filteredServers.filter((s) => s.status === "ONLINE");
  const warningServers = filteredServers.filter((s) => s.status === "WARNING");
  const offlineServers = filteredServers.filter((s) => s.status === "OFFLINE");

  const healthPercent =
    servers.length === 0
      ? 100
      : Math.round((servers.filter((s) => s.status === "ONLINE").length / servers.length) * 100);

  const chartNodes = servers.slice(0, 6);

  const renderStatusPill = (status: ServerItem["status"], darkCard = false) => {
    const dot =
      status === "ONLINE"
        ? "bg-emerald-500"
        : status === "WARNING"
        ? "bg-amber-500"
        : "bg-rose-500";
    const cls = darkCard
      ? "border-white/20 bg-white/10 text-np-cream"
      : status === "ONLINE"
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : status === "WARNING"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : "border-rose-200 bg-rose-50 text-rose-800";
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}>
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
        {status}
      </span>
    );
  };

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={selectTab}
      servers={servers}
      alertsCount={alerts.length}
    >
      {error && (
        <div className="mx-5 mt-5 sm:mx-8">
          <p
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800"
          >
            {error}
          </p>
        </div>
      )}

      {/* TAB 1: RINGKASAN (OVERVIEW) */}
      {activeTab === "overview" && (
        <div>
          {/* Warm Cream Hero Banner inspired by reference */}
          <section className="border-b border-np-line bg-np-cream px-5 py-6 sm:px-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-md">
                <Search
                  className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-np-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama server atau IP..."
                  aria-label="Cari server"
                  className="block w-full rounded-xl border border-np-line bg-np-paper py-2 pl-10 pr-3.5 text-xs text-np-ink placeholder:text-np-muted focus:border-np-ink focus:outline-none transition"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={loadDashboardData}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-np-line bg-np-paper px-3.5 py-2 text-xs font-medium text-np-ink hover:bg-np-surface transition"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-np-muted" aria-hidden="true" />
                  Refresh
                </button>

                <button
                  type="button"
                  disabled={!isAdmin}
                  title={isAdmin ? "Daftarkan server atau VM baru" : "Hanya admin yang dapat menambah server"}
                  onClick={() => setIsAddOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-np-ink px-4 py-2 text-xs font-semibold text-np-paper shadow-sm hover:bg-neutral-800 disabled:opacity-45 transition"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Tambah Server
                </button>
              </div>
            </div>

            {/* 3-Column Analytics Strip */}
            <div className="mt-7 grid grid-cols-1 items-center gap-7 lg:grid-cols-12">
              {/* Column 1: Paired Bar Chart (CPU solid #1f1f1f, RAM striped) */}
              <div className="lg:col-span-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-np-ink">Distribusi Beban Node</h2>
                    <p className="text-[11px] text-np-muted">Perbandingan CPU &amp; RAM real-time</p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-np-muted">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-np-ink" aria-hidden="true" />
                      CPU
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="np-stripe-bar h-2.5 w-2.5 rounded-sm border border-[#cfd1c4]" aria-hidden="true" />
                      RAM
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-end gap-3">
                  <div className="flex h-28 flex-col justify-between pb-5 font-mono text-[10px] text-np-muted">
                    <span>100</span>
                    <span>50</span>
                    <span>0</span>
                  </div>

                  {chartNodes.length === 0 ? (
                    <div className="flex h-28 flex-1 items-center justify-center rounded-2xl border border-dashed border-np-line bg-np-paper/60 text-xs text-np-muted">
                      Belum ada data telemetri node
                    </div>
                  ) : (
                    <div className="grid flex-1 grid-cols-6 items-end gap-2.5">
                      {chartNodes.map((srv) => {
                        const metric = latestMap[srv.id];
                        const cpu = srv.status === "OFFLINE" ? 4 : Math.max(6, metric?.cpu_percent ?? 0);
                        const ram = srv.status === "OFFLINE" ? 4 : Math.max(6, metric?.ram_percent ?? 0);
                        return (
                          <Link
                            key={srv.id}
                            href={`/servers/${srv.id}`}
                            title={`${srv.name}: CPU ${(metric?.cpu_percent ?? 0).toFixed(1)}% · RAM ${(metric?.ram_percent ?? 0).toFixed(1)}%`}
                            className="group flex flex-col items-center gap-1.5"
                          >
                            <div className="flex h-24 w-full items-end justify-center gap-1">
                              <span
                                className="w-2.5 rounded-t-md bg-np-ink transition-all duration-300 group-hover:bg-neutral-700"
                                style={{ height: `${Math.min(100, cpu)}%` }}
                              />
                              <span
                                className="np-stripe-bar w-2.5 rounded-t-md border border-[#cfd1c4] transition-all duration-300"
                                style={{ height: `${Math.min(100, ram)}%` }}
                              />
                            </div>
                            <span className="w-full truncate text-center text-[10px] font-medium text-np-muted group-hover:text-np-ink">
                              {srv.name}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Column 2: Fleet Health Semicircle Gauge */}
              <div className="flex justify-center lg:col-span-3">
                <FleetHealthGauge percent={healthPercent} />
              </div>

              {/* Column 3: Large Editorial KPI Counters */}
              <div className="grid grid-cols-2 gap-4 lg:col-span-4">
                <button
                  type="button"
                  onClick={() => selectTab("servers")}
                  className="group flex flex-col justify-between rounded-2xl border border-np-line bg-np-paper/80 p-4 text-left hover:border-np-ink transition"
                >
                  <p className="font-mono text-3xl font-bold tracking-tight text-np-ink">
                    {servers.length}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="font-medium text-np-muted group-hover:text-np-ink">
                      Total Server
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-np-muted group-hover:translate-x-0.5 group-hover:text-np-ink transition" aria-hidden="true" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => selectTab("alerts")}
                  className="group flex flex-col justify-between rounded-2xl border border-np-line bg-np-paper/80 p-4 text-left hover:border-np-ink transition"
                >
                  <p className="font-mono text-3xl font-bold tracking-tight text-np-ink">
                    {alerts.length}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="font-medium text-np-muted group-hover:text-np-ink">
                      Log Peringatan
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-np-muted group-hover:translate-x-0.5 group-hover:text-np-ink transition" aria-hidden="true" />
                  </div>
                </button>
              </div>
            </div>
          </section>

          {/* Status Kanban-style Columns Board */}
          <section className="px-5 py-6 sm:px-8">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-bold tracking-tight text-np-ink">
                Ringkasan Kondisi Fleet
              </h1>
              <span className="text-xs text-np-muted">
                Klik kartu server untuk grafik metrik, threshold, dan Terminal SSH
              </span>
            </div>

            {loading ? (
              <div className="rounded-2xl border border-np-line bg-np-surface p-12 text-center text-sm text-np-muted">
                Memuat data telemetri server...
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {[
                  {
                    key: "ONLINE",
                    title: "Online",
                    icon: Wifi,
                    items: onlineServers,
                    emptyText: "Belum ada server berstatus ONLINE.",
                  },
                  {
                    key: "WARNING",
                    title: "High Load (Warning)",
                    icon: AlertTriangle,
                    items: warningServers,
                    emptyText: "Tidak ada server melewati ambang batas.",
                  },
                  {
                    key: "OFFLINE",
                    title: "Offline",
                    icon: WifiOff,
                    items: offlineServers,
                    emptyText: "Semua server terpantau aktif.",
                  },
                ].map((col) => {
                  const ColIcon = col.icon;
                  return (
                    <div key={col.key} className="space-y-3">
                      <div className="flex items-center justify-between border-b border-np-line pb-2.5">
                        <h3 className="flex items-center gap-2 text-sm font-bold text-np-ink">
                          <ColIcon className="h-4 w-4 text-np-muted" aria-hidden="true" />
                          {col.title}
                        </h3>
                        <span className="rounded-lg border border-np-line bg-np-surface px-2 py-0.5 font-mono text-xs font-semibold text-np-ink">
                          {col.items.length}
                        </span>
                      </div>

                      {col.items.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-np-line bg-np-surface/60 p-6 text-center text-xs text-np-muted">
                          {col.emptyText}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {col.items.map((srv) => {
                            const metric = latestMap[srv.id];
                            const cpu = srv.status === "OFFLINE" ? 0 : metric?.cpu_percent ?? 0;
                            const ram = srv.status === "OFFLINE" ? 0 : metric?.ram_percent ?? 0;
                            const darkCard = srv.status === "WARNING";

                            return (
                              <Link
                                key={srv.id}
                                href={`/servers/${srv.id}`}
                                className={`block rounded-2xl border p-4 transition ${
                                  darkCard
                                    ? "border-np-ink bg-np-ink text-np-cream shadow-md hover:bg-neutral-800"
                                    : "border-np-line bg-np-surface hover:border-np-ink hover:bg-np-cream/50"
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className={`truncate text-sm font-bold ${darkCard ? "text-white" : "text-np-ink"}`}>
                                      {srv.name}
                                    </p>
                                    <p className={`mt-0.5 font-mono text-[11px] ${darkCard ? "text-neutral-300" : "text-np-muted"}`}>
                                      {srv.ip_address || "IP tidak tercatat"}
                                    </p>
                                  </div>
                                  {renderStatusPill(srv.status, darkCard)}
                                </div>

                                <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
                                  <div
                                    className={`rounded-xl px-3 py-2 ${
                                      darkCard ? "bg-white/10" : "bg-np-paper border border-np-line"
                                    }`}
                                  >
                                    <span className={`block text-[10px] ${darkCard ? "text-neutral-300" : "text-np-muted"}`}>
                                      CPU
                                    </span>
                                    <span className={`font-mono text-sm font-bold ${darkCard ? "text-white" : "text-np-ink"}`}>
                                      {cpu.toFixed(1)}%
                                    </span>
                                  </div>
                                  <div
                                    className={`rounded-xl px-3 py-2 ${
                                      darkCard ? "bg-white/10" : "bg-np-paper border border-np-line"
                                    }`}
                                  >
                                    <span className={`block text-[10px] ${darkCard ? "text-neutral-300" : "text-np-muted"}`}>
                                      RAM
                                    </span>
                                    <span className={`font-mono text-sm font-bold ${darkCard ? "text-white" : "text-np-ink"}`}>
                                      {ram.toFixed(1)}%
                                    </span>
                                  </div>
                                </div>

                                <div
                                  className={`mt-3 flex items-center justify-between pt-2.5 text-[11px] border-t ${
                                    darkCard ? "border-white/15 text-neutral-300" : "border-np-line text-np-muted"
                                  }`}
                                >
                                  <span>
                                    {srv.last_seen_at
                                      ? new Date(srv.last_seen_at).toLocaleTimeString("id-ID")
                                      : "Belum ada heartbeat"}
                                  </span>
                                  <span className="inline-flex items-center gap-1 font-medium">
                                    {srv.ssh_host_pinned ? "SSH Siap" : "Detail"}
                                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                  </span>
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: SERVER & VM FLEET */}
      {activeTab === "servers" && (
        <div className="px-5 py-6 sm:px-8 space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-np-line bg-np-cream p-5 sm:flex-row sm:items-center">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-np-ink">
                Manajemen Server &amp; VM
              </h1>
              <p className="mt-1 text-xs text-np-muted">
                Filter, urutkan, dan pantau pemakaian CPU, RAM, serta Root Disk tiap node.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={loadDashboardData}
                className="inline-flex items-center gap-1.5 rounded-xl border border-np-line bg-np-paper px-3.5 py-2 text-xs font-medium text-np-ink hover:bg-np-surface transition"
              >
                <RefreshCw className="h-3.5 w-3.5 text-np-muted" aria-hidden="true" />
                Refresh
              </button>
              <button
                type="button"
                disabled={!isAdmin}
                onClick={() => setIsAddOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-np-ink px-4 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800 disabled:opacity-45 transition"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tambah Server
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(["ALL", "ONLINE", "WARNING", "OFFLINE"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    statusFilter === st
                      ? "bg-np-ink text-np-paper"
                      : "border border-np-line bg-np-surface text-np-muted hover:text-np-ink"
                  }`}
                >
                  {st === "ALL" ? `Semua (${servers.length})` : st}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-np-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama atau IP..."
                  aria-label="Cari server"
                  className="rounded-xl border border-np-line bg-np-surface py-1.5 pl-9 pr-3 text-xs text-np-ink placeholder:text-np-muted focus:border-np-ink focus:bg-np-paper focus:outline-none"
                />
              </div>

              <select
                aria-label="Urutkan server"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="rounded-xl border border-np-line bg-np-surface px-3 py-1.5 text-xs font-medium text-np-ink focus:border-np-ink focus:outline-none"
              >
                <option value="recent">Terbaru</option>
                <option value="name">Nama A–Z</option>
                <option value="cpu">CPU Tertinggi</option>
                <option value="ram">RAM Tertinggi</option>
              </select>
            </div>
          </div>

          {filteredServers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-np-line bg-np-surface p-12 text-center text-sm text-np-muted">
              Tidak ada server yang cocok dengan filter saat ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredServers.map((srv) => {
                const metric = latestMap[srv.id];
                const cpu = srv.status === "OFFLINE" ? 0 : metric?.cpu_percent ?? 0;
                const ram = srv.status === "OFFLINE" ? 0 : metric?.ram_percent ?? 0;
                const disk = srv.status === "OFFLINE" ? 0 : metric?.disk_percent ?? 0;

                return (
                  <div
                    key={srv.id}
                    className="flex flex-col justify-between rounded-2xl border border-np-line bg-np-surface p-5 hover:border-np-ink transition"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={`/servers/${srv.id}`}
                            className="inline-flex items-center gap-1 text-base font-bold text-np-ink hover:underline underline-offset-4"
                          >
                            <span className="truncate">{srv.name}</span>
                            <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                          </Link>
                          <p className="mt-0.5 font-mono text-xs text-np-muted">
                            IP: {srv.ip_address || "N/A"}
                          </p>
                        </div>
                        {renderStatusPill(srv.status)}
                      </div>

                      <div className="mt-5 space-y-3">
                        <div>
                          <div className="flex justify-between text-xs">
                            <span className="flex items-center gap-1.5 text-np-muted">
                              <Cpu className="h-3.5 w-3.5 text-np-ink" aria-hidden="true" />
                              CPU ({metric?.cpu_cores || 1} vCPU)
                            </span>
                            <span className="font-mono font-semibold text-np-ink">
                              {cpu.toFixed(1)}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-np-paper border border-np-line">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                cpu >= srv.cpu_threshold ? "bg-rose-600" : "bg-np-ink"
                              }`}
                              style={{ width: `${Math.min(100, cpu)}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between text-xs">
                            <span className="flex items-center gap-1.5 text-np-muted">
                              <HardDrive className="h-3.5 w-3.5 text-np-ink" aria-hidden="true" />
                              RAM Usage
                            </span>
                            <span className="font-mono font-semibold text-np-ink">
                              {ram.toFixed(1)}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-np-paper border border-np-line">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                ram >= srv.ram_threshold ? "bg-rose-600" : "bg-[#63635e]"
                              }`}
                              style={{ width: `${Math.min(100, ram)}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-1 text-[11px] text-np-muted">
                          <span>Root Disk: {metric?.disk_percent != null ? `${disk.toFixed(1)}%` : "—"}</span>
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            {srv.ssh_host_pinned ? "SSH Dipin" : "SSH Belum Dipin"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-np-line pt-3.5 text-[11px] text-np-muted">
                      <span>
                        Last seen:{" "}
                        <span className="font-medium text-np-ink">
                          {srv.last_seen_at
                            ? new Date(srv.last_seen_at).toLocaleTimeString("id-ID")
                            : "Belum ada heartbeat"}
                        </span>
                      </span>

                      <div className="flex items-center gap-2">
                        <Link
                          href={`/servers/${srv.id}`}
                          className="rounded-lg bg-np-ink px-2.5 py-1 font-semibold text-np-paper hover:bg-neutral-800 transition"
                        >
                          Lihat Grafik
                        </Link>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteServer(srv.id, srv.name)}
                            className="rounded-lg p-1.5 text-np-muted hover:bg-rose-100 hover:text-rose-700 transition"
                            title="Hapus Server"
                            aria-label={`Hapus ${srv.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ONBOARDING VM */}
      {activeTab === "onboarding" && (
        <div className="px-5 py-6 sm:px-8 space-y-6">
          <div className="rounded-2xl border border-np-line bg-np-cream p-5">
            <h1 className="text-xl font-bold tracking-tight text-np-ink">
              Onboarding &amp; Pemasangan Agent VM
            </h1>
            <p className="mt-1 text-xs text-np-muted">
              Daftarkan node baru secara otomatis melalui SSH atau perintah 1 baris untuk Linux dan Windows.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-np-line bg-np-paper p-6 lg:col-span-8">
              {isAdmin ? (
                <ServerOnboardingPanel onCompleted={loadDashboardData} />
              ) : (
                <div className="rounded-xl border border-np-line bg-np-surface p-6 text-center text-xs text-np-muted">
                  Akun dengan role <strong className="text-np-ink">viewer</strong> hanya dapat melihat dashboard. Login sebagai <strong className="text-np-ink">admin</strong> untuk menambah atau memasang VM baru.
                </div>
              )}
            </div>

            <aside className="space-y-4 rounded-2xl border border-np-line bg-np-cream p-5 lg:col-span-4 h-fit">
              <h2 className="text-sm font-bold text-np-ink">Panduan Pemilihan Metode</h2>
              <div className="space-y-3 text-xs text-np-muted leading-relaxed">
                <div className="rounded-xl border border-np-line bg-np-paper p-3.5">
                  <p className="font-semibold text-np-ink">1. Pasang Otomatis via SSH</p>
                  <p className="mt-1">
                    Paling praktis bila backend bisa menjangkau port 22 VM target (LAN, Tailscale, atau IP publik). Sekaligus mem-pin host key untuk Terminal SSH.
                  </p>
                </div>
                <div className="rounded-xl border border-np-line bg-np-paper p-3.5">
                  <p className="font-semibold text-np-ink">2. Install Cepat 1 Baris</p>
                  <p className="mt-1">
                    Ideal untuk VM di balik NAT/firewall rumah atau Windows Server. Cukup jalankan 1 baris perintah bertoken 15 menit pada terminal VM target.
                  </p>
                </div>
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* TAB 4: LOG PERINGATAN */}
      {activeTab === "alerts" && (
        <div className="px-5 py-6 sm:px-8 space-y-6">
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-np-line bg-np-cream p-5 sm:flex-row sm:items-center">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-np-ink flex items-center gap-2">
                <Bell className="h-5 w-5" aria-hidden="true" />
                Pusat Log Peringatan
              </h1>
              <p className="mt-1 text-xs text-np-muted">
                Riwayat alert otomatis Telegram &amp; Discord ketika CPU, RAM, Disk, atau Deadman&apos;s Switch terpicu.
              </p>
            </div>
            <button
              type="button"
              onClick={loadDashboardData}
              className="inline-flex items-center gap-1.5 self-start rounded-xl border border-np-line bg-np-paper px-3.5 py-2 text-xs font-medium text-np-ink hover:bg-np-surface transition"
            >
              <RefreshCw className="h-3.5 w-3.5 text-np-muted" aria-hidden="true" />
              Refresh Log
            </button>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(["ALL", "CRITICAL", "WARNING", "RESOLVED"] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setAlertSeverityFilter(sev)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    alertSeverityFilter === sev
                      ? "bg-np-ink text-np-paper"
                      : "border border-np-line bg-np-surface text-np-muted hover:text-np-ink"
                  }`}
                >
                  {sev === "ALL" ? `Semua (${alerts.length})` : sev}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter alert berdasarkan server"
              value={alertServerFilter}
              onChange={(e) => setAlertServerFilter(e.target.value)}
              className="rounded-xl border border-np-line bg-np-surface px-3 py-1.5 text-xs font-medium text-np-ink focus:border-np-ink focus:outline-none"
            >
              <option value="ALL">Semua Server</option>
              {servers.map((srv) => (
                <option key={srv.id} value={srv.id}>
                  {srv.name}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-hidden rounded-2xl border border-np-line bg-np-paper">
            {filteredAlerts.length === 0 ? (
              <div className="p-10 text-center text-sm text-np-muted">
                Belum ada log peringatan sesuai filter ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-np-line bg-np-surface uppercase text-np-muted">
                    <tr>
                      <th className="px-4 py-3.5">Waktu</th>
                      <th className="px-4 py-3.5">Server</th>
                      <th className="px-4 py-3.5">Tipe Alert</th>
                      <th className="px-4 py-3.5">Severity</th>
                      <th className="px-4 py-3.5">Pesan Notifikasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-np-line">
                    {filteredAlerts.map((item) => (
                      <tr key={item.id} className="hover:bg-np-cream/40">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-np-muted">
                          {new Date(item.triggered_at).toLocaleString("id-ID")}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-np-ink">
                          <Link href={`/servers/${item.server_id}`} className="hover:underline">
                            {serverNameMap[item.server_id] || item.server_id.slice(0, 8)}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-np-ink">
                          {item.alert_type}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                              item.severity === "CRITICAL"
                                ? "border-rose-200 bg-rose-50 text-rose-800"
                                : item.severity === "RESOLVED"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : "border-amber-200 bg-amber-50 text-amber-900"
                            }`}
                          >
                            {item.severity}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-np-muted">{item.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: TERMINAL SSH DIRECTORY */}
      {activeTab === "terminals" && (
        <div className="px-5 py-6 sm:px-8 space-y-6">
          <div className="rounded-2xl border border-np-line bg-np-cream p-5">
            <h1 className="text-xl font-bold tracking-tight text-np-ink flex items-center gap-2">
              <Terminal className="h-5 w-5" aria-hidden="true" />
              Direktori Terminal SSH
            </h1>
            <p className="mt-1 text-xs text-np-muted">
              Akses cepat sesi SSH berbasis browser untuk VM yang sudah dipin host key-nya (khusus Admin melalui HTTPS).
            </p>
          </div>

          {servers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-np-line bg-np-surface p-12 text-center text-sm text-np-muted">
              Belum ada VM terdaftar. Tambahkan VM melalui menu{" "}
              <button
                type="button"
                onClick={() => selectTab("onboarding")}
                className="font-semibold text-np-ink underline"
              >
                Onboarding VM
              </button>
              .
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {servers.map((srv) => (
                <div
                  key={srv.id}
                  className="flex flex-col justify-between rounded-2xl border border-np-line bg-np-surface p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-base font-bold text-np-ink">{srv.name}</p>
                        <p className="mt-0.5 font-mono text-xs text-np-muted">
                          {srv.ip_address || "IP belum terdaftar"}
                        </p>
                      </div>
                      {renderStatusPill(srv.status)}
                    </div>

                    <div className="mt-4 flex items-center gap-2 rounded-xl border border-np-line bg-np-paper px-3 py-2 text-xs">
                      <ShieldCheck
                        className={`h-4 w-4 ${srv.ssh_host_pinned ? "text-emerald-700" : "text-np-muted"}`}
                        aria-hidden="true"
                      />
                      <span className={srv.ssh_host_pinned ? "font-semibold text-np-ink" : "text-np-muted"}>
                        {srv.ssh_host_pinned ? "Host Key SSH Terdaftar" : "Host Key Belum Dipin"}
                      </span>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-np-line pt-3.5">
                    <Link
                      href={`/servers/${srv.id}?action=terminal`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-np-ink px-3 py-2 text-xs font-semibold text-np-paper hover:bg-neutral-800 transition"
                    >
                      <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                      Buka Terminal SSH
                    </Link>
                    {isAdmin && (
                      <Link
                        href={`/servers/${srv.id}?action=onboard`}
                        className="rounded-xl border border-np-line bg-np-paper px-3 py-2 text-xs font-medium text-np-ink hover:bg-np-cream transition"
                      >
                        {srv.ssh_host_pinned ? "Hubungkan Ulang" : "Pin SSH"}
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Tambah Server Baru */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-3xl border border-np-line bg-np-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-np-line pb-3">
              <h3 className="text-base font-bold text-np-ink">
                Daftarkan Server / VM Baru
              </h3>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                aria-label="Tutup modal"
                className="rounded-lg p-1.5 text-np-muted hover:bg-np-surface hover:text-np-ink transition"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <ServerOnboardingPanel
              onCompleted={loadDashboardData}
              onClose={() => setIsAddOpen(false)}
            />
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-np-cream text-np-ink">
          <div className="flex items-center gap-2.5 text-sm text-np-muted">
            <Activity className="h-4 w-4 animate-pulse text-np-ink" aria-hidden="true" />
            <span>Memuat Dashboard NetPulse...</span>
          </div>
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
