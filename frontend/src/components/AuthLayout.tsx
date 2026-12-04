"use client";

import React from "react";
import { Activity, Cpu, Server, ShieldCheck, Terminal } from "lucide-react";

interface AuthLayoutProps {
  badgeText: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export default function AuthLayout({
  badgeText,
  title,
  subtitle,
  children,
}: AuthLayoutProps) {
  const miniBars = [
    { label: "Node-01", cpu: 46, ram: 68 },
    { label: "Node-02", cpu: 64, ram: 82 },
    { label: "Node-03", cpu: 38, ram: 55 },
    { label: "Node-04", cpu: 72, ram: 88 },
    { label: "Node-05", cpu: 29, ram: 49 },
  ];

  const capabilities = [
    { icon: Server, label: "TimescaleDB Telemetry" },
    { icon: Cpu, label: "Auto-Install via SSH" },
    { icon: Terminal, label: "Web SSH Terminal" },
    { icon: ShieldCheck, label: "Telegram & Discord Alerts" },
  ];

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-x-clip bg-np-cream px-4 py-10 text-np-ink sm:px-6 lg:px-8">
      {/* Custom Cloud Server & Telemetry Network Background */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <pattern id="np-auth-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path
              d="M 48 0 L 0 0 0 48"
              fill="none"
              stroke="#1f1f1f"
              strokeOpacity="0.055"
              strokeWidth="1"
            />
          </pattern>
          <radialGradient id="np-auth-glow" cx="50%" cy="45%" r="60%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#e8eadc" stopOpacity="0.35" />
          </radialGradient>
        </defs>

        <rect width="1440" height="900" fill="url(#np-auth-grid)" />
        <rect width="1440" height="900" fill="url(#np-auth-glow)" />

        {/* Telemetry Radar Rings */}
        <circle cx="180" cy="180" r="240" fill="none" stroke="#1f1f1f" strokeOpacity="0.06" strokeWidth="1" />
        <circle cx="180" cy="180" r="145" fill="none" stroke="#1f1f1f" strokeOpacity="0.08" strokeDasharray="4 6" strokeWidth="1" />
        <circle cx="1280" cy="720" r="290" fill="none" stroke="#1f1f1f" strokeOpacity="0.06" strokeWidth="1" />
        <circle cx="1280" cy="720" r="185" fill="none" stroke="#1f1f1f" strokeOpacity="0.08" strokeDasharray="3 6" strokeWidth="1" />

        {/* Server Node Mesh Links */}
        <path
          d="M 90 210 C 260 150, 340 270, 520 220 S 880 90, 1120 190 S 1320 340, 1400 280"
          fill="none"
          stroke="#1f1f1f"
          strokeOpacity="0.09"
          strokeWidth="1.5"
        />
        <path
          d="M 40 730 L 210 690 L 310 735 L 365 620 L 420 790 L 485 705 L 650 705 C 860 705, 960 780, 1180 730 L 1400 680"
          fill="none"
          stroke="#1f1f1f"
          strokeOpacity="0.12"
          strokeWidth="1.75"
        />

        {/* Connected Server Nodes */}
        {[
          [90, 210],
          [520, 220],
          [1120, 190],
          [210, 690],
          [650, 705],
          [1180, 730],
        ].map(([cx, cy], idx) => (
          <g key={idx}>
            <circle cx={cx} cy={cy} r="10" fill="#f6f7ed" stroke="#1f1f1f" strokeOpacity="0.18" strokeWidth="1.5" />
            <circle cx={cx} cy={cy} r="3.5" fill="#1f1f1f" fillOpacity="0.35" />
          </g>
        ))}
      </svg>

      {/* Main Split Editorial Card */}
      <div className="relative z-10 grid w-full max-w-5xl grid-cols-1 overflow-clip rounded-3xl border border-np-line bg-np-paper shadow-[0_24px_64px_-24px_rgba(31,31,31,0.18)] lg:grid-cols-12">
        {/* Left Charcoal Showcase Panel */}
        <div className="relative flex flex-col justify-between overflow-clip bg-np-ink p-8 text-np-cream sm:p-10 lg:col-span-5">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-np-cream text-np-ink">
                <Activity className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-lg font-bold tracking-tight text-np-cream">NetPulse</p>
                <p className="text-[11px] text-neutral-400">Cloud Infrastructure Monitor</p>
              </div>
            </div>

            <div className="space-y-2.5">
              <span className="inline-block rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-medium text-np-cream">
                {badgeText}
              </span>
              <h1 className="text-2xl font-bold leading-snug tracking-tight text-white">
                {title}
              </h1>
              <p className="text-xs leading-relaxed text-neutral-300">
                {subtitle}
              </p>
            </div>
          </div>

          {/* Decorative Live Telemetry Snapshot */}
          <div className="my-7 rounded-2xl border border-white/10 bg-white/[0.06] p-4">
            <div className="flex items-center justify-between text-[11px] text-neutral-300">
              <span className="font-medium text-np-cream">Fleet Telemetry Snapshot</span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                Heartbeat Aktif
              </span>
            </div>

            <div className="mt-4 flex h-20 items-end justify-between gap-2.5">
              {miniBars.map((bar) => (
                <div key={bar.label} className="flex flex-1 flex-col items-center gap-1.5">
                  <div className="flex h-14 w-full items-end justify-center gap-1">
                    <span
                      className="w-2 rounded-t bg-np-cream"
                      style={{ height: `${bar.cpu}%` }}
                    />
                    <span
                      className="w-2 rounded-t border border-white/25 bg-white/20"
                      style={{ height: `${bar.ram}%` }}
                    />
                  </div>
                  <span className="font-mono text-[9px] text-neutral-400">{bar.label}</span>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 font-mono text-[11px] text-neutral-300">
              <span>CPU Avg: 24.8%</span>
              <span>RAM Avg: 51.2%</span>
            </div>
          </div>

          {/* Capability Chips */}
          <div className="grid grid-cols-2 gap-2">
            {capabilities.map((cap) => {
              const Icon = cap.icon;
              return (
                <div
                  key={cap.label}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 text-[11px] text-neutral-200"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-np-cream" aria-hidden="true" />
                  <span className="truncate">{cap.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="flex flex-col justify-center bg-np-paper p-8 text-np-ink sm:p-10 lg:col-span-7 lg:p-12">
          {children}
        </div>
      </div>
    </div>
  );
}
