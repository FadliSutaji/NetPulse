"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  Bell,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Server,
  Terminal,
  X,
} from "lucide-react";
import { getAuthSession, logoutUser, ServerItem, User } from "@/lib/api";

export type DashboardTab = "overview" | "servers" | "onboarding" | "alerts" | "terminals";

interface AppShellProps {
  activeTab?: DashboardTab;
  onSelectTab?: (tab: DashboardTab) => void;
  activeServerId?: string;
  servers?: ServerItem[];
  alertsCount?: number;
  children: React.ReactNode;
}

export default function AppShell({
  activeTab,
  onSelectTab,
  activeServerId,
  servers = [],
  alertsCount = 0,
  children,
}: AppShellProps) {
  const router = useRouter();
  const drawerId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    setUser(getAuthSession().user);
  }, []);

  const openDrawer = () => {
    const dlg = dialogRef.current;
    if (dlg && !dlg.open) {
      dlg.showModal();
      setDrawerOpen(true);
    }
  };

  const closeDrawer = () => {
    const dlg = dialogRef.current;
    if (dlg && dlg.open) {
      dlg.close();
    }
    setDrawerOpen(false);
  };

  const handleNavClick = (tab: DashboardTab) => {
    closeDrawer();
    if (onSelectTab) {
      onSelectTab(tab);
      return;
    }
    router.push(tab === "overview" ? "/dashboard" : `/dashboard?tab=${tab}`);
  };

  const handleLogout = () => {
    closeDrawer();
    logoutUser();
    router.push("/login");
  };

  const navItems: Array<{
    id: DashboardTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "overview", label: "Ringkasan", icon: LayoutDashboard },
    { id: "servers", label: "Server & VM", icon: Server, badge: servers.length },
    { id: "onboarding", label: "Onboarding VM", icon: PlusCircle },
    { id: "alerts", label: "Log Peringatan", icon: Bell, badge: alertsCount },
    { id: "terminals", label: "Terminal SSH", icon: Terminal },
  ];

  const userInitial = (user?.username || "NP").slice(0, 2).toUpperCase();

  const renderSidebarBody = (mobile: boolean) => (
    <div className="flex h-full flex-col justify-between bg-np-paper px-4 py-5 text-np-ink">
      <div className="space-y-6">
        {/* Brand Header */}
        <div className="flex items-center justify-between px-2">
          <Link
            href="/dashboard"
            onClick={() => closeDrawer()}
            className="flex items-center gap-2.5 group"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-np-ink text-np-cream transition group-hover:bg-neutral-800">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <span className="block text-base font-bold tracking-tight text-np-ink">
                NetPulse
              </span>
              <span className="block text-[11px] font-medium text-np-muted">
                Cloud Monitor
              </span>
            </div>
          </Link>

          {mobile && (
            <button
              type="button"
              autoFocus
              onClick={closeDrawer}
              aria-label="Tutup menu navigasi"
              className="rounded-xl p-2 text-np-muted hover:bg-np-surface hover:text-np-ink transition"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Main Navigation */}
        <nav aria-label="Menu utama" className="space-y-1">
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-np-muted">
            Menu Utama
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = !activeServerId && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition ${
                  isActive
                    ? "bg-np-surface font-semibold text-np-ink shadow-[inset_3px_0_0_0_#1f1f1f]"
                    : "font-medium text-np-muted hover:bg-np-surface/70 hover:text-np-ink"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${isActive ? "text-np-ink" : "text-np-muted"}`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === "number" && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                      isActive
                        ? "bg-np-ink text-np-paper"
                        : "bg-np-surface text-np-muted border border-np-line"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quick Jump Nodes */}
        <div className="space-y-1.5 border-t border-np-line pt-5">
          <div className="flex items-center justify-between px-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-np-muted">
              Node Terdaftar
            </p>
            <span className="font-mono text-[11px] text-np-muted">{servers.length}</span>
          </div>
          {servers.length === 0 ? (
            <p className="px-3 py-2 text-xs text-np-muted">
              Belum ada server terdaftar.
            </p>
          ) : (
            <ul className="space-y-1">
              {servers.slice(0, 6).map((srv) => {
                const isNodeActive = activeServerId === srv.id;
                const dotColor =
                  srv.status === "ONLINE"
                    ? "bg-emerald-600"
                    : srv.status === "WARNING"
                    ? "bg-amber-600"
                    : "bg-rose-600";
                return (
                  <li key={srv.id}>
                    <Link
                      href={`/servers/${srv.id}`}
                      onClick={() => closeDrawer()}
                      aria-current={isNodeActive ? "page" : undefined}
                      className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs transition ${
                        isNodeActive
                          ? "bg-np-surface font-semibold text-np-ink shadow-[inset_3px_0_0_0_#1f1f1f]"
                          : "font-medium text-np-muted hover:bg-np-surface/70 hover:text-np-ink"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{srv.name}</span>
                      </span>
                      <span className="ml-2 shrink-0 font-mono text-[10px] text-np-muted">
                        {srv.status === "ONLINE"
                          ? "ON"
                          : srv.status === "WARNING"
                          ? "WARN"
                          : "OFF"}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Bottom Profile & Logout */}
      <div className="mt-6 border-t border-np-line pt-4">
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-np-surface px-3 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-np-line bg-np-cream text-xs font-bold text-np-ink">
              {userInitial}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-np-ink">
                {user?.username || "Operator"}
              </p>
              <p className="flex items-center gap-1.5 text-[11px] text-np-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
                <span>{user?.role === "admin" ? "Admin · Live API" : "Viewer · Live API"}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            title="Keluar dari sesi"
            aria-label="Keluar dari sesi"
            className="rounded-xl p-2 text-np-muted hover:bg-np-paper hover:text-rose-700 transition"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-np-paper text-np-ink lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto overscroll-contain border-r border-np-line bg-np-paper">
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Drawer Dialog */}
      <dialog
        ref={dialogRef}
        id={drawerId}
        aria-label="Menu navigasi"
        onClose={() => setDrawerOpen(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) {
            closeDrawer();
          }
        }}
        className="m-0 h-dvh max-h-none w-[280px] max-w-[82dvw] border-r border-np-line bg-np-paper p-0 text-np-ink shadow-2xl backdrop:bg-black/40"
      >
        {renderSidebarBody(true)}
      </dialog>

      {/* Main Content Column */}
      <div className="min-w-0 flex flex-col">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-np-line bg-np-paper/95 px-4 py-3 backdrop-blur-sm lg:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={openDrawer}
              aria-label="Buka menu navigasi"
              aria-controls={drawerId}
              aria-expanded={drawerOpen}
              className="rounded-xl border border-np-line bg-np-surface p-2 text-np-ink hover:bg-np-cream transition"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <Link href="/dashboard" className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-np-ink text-np-cream">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="text-sm font-bold tracking-tight text-np-ink">NetPulse</span>
            </Link>
          </div>
          <span className="rounded-full border border-np-line bg-np-cream px-2.5 py-1 text-[11px] font-medium text-np-ink">
            {user?.username || "Operator"}
          </span>
        </header>

        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}
