"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useRouter } from "next/router";
import {
  LayoutDashboard, Map, Users, ReceiptText, BarChart3, Settings, LogOut, Menu, X,
  CalendarDays, Coins, Bell, Moon, Sun, AlertTriangle, FileSignature, CreditCard, LineChart,
  ChevronsLeft, ChevronsRight,
} from "lucide-react";
import { api, fmtDate, money } from "../lib/api";
import { usePrefs } from "../lib/preferences";
import type { DashboardData } from "../lib/types";
import { AuthGuard, useAuth } from "./AuthGuard";
import { usePos } from "./PosDrawer";
import { cn } from "./ui";

type NavItem = { label: string; href?: string; icon: typeof LayoutDashboard; action?: "pos" };

const collapsedGroupLabels: Record<string, string> = {
  WORKSPACE: "WOR",
  MANAGE: "MAN",
};

const navGroups: { label: string; items: NavItem[] }[] = [
  {
    label: "WORKSPACE",
    items: [
      { label: "Overview", href: "/", icon: LayoutDashboard },
      { label: "Market Map", href: "/stalls", icon: Map },
      { label: "Vendors", href: "/vendors", icon: Users },
      { label: "Leases & Contracts", href: "/leases", icon: FileSignature },
      { label: "Invoices & Rent", href: "/invoices", icon: ReceiptText },
      { label: "POS Payments", href: "/pos", icon: CreditCard },
      { label: "Daily Rent Charges", href: "/rentals?tab=charges", icon: CalendarDays },
      { label: "Rent Payments", href: "/rentals?tab=payments", icon: Coins },
    ],
  },
  {
    label: "MANAGE",
    items: [
      { label: "Analytics", href: "/analytics", icon: LineChart },
      { label: "Reports", href: "/reports", icon: BarChart3 },
      { label: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function Shell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const router = useRouter();
  const { user, logout } = useAuth();
  const { t, lang, setLang, theme, toggleTheme } = usePrefs();
  const { openPos } = usePos();
  const [drawer, setDrawer] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [stats, setStats] = useState<DashboardData | null>(null);
  const bellRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const [hoverPill, setHoverPill] = useState<{ y: number; h: number; w: number; x: number; visible: boolean }>({
    y: 0, h: 40, w: 0, x: 0, visible: false,
  });

  const loadStats = useCallback(() => {
    api<DashboardData>("/api/v1/dashboard").then(setStats).catch(() => {});
  }, []);

  useEffect(() => { loadStats(); }, [router.asPath, loadStats]);
  useEffect(() => { setDrawer(false); setBellOpen(false); }, [router.asPath]);
  useEffect(() => {
    if (!bellOpen) return;
    const onDown = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [bellOpen]);

  const occupancy = stats ? stats.occupancy_percent : 0;
  const alerts = stats?.alerts || [];
  const displayName = user.full_name === "Administrator" ? t("Administrator") : (user.full_name || user.username);
  const marketName = stats?.market_name || "PSA Market";
  const userInitials = initials(displayName);

  const isActive = (href: string) => {
    const [path, query] = href.split("?");
    const tab = query?.startsWith("tab=") ? query.slice(4) : undefined;
    if (router.pathname !== path) return false;
    if (!tab) return true;
    if (router.query.tab) return router.query.tab === tab;
    // default tab for rentals page is "charges" in this app; treat missing as charges
    return tab === "charges";
  };

  const movePillTo = useCallback((el: HTMLElement | null) => {
    const container = navRef.current;
    if (!el || !container) {
      setHoverPill((p) => ({ ...p, visible: false }));
      return;
    }
    const cRect = container.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    setHoverPill({
      x: r.left - cRect.left,
      y: r.top - cRect.top,
      w: r.width,
      h: r.height,
      visible: true,
    });
  }, []);

  const hidePill = useCallback(() => {
    setHoverPill((p) => ({ ...p, visible: false }));
  }, []);

  // Re-hide pill when collapsing/expanding to avoid stale position
  useEffect(() => { hidePill(); }, [collapsed, hidePill]);

  let stagger = 0;
  const nextDelay = () => {
    const d = stagger;
    stagger += 38;
    return d;
  };

  const navContent = (
    <div
      className={cn("sb-shell flex h-full flex-col overflow-hidden", collapsed && "is-collapsed")}
      style={{ width: "100%" }}
    >
      {/* Brand header */}
      <div className="px-4 pt-5 pb-4" style={{ paddingLeft: collapsed ? 10 : 16, paddingRight: collapsed ? 10 : 16 }}>
        <div className={cn("sb-brand-row flex items-center justify-between gap-2", collapsed && "flex-col")}>
          <a href="/" className="flex items-center min-w-0" style={{ textDecoration: "none" }}>
            {!collapsed && (
              <span
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  letterSpacing: "-0.02em",
                  color: "var(--sb-ink)",
                  lineHeight: 1.1,
                  whiteSpace: "nowrap",
                }}
              >
                {marketName.length > 14 ? "PSA Market" : marketName}
              </span>
            )}
          </a>

          <div className={cn("flex items-center gap-1", collapsed && "mt-1")}>
            <button
              type="button"
              className="sb-collapse-btn hidden lg:inline-flex"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
            </button>
            <button
              type="button"
              onClick={() => setDrawer(false)}
              className="sb-collapse-btn lg:hidden"
              aria-label={t("Close")}
            >
              <X size={17} />
            </button>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <div
        className="sb-nav-scroll flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3"
        style={{ paddingLeft: collapsed ? 8 : 12, paddingRight: collapsed ? 8 : 12 }}
        onMouseLeave={hidePill}
      >
        <div ref={navRef} className="relative">
          {/* Magnetic hover pill */}
          <div
            className="sb-hover-pill"
            aria-hidden="true"
            style={{
              transform: `translate3d(${hoverPill.x}px, ${hoverPill.y}px, 0)`,
              width: hoverPill.w,
              height: hoverPill.h,
              opacity: hoverPill.visible ? 1 : 0,
            }}
          />

        {navGroups.map((group, gi) => (
          <div key={group.label} style={{ marginTop: gi === 0 ? 4 : 20 }}>
            <div className="sb-stagger" style={{ animationDelay: `${nextDelay()}ms` }}>
              <span className="sb-section-label" title={group.label}>
                {collapsed ? (collapsedGroupLabels[group.label] ?? group.label.slice(0, 3)) : group.label}
              </span>
            </div>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = item.href ? isActive(item.href) : false;
                const delay = nextDelay();
                const inner = (
                  <>
                    <span className="sb-icon-slot">
                      <span className="sb-icon-outline">
                        <Icon size={18} strokeWidth={1.6} />
                      </span>
                      <span className="sb-active-badge" aria-hidden="true">
                        <Icon size={15} strokeWidth={1.9} />
                      </span>
                    </span>
                    {!collapsed && <span className="truncate">{t(item.label)}</span>}
                  </>
                );

                const commonProps = {
                  className: cn("sb-nav-row sb-stagger sb-tooltip-wrap", active && "is-active"),
                  style: { animationDelay: `${delay}ms`, zIndex: 1 } as CSSProperties,
                  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => movePillTo(e.currentTarget),
                  onFocus: (e: React.FocusEvent<HTMLElement>) => movePillTo(e.currentTarget),
                };

                const row = item.action === "pos" ? (
                  <button
                    key={item.label}
                    type="button"
                    {...commonProps}
                    onClick={() => { setDrawer(false); openPos({ onDone: loadStats }); }}
                  >
                    {inner}
                    {collapsed && <span className="sb-tooltip">{t(item.label)}</span>}
                  </button>
                ) : (
                  <a
                    key={item.label}
                    href={item.href}
                    {...commonProps}
                    aria-current={active ? "page" : undefined}
                  >
                    {inner}
                    {collapsed && <span className="sb-tooltip">{t(item.label)}</span>}
                  </a>
                );

                return row;
              })}
            </div>
          </div>
        ))}
        </div>

        {/* Occupancy note (subtle, keeps existing info) */}
        {!collapsed && (
          <div className="sb-stagger" style={{ animationDelay: `${nextDelay()}ms`, marginTop: 20, padding: "0 10px" }}>
            <div style={{ borderTop: "1px solid var(--sb-border)", paddingTop: 14 }}>
              <div className="flex items-center justify-between" style={{ fontSize: 11.5, color: "var(--sb-muted)" }}>
                <span style={{ fontWeight: 500 }}>{t("occupancy rate")}</span>
                <span className="num" style={{ fontWeight: 600, color: "var(--sb-ink)" }}>{occupancy}%</span>
              </div>
              <div style={{ marginTop: 8, height: 3, borderRadius: 999, background: "rgba(20,20,17,0.08)", overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${Math.min(occupancy, 100)}%`,
                    borderRadius: 999,
                    background: "#4F8209",
                    transition: "width 500ms cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
              </div>
              <p style={{ marginTop: 8, fontSize: 11, color: "var(--sb-taupe)" }}>
                {stats ? `${stats.occupied_stalls} / ${stats.total_stalls} ${t("occupied")}` : t("Loading…")}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* User footer */}
      <div
        className="mt-auto border-t"
        style={{
          borderColor: "var(--sb-border)",
          padding: collapsed ? "12px 8px" : "14px 16px",
        }}
      >
        <div className="sb-stagger" style={{ animationDelay: `${nextDelay() + 40}ms` }}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="sb-user sb-tooltip-wrap"
              onClick={logout}
              title={t("Sign out")}
              aria-label={t("Sign out")}
              style={{ flex: 1, minWidth: 0 }}
            >
              <span className="sb-avatar">{userInitials}</span>
              {!collapsed && (
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate"
                    style={{ fontSize: 13.5, fontWeight: 600, color: "var(--sb-ink)", lineHeight: 1.25 }}
                  >
                    {displayName}
                  </span>
                  <span
                    className="block truncate"
                    style={{ fontSize: 11.5, color: "var(--sb-muted)", lineHeight: 1.3, marginTop: 2 }}
                  >
                    {user.role?.replace("_", " ") || "Owner"}
                  </span>
                </span>
              )}
              {!collapsed && (
                <span style={{ color: "var(--sb-taupe)", display: "inline-flex", marginLeft: "auto" }} className="shrink-0">
                  <LogOut size={15} />
                </span>
              )}
              {collapsed && <span className="sb-tooltip">{t("Sign out")}</span>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  const sidebarWidth = collapsed ? 76 : 240;

  return (
    <div className="min-h-screen bg-[#EEF0EC] lg:flex">
      {/* Desktop floating sidebar */}
      <div className="hidden lg:block shrink-0" style={{ width: sidebarWidth + 32, transition: "width 320ms cubic-bezier(0.22, 1, 0.36, 1)" }}>
        <aside
          className="fixed z-30 sb-card-enter"
          style={{
            left: 16,
            top: 16,
            bottom: 16,
            width: sidebarWidth,
            transition: "width 320ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        >
          {navContent}
        </aside>
      </div>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-[#141411]/30 backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <aside
            className="absolute left-3 top-3 bottom-3 sb-card-enter"
            style={{ width: "min(292px, calc(100vw - 24px))" }}
          >
            {navContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between gap-3 border-b border-[#E5E7E2] bg-[#EEF0EC]/90 px-4 backdrop-blur md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setDrawer(true)} className="sb-action-btn rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Open menu"><Menu size={20} /></button>
            <div className="min-w-0">
              <p className="hidden text-[11px] font-medium text-slate-400 md:block">{marketName} / <span className="text-slate-600">{t(title)}</span></p>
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
              <button onClick={() => setBellOpen((o) => !o)} className="sb-action-btn relative rounded-xl border border-[#e2e8f0] bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800" aria-label={t("Notifications")}>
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

            <button onClick={toggleTheme} className="sb-action-btn rounded-xl border border-[#e2e8f0] bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
              aria-label={theme === "dark" ? t("Light mode") : t("Dark mode")} title={theme === "dark" ? t("Light mode") : t("Dark mode")}>
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>

            <div className="flex rounded-xl border border-[#e2e8f0] bg-white p-0.5 text-[11px] font-semibold" role="group" aria-label="Language">
              <button onClick={() => setLang("km")} className={cn("rounded-lg px-2.5 py-1.5 transition-all duration-200 ease-out active:scale-95", lang === "km" ? "bg-[#e8f5ef] text-emerald-800" : "text-slate-500 hover:text-slate-800")}>ខ្មែរ</button>
              <button onClick={() => setLang("en")} className={cn("rounded-lg px-2.5 py-1.5 transition-all duration-200 ease-out active:scale-95", lang === "en" ? "bg-[#e8f5ef] text-emerald-800" : "text-slate-500 hover:text-slate-800")}>EN</button>
            </div>
          </div>
        </header>

        <main key={router.pathname} className="page-content page-view flex-1 px-4 md:px-8">{children}</main>
        <footer className="border-t border-[#E5E7E2] px-4 py-4 text-center text-[11px] text-[#6E7671] md:px-8">
          {marketName} · {t("Stall Management")} · {new Date().getFullYear()}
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

