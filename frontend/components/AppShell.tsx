"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/router";
import {
  LayoutDashboard, Map, Users, ReceiptText, BarChart3, Settings, LogOut, Menu, X,
  CalendarDays, Store as BrandIcon, Coins, Bell, Moon, Sun, AlertTriangle, FileSignature, CreditCard, LineChart,
} from "lucide-react";
import { api, fmtDate, money } from "../lib/api";
import { usePrefs } from "../lib/preferences";
import type { DashboardData } from "../lib/types";
import { AuthGuard, useAuth } from "./AuthGuard";
import { usePos } from "./PosDrawer";
import { cn } from "./ui";

type NavItem = { label: string; href?: string; icon: typeof LayoutDashboard; action?: "pos" };

const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: "Market Operations",
    items: [
      { label: "Overview", href: "/", icon: LayoutDashboard },
      { label: "Market Map", href: "/stalls", icon: Map },
      { label: "Vendor Management", href: "/vendors", icon: Users },
      { label: "Leases & Contracts", href: "/leases", icon: FileSignature },
      { label: "Invoices & Rent", href: "/invoices", icon: ReceiptText },
      { label: "POS Payments", href: "/pos", icon: CreditCard },
      { label: "Daily Rent Charges", href: "/rentals?tab=charges", icon: CalendarDays },
      { label: "Rent Payments", href: "/rentals?tab=payments", icon: Coins },
    ],
  },
  {
    label: "Insights",
    items: [
      { label: "Analytics", href: "/analytics", icon: LineChart },
      { label: "Reports", href: "/reports", icon: BarChart3 },
      { label: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

function Shell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { t, lang, setLang, theme, toggleTheme } = usePrefs();
  const { openPos } = usePos();
  const [drawer, setDrawer] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [stats, setStats] = useState<DashboardData | null>(null);
  const bellRef = useRef<HTMLDivElement>(null);

  const loadStats = useCallback(() => {
    api<DashboardData>("/api/v1/dashboard").then(setStats).catch(() => {});
  }, []);

  useEffect(() => { loadStats(); }, [router.asPath, loadStats]);
  useEffect(() => { setDrawer(false); setBellOpen(false); }, [router.asPath]);
  useEffect(() => {
    if (!bellOpen) return;
    const onDown = (e: MouseEvent) => { if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [bellOpen]);

  const occupancy = stats ? stats.occupancy_percent : 0;
  const alerts = stats?.alerts || [];
  const displayName = user.full_name === "Administrator" ? t("Administrator") : (user.full_name || user.username);

  const isActive = (href: string) => {
    const [path, query] = href.split("?");
    const tab = query?.startsWith("tab=") ? query.slice(4) : undefined;
    return router.pathname === path && (tab ? (router.query.tab === tab || (!router.query.tab && tab === "rentals")) : true);
  };

  const sidebar = (
    <div className="flex h-full flex-col border-r border-[#e2e8f0] bg-white">
      <div className="flex items-center justify-between px-5 py-5">
        <a href="/" className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#0f7a55] text-white shadow-sm"><BrandIcon size={20} /></span>
          <span>
            <span className="block text-[15px] font-bold tracking-tight text-slate-900">{stats?.market_name || "PSA Market"}</span>
            <span className="block text-[11px] text-slate-500">{t("Management System")}</span>
          </span>
        </a>
        <button onClick={() => setDrawer(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 lg:hidden" aria-label={t("Close")}><X size={18} /></button>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-4 pt-1">
        {navGroups.map((group) => (
          <div key={group.label}>
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">{t(group.label)}</p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = item.href ? isActive(item.href) : false;
                const cls = cn(
                  "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition",
                  active ? "bg-[#e8f5ef] font-semibold text-emerald-800" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                );
                const inner = <>
                  <Icon size={17} className={active ? "text-emerald-700" : "text-slate-400 group-hover:text-emerald-700"} />
                  <span className="flex-1 text-left">{t(item.label)}</span>
                  {item.action === "pos" && <span className="rounded-md bg-[#e8f5ef] px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">POS</span>}
                </>;
                return item.action === "pos"
                  ? <button key={item.label} onClick={() => { setDrawer(false); openPos(); }} className={cls}>{inner}</button>
                  : <a key={item.label} href={item.href} className={cls}>{inner}</a>;
              })}
            </div>
          </div>
        ))}

        <div className="mx-1 rounded-xl border border-[#e2e8f0] bg-[#f7faf8] p-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">{t("occupancy rate")}</span>
            <span className="num font-bold text-emerald-700">{occupancy}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(occupancy, 100)}%` }} />
          </div>
          <p className="mt-2 text-[11px] text-slate-500">{stats ? `${stats.occupied_stalls} / ${stats.total_stalls} ${t("occupied")}` : t("Loading…")}</p>
        </div>
      </nav>

      <div className="border-t border-[#e2e8f0] p-3">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#e8f5ef] text-sm font-bold text-emerald-800">{(user.full_name || user.username).slice(0, 1).toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-slate-900">{displayName}</p>
            <p className="truncate text-[11px] text-slate-500">@{user.username} · {user.role?.replace("_", " ") || "admin"}</p>
          </div>
          <button onClick={logout} title={t("Sign out")} aria-label={t("Sign out")} className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"><LogOut size={16} /></button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f7faf8] lg:flex">
      <aside className="hidden w-[260px] shrink-0 lg:fixed lg:inset-y-0 lg:block">{sidebar}</aside>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-[272px] shadow-2xl">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-[260px]">
        <header className="sticky top-0 z-30 flex h-[68px] items-center justify-between gap-3 border-b border-[#e2e8f0] bg-white/95 px-4 backdrop-blur md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setDrawer(true)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Open menu"><Menu size={20} /></button>
            <div className="min-w-0">
              <p className="hidden text-[11px] font-medium text-slate-400 md:block">{stats?.market_name || "PSA Market"} / <span className="text-slate-600">{t(title)}</span></p>
              <h1 className="truncate text-base font-bold text-slate-900 md:text-lg">{t(title)}</h1>
              {subtitle && <p className="hidden truncate text-xs text-slate-500 xl:block">{t(subtitle)}</p>}
            </div>
          </div>
          <div className="flex items-center gap-1.5 md:gap-2.5">
            <span className="hidden items-center gap-2 rounded-full border border-emerald-200 bg-[#e8f5ef] px-3 py-1.5 text-[11px] font-semibold text-emerald-800 md:inline-flex">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>
              {t("Live · Market Operations")}
            </span>

            <div className="relative" ref={bellRef}>
              <button onClick={() => setBellOpen((o) => !o)} className="relative rounded-xl border border-[#e2e8f0] bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800" aria-label={t("Notifications")}>
                <Bell size={17} />
                {alerts.length > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{alerts.length > 9 ? "9+" : alerts.length}</span>}
              </button>
              {bellOpen && (
                <div className="absolute right-0 top-12 z-40 w-[min(92vw,360px)] overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-2xl">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <p className="text-sm font-semibold text-slate-900">{t("Notifications")}</p>
                    {stats && <span className="text-[11px] text-slate-500">{stats.unpaid_charges} {t("Unpaid").toLowerCase()} · {stats.overdue_charges} {t("overdue")}</span>}
                  </div>
                  {alerts.length === 0 ? (
                    <p className="px-4 py-8 text-center text-xs text-slate-500">{t("No unpaid charges due. Everything is up to date.")}</p>
                  ) : (
                    <ul className="max-h-80 divide-y divide-slate-50 overflow-y-auto">
                      {alerts.map((a) => (
                        <li key={a.rental_id}>
                          <button onClick={() => { setBellOpen(false); openPos({ stallId: a.stall_id ?? undefined, onDone: loadStats }); }} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50">
                            <span className={cn("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg", a.overdue ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-700")}><AlertTriangle size={15} /></span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-semibold text-slate-900"><span className="font-mono">{a.stall_code}</span> · {a.vendor_name}</span>
                              <span className="block text-[11px] text-slate-500">{t("{n} charge(s)", { n: a.charges })} · {a.overdue ? `${t("overdue")} ${t("From").toLowerCase()} ${fmtDate(a.oldest_date)}` : t("due today")}</span>
                            </span>
                            <span className="num shrink-0 text-xs font-bold text-red-600">{money(a.due_amount, a.currency)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <button onClick={toggleTheme} className="rounded-xl border border-[#e2e8f0] bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
              aria-label={theme === "dark" ? t("Light mode") : t("Dark mode")} title={theme === "dark" ? t("Light mode") : t("Dark mode")}>
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <div className="flex rounded-xl border border-[#e2e8f0] bg-white p-0.5 text-[11px] font-semibold" role="group" aria-label="Language">
              <button onClick={() => setLang("km")} className={cn("rounded-lg px-2.5 py-1.5 transition", lang === "km" ? "bg-[#e8f5ef] text-emerald-800" : "text-slate-500 hover:text-slate-800")}>ខ្មែរ</button>
              <button onClick={() => setLang("en")} className={cn("rounded-lg px-2.5 py-1.5 transition", lang === "en" ? "bg-[#e8f5ef] text-emerald-800" : "text-slate-500 hover:text-slate-800")}>EN</button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 md:p-8">{children}</main>
        <footer className="border-t border-[#e2e8f0] px-4 py-4 text-center text-[11px] text-slate-400 md:px-8">
          {stats?.market_name || "PSA Market"} · {t("Stall Management")} · {new Date().getFullYear()}
        </footer>
      </div>
    </div>
  );
}

export function AppShell(props: { title: string; subtitle?: string; children: ReactNode }) {
  return <Shell {...props} />;
}

export function Page({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <AuthGuard><AppShell title={title} subtitle={subtitle}>{children}</AppShell></AuthGuard>;
}
