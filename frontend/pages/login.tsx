"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/router";
import { Store, ShieldCheck, BarChart3, ReceiptText, Lock, User as UserIcon, ArrowRight, Loader2 } from "lucide-react";
import { api, getToken, setToken } from "../lib/api";
import type { AuthUser } from "../lib/types";
import { ApiError } from "../lib/api";

type LoginResponse = AuthUser & { access_token: string };

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (!getToken()) { setChecking(false); return; }
    api<AuthUser>("/api/v1/auth/me")
      .then(() => router.replace("/"))
      .catch(() => setChecking(false));
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api<LoginResponse>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), password }),
      });
      setToken(res.access_token);
      router.replace("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in. Check the API connection.");
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return <main className="grid min-h-screen place-items-center bg-slate-50 text-sm text-slate-500"><Loader2 size={20} className="animate-spin text-emerald-600" /></main>;
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[#e8f5ef] p-12 text-slate-900 lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-emerald-300/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-teal-200/40 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#0f7a55] text-white"><Store size={22} /></span>
          <div>
            <p className="text-base font-bold tracking-tight">PSA Market</p>
            <p className="text-xs text-emerald-800/70">Stall Rental Management System</p>
          </div>
        </div>
        <div className="relative max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">
            <ShieldCheck size={14} /> Secure market operations
          </span>
          <h1 className="mt-6 text-4xl font-bold leading-tight tracking-tight">Run every stall, rental, and rent collection from one workspace.</h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Manage 200 stalls across four entrances, track vendor leases, bill monthly rent at a daily rate, and collect USD/KHR payments with printable receipts.
          </p>
          <div className="mt-10 grid grid-cols-3 gap-3">
            {[
              { icon: <Store size={18} />, title: "Stall map", text: "Live availability" },
              { icon: <ReceiptText size={18} />, title: "Rent collection", text: "Charges & payments" },
              { icon: <BarChart3 size={18} />, title: "Reports", text: "Rent & occupancy" },
            ].map((f) => (
              <div key={f.title} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-emerald-100">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#e8f5ef] text-emerald-700">{f.icon}</span>
                <p className="mt-3 text-sm font-semibold">{f.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-emerald-800/60">© {new Date().getFullYear()} PSA Market · Internal operations platform</p>
      </section>

      <section className="flex items-center justify-center bg-[#f7faf8] p-5 md:p-10">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#0f7a55] text-white"><Store size={20} /></span>
            <div><p className="font-bold">PSA Market</p><p className="text-xs text-slate-500">Management System</p></div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-7 shadow-[0_8px_30px_rgba(15,23,42,0.05)] md:p-9">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Welcome back</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Sign in to your workspace</h2>
            <p className="mt-1.5 text-sm text-slate-500">Enter your credentials to continue.</p>

            <form onSubmit={submit} className="mt-7 space-y-4">
              <label className="block">
                <span className="input-label">Username</span>
                <div className="relative">
                  <UserIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15" />
                </div>
              </label>
              <label className="block">
                <span className="input-label">Password</span>
                <div className="relative">
                  <Lock size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15" />
                </div>
              </label>

              {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">{error}</p>}

              <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f7a55] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0c6646] disabled:opacity-60">
                {busy ? <Loader2 size={16} className="animate-spin" /> : <>{/* icon */}Sign in<ArrowRight size={16} /></>}
              </button>
            </form>
          </div>
          <p className="mt-5 text-center text-xs text-slate-400">Local development defaults: <span className="font-semibold text-slate-600">admin</span> / <span className="font-semibold text-slate-600">12341234</span></p>
        </div>
      </section>
    </main>
  );
}
