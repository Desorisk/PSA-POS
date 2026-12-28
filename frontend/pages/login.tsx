"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/router";
import { Store, ShieldCheck, BarChart3, ReceiptText, Lock, User as UserIcon, ArrowRight, Loader2, Eye, EyeOff } from "lucide-react";
import { api, getToken, setToken } from "../lib/api";
import type { AuthUser } from "../lib/types";
import { ApiError } from "../lib/api";

type LoginResponse = AuthUser & { access_token: string };

const animationStyles = `
  @keyframes login-card-enter {
    from { opacity: 0; transform: translateY(16px) scale(.985); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes login-float-a {
    0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
    50% { transform: translate3d(18px, -14px, 0) scale(1.06); }
  }
  @keyframes login-float-b {
    0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
    50% { transform: translate3d(-16px, 12px, 0) scale(.96); }
  }
  @keyframes login-shimmer {
    from { transform: translateX(-140%); }
    to { transform: translateX(220%); }
  }
  .login-card-enter { animation: login-card-enter .65s cubic-bezier(.2,.75,.25,1) both; }
  .login-float-a { animation: login-float-a 12s ease-in-out infinite; }
  .login-float-b { animation: login-float-b 15s ease-in-out infinite; }
  .login-shimmer { transform: translateX(-140%); }
  .login-submit:hover .login-shimmer { animation: login-shimmer .9s ease-out; }
  .login-password-input::-ms-reveal,
  .login-password-input::-ms-clear { display: none; }
  html.dark .login-page { background: #0b1412 !important; color: #e6efe9 !important; }
  html.dark .login-brand-panel { background: linear-gradient(145deg, #101d18, #14261f) !important; }
  html.dark .login-form-panel { background: #0b1412 !important; }
  html.dark .login-form-panel .login-orb-a { background: #214033 !important; opacity: .34; }
  html.dark .login-form-panel .login-orb-b { background: #1c382d !important; opacity: .3; }
  html.dark .login-form-card {
    border-color: #293b33 !important;
    background: #111c19 !important;
    box-shadow: 0 18px 54px rgba(0, 0, 0, .32) !important;
  }
  html.dark .login-feature-card { border-color: #2b3d34 !important; background: #17241f !important; }
  html.dark .login-form-card [class*="text-[#1b2923]"] { color: #e6efe9 !important; }
  html.dark .login-form-card [class*="text-[#426f5d]"] { color: #6ee0b2 !important; }
  html.dark .login-brand-panel [class*="text-[#426354]"] { color: #9ab9aa !important; }
  @media (prefers-reduced-motion: reduce) {
    .login-card-enter, .login-float-a, .login-float-b, .login-submit:hover .login-shimmer { animation: none !important; }
  }
`;

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
    return (
      <main className="grid min-h-screen place-items-center overflow-hidden bg-[#dfe7e3] text-sm text-slate-500">
        <style>{animationStyles}</style>
        <div className="login-card-enter grid h-12 w-12 place-items-center rounded-full border border-white/70 bg-white/65 text-[#315f50] shadow-lg backdrop-blur-xl">
          <Loader2 size={20} className="animate-spin" />
        </div>
      </main>
    );
  }

  return (
    <main className="login-page grid min-h-screen bg-[#e2eae6] lg:grid-cols-[1.05fr_1fr]">
      <style>{animationStyles}</style>
      <section className="login-brand-panel relative hidden flex-col justify-between overflow-hidden bg-[#dce8e2] p-12 text-slate-900 lg:flex">
        <div className="login-float-a pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#b9d8c9]/55 blur-3xl" />
        <div className="login-float-b pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-[#c5ddd2]/65 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#123f49] text-white shadow-lg shadow-[#123f49]/15"><Store size={22} /></span>
          <div>
            <p className="text-base font-bold tracking-tight">PSA Market</p>
            <p className="text-xs text-[#426354]/75">Stall Rental Management System</p>
          </div>
        </div>
        <div className="login-card-enter relative max-w-lg">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/65 px-3 py-1 text-xs font-medium text-[#315f50] shadow-sm backdrop-blur-xl">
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
              <div key={f.title} className="login-feature-card rounded-2xl border border-white/75 bg-white/60 p-4 shadow-sm backdrop-blur-xl">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#e7f0eb] text-[#315f50]">{f.icon}</span>
                <p className="mt-3 text-sm font-semibold">{f.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-[#426354]/60">© {new Date().getFullYear()} PSA Market · Internal operations platform</p>
      </section>

      <section className="login-form-panel relative flex min-h-screen items-center justify-center overflow-hidden bg-[#e8efeb] p-5 md:p-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="login-float-a absolute -left-36 -top-36 h-[27rem] w-[27rem] rounded-full bg-white/75 blur-[90px]" />
          <div className="login-float-b absolute -bottom-40 -right-28 h-[31rem] w-[31rem] rounded-full bg-[#b9d1c6]/55 blur-[100px]" />
        </div>
        <div className="relative w-full max-w-[420px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#123f49] text-white shadow-lg shadow-[#123f49]/15"><Store size={20} /></span>
            <div><p className="font-bold">PSA Market</p><p className="text-xs text-slate-500">Management System</p></div>
          </div>
          <div className="login-form-card login-card-enter rounded-[25px] border border-white/80 bg-white/65 p-7 shadow-[0_16px_48px_rgba(36,64,55,.11)] backdrop-blur-2xl md:p-9">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#426f5d]">Welcome back</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#1b2923]">Sign in to your workspace</h2>
            <p className="mt-1.5 text-sm text-slate-500">Enter your credentials to continue.</p>

            <form onSubmit={submit} className="mt-7 space-y-4">
              <label className="block">
                <span className="input-label">Username</span>
                <div className="relative">
                  <UserIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)}
                    placeholder="Username" className="w-full rounded-xl border border-white/80 bg-white/60 py-2.5 pl-9 pr-3 text-sm text-[#25332d] shadow-[inset_0_1px_3px_rgba(47,67,58,.05)] outline-none transition focus:border-[#7eaa98] focus:bg-white/85 focus:ring-4 focus:ring-[#8eb4a3]/15" />
                </div>
              </label>
              <label className="block">
                <span className="input-label">Password</span>
                <div className="relative">
                  <Lock size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input required type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password" className="login-password-input w-full rounded-xl border border-white/80 bg-white/60 py-2.5 pl-9 pr-11 text-sm text-[#25332d] shadow-[inset_0_1px_3px_rgba(47,67,58,.05)] outline-none transition focus:border-[#7eaa98] focus:bg-white/85 focus:ring-4 focus:ring-[#8eb4a3]/15" />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    title={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2 top-1/2 z-10 inline-flex -translate-y-1/2 items-center justify-center rounded-lg border border-[#d9e6de] bg-[#f3f7f4] p-2 text-[#315f50] shadow-sm transition hover:bg-[#e7efea] focus:outline-none focus:ring-2 focus:ring-[#7eaa98]/50"
                  >
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>

              {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-xs font-medium text-red-700">{error}</p>}

              <button type="submit" disabled={busy} className="login-submit group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-[#123f49] px-4 py-3 text-sm font-semibold text-white shadow-[0_5px_12px_rgba(18,63,73,.18)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#174d57] hover:shadow-[0_8px_16px_rgba(18,63,73,.22)] focus:outline-none focus:ring-4 focus:ring-[#35717b]/20 active:translate-y-0 disabled:cursor-wait disabled:opacity-60">
                <span aria-hidden="true" className="login-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent" />
                {busy ? <Loader2 size={16} className="animate-spin" /> : <>{/* icon */}Sign in<ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" /></>}
              </button>
            </form>
          </div>
          <p className="mt-5 text-center text-xs text-slate-500">Local development defaults: <span className="font-semibold text-slate-700">admin</span> / <span className="font-semibold text-slate-700">12341234</span></p>
        </div>
      </section>
    </main>
  );
}
