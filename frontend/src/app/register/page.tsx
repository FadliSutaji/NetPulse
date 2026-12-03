"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User as UserIcon,
  UserPlus,
} from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import { registerApi } from "@/lib/api";

export default function RegisterPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await registerApi(username.trim(), email.trim(), password);
      router.push("/login");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Gagal mendaftarkan akun");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      badgeText="Operator Onboarding"
      title="Registrasi Akun Operator Monitoring"
      subtitle="Buat akun viewer untuk memantau metrik server, grafik historis, serta log peringatan insiden secara langsung."
    >
      <div className="mx-auto w-full max-w-md">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-np-ink">
            Buat Akun Baru
          </h2>
          <p className="mt-1.5 text-sm text-np-muted">
            Akun publik otomatis mendapatkan peran viewer.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="register-username"
              className="block text-xs font-semibold uppercase tracking-wider text-np-ink"
            >
              Username
            </label>
            <div className="relative mt-1.5">
              <UserIcon
                className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-np-muted"
                aria-hidden="true"
              />
              <input
                id="register-username"
                name="username"
                type="text"
                required
                autoComplete="username"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="next"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="operator_tim"
                className="block w-full rounded-xl border border-np-line bg-np-surface py-2.5 pl-10 pr-3.5 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-email"
              className="block text-xs font-semibold uppercase tracking-wider text-np-ink"
            >
              Email
            </label>
            <div className="relative mt-1.5">
              <Mail
                className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-np-muted"
                aria-hidden="true"
              />
              <input
                id="register-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                spellCheck={false}
                enterKeyHint="next"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@netpulse.id"
                className="block w-full rounded-xl border border-np-line bg-np-surface py-2.5 pl-10 pr-3.5 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="register-password"
              className="block text-xs font-semibold uppercase tracking-wider text-np-ink"
            >
              Password
            </label>
            <div className="relative mt-1.5">
              <Lock
                className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-np-muted"
                aria-hidden="true"
              />
              <input
                id="register-password"
                name="new-password"
                type={showPassword ? "text" : "password"}
                required
                minLength={12}
                autoComplete="new-password"
                enterKeyHint="done"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 12 karakter"
                className="block w-full rounded-xl border border-np-line bg-np-surface py-2.5 pl-10 pr-11 text-sm text-np-ink placeholder:text-neutral-400 focus:border-np-ink focus:bg-np-paper focus:outline-none transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                aria-pressed={showPassword}
                className="absolute right-2.5 top-2 rounded-lg p-1.5 text-np-muted hover:bg-np-cream hover:text-np-ink transition"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-np-ink px-4 py-2.5 text-sm font-semibold text-np-paper shadow-sm hover:bg-neutral-800 disabled:opacity-50 transition"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {loading ? "Mendaftarkan..." : "Daftar Sekarang"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-np-muted">
          Sudah punya akun?{" "}
          <Link
            href="/login"
            className="font-semibold text-np-ink underline underline-offset-4 hover:text-neutral-600"
          >
            Kembali ke Login
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
