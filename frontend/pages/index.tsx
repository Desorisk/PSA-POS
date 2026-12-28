"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Store, DoorOpen, AlertTriangle, ArrowUpRight, RefreshCw, Clock, CheckCircle2, Coins,
  CalendarRange, Wallet, TrendingUp, Banknote, QrCode, DollarSign, Compass,
} from "lucide-react";
import { api, fmtDateTime, methodLabel, money, todayISO } from "../lib/api";
import { useT } from "../lib/preferences";
import type { DashboardData, MonthlyChargesResult, MonthStrategy } from "../lib/types";
import { Page } from "../components/AppShell";
import { usePos } from "../components/PosDrawer";
import { Btn, Card, CardHeader, cn, EmptyState, ErrorBanner, LoadingBlock, StatCard, useToast } from "../components/ui";

const ENTRANCE_STYLE: Record<string, { tint: string; bar: string }> = {
  north: { tint: "bg-emerald-50 text-emerald-700", bar: "bg-emerald-500" },
  south: { tint: "bg-sky-50 text-sky-700", bar: "bg-sky-500" },
  east: { tint: "bg-amber-50 text-amber-700", bar: "bg-amber-500" },
  west: { tint: "bg-violet-50 text-violet-700", bar: "bg-violet-500" },
};

export default function DashboardPage() {
  const t = useT();
  const { toast } = useToast();
  const { openPos } = usePos();
  const [data, setData] = useState<DashboardData | null>(null);
  const [cycle, setCycle] = useState(todayISO().slice(0, 7));
  const [strategy, setStrategy] = useState<MonthStrategy | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"" | "daily" | "monthly">("");

  const load = useCallback(async () => {
    try {
      setError("");
      const d = await api<DashboardData>("/api/v1/dashboard");
      setData(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadStrategy = useCallback(async () => {
    const [y, m] = cycle.split("-").map(Number);
    if (!y || !m) return;
    try {
      const d = await api<DashboardData>(`/api/v1/dashboard?year=${y}&month=${m}`);
      setStrategy(d.month);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not load billing cycle", "error");
    }
  }, [cycle, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadStrategy(); }, [loadStrategy]);

  const refreshAll = useCallback(() => { load(); loadStrategy(); }, [load, loadStrategy]);

  async function generateDaily() {
    setBusy("daily");
    try {
      const res = await api<{ created: number }>("/api/v1/rentals/generate-daily-charges", { method: "POST" });
      toast(res.created ? `Generated ${res.created} daily rent charge${res.created === 1 ? "" : "s"}.` : "Today's rent charges are already up to date.");
      refreshAll();
    } catch (err) { toast(err instanceof Error ? err.message : "Could not generate charges", "error"); }
    finally { setBusy(""); }
  }

  async function generateMonthly() {
    const [y, m] = cycle.split("-").map(Number);
    setBusy("monthly");
    try {
      const res = await api<MonthlyChargesResult>(`/api/v1/rentals/generate-monthly-charges?year=${y}&month=${m}`, { method: "POST" });
      toast(res.created
        ? `Generated ${res.created} charge(s) for ${res.active_rentals_checked} lease(s) in ${cycle}.`
        : `Charges for ${cycle} are already up to date.`);
      refreshAll();
    } catch (err) { toast(err instanceof Error ? err.message : "Could not generate charges", "error"); }
    finally { setBusy(""); }
  }

  const rate = data ? Number(data.exchange_rate_khr) : 4100;
  const cycleLabel = (() => {
    const [y, m] = cycle.split("-").map(Number);
    return y && m ? new Date(y, m - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : cycle;
  })();

  return (
    <Page title="Overview" subtitle="Live snapshot of stalls, rentals, and rent collection">
      {loading ? <Card><LoadingBlock label="Loading…" /></Card> : error ? <ErrorBanner message={error} onRetry={load} /> : data && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <p className="page-eyebrow mb-1.5">{data.market_name} \u00b7 {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
              <h2 className="page-heading m-0">{t("Overview")}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Btn onClick={refreshAll} icon={<RefreshCw size={15} />}>Refresh</Btn>
              <Btn onClick={generateDaily} loading={busy === "daily"} icon={<CalendarRange size={15} />}>Generate daily charges</Btn>
              <Btn variant="primary" onClick={() => openPos({ onDone: refreshAll })} icon={<Coins size={15} />}>Collect rent</Btn>
            </div>
          </div>

          {/* KPI cards */}
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
            <StatCard label="Daily Rent Rate" value={`${money(data.default_daily_rate)}`} note="per stall / day" icon={<DollarSign size={18} />} tone="emerald" href="/settings?tab=settings"
              footer={<p className="text-[11px] text-slate-500">≈ {money(Number(data.default_daily_rate) * rate, "KHR")} · {t("Settings")} →</p>} />
            <StatCard label="Total Stalls" value={String(data.total_stalls)} note="across 4 entrances" icon={<Store size={18} />} href="/stalls"
              footer={<div className="flex flex-wrap gap-1.5">{data.entrances.map((e) => <span key={e.key} className="ui-chip">{t(e.label)} {e.total}</span>)}</div>} />
            <StatCard label="Occupied Stalls" value={String(data.occupied_stalls)} note={`${data.occupancy_percent}% ${t("occupancy rate")}`} icon={<DoorOpen size={18} />} tone="sky" href="/stalls"
              footer={<Bar pct={data.occupancy_percent} color="bg-sky-500" />} />
            <StatCard label="Collected This Month" value={money(data.month.collected_usd)} note={money(data.month.collected_khr, "KHR")} icon={<Wallet size={18} />} tone="violet" href="/rentals?tab=payments"
              footer={<div><Bar pct={data.month.collection_percent} color="bg-violet-500" /><p className="mt-1 text-[11px] text-slate-500">{data.month.collection_percent}% {t("of projected revenue")}</p></div>} />
            <StatCard label="Unpaid / Overdue" value={String(data.unpaid_charges)} note="charges need follow-up" icon={<AlertTriangle size={18} />} tone={data.unpaid_charges ? "red" : "neutral"} href="/rentals?tab=charges"
              footer={<p className="text-[11px] text-slate-500"><span className="font-semibold text-red-600">{data.overdue_charges}</span> {t("overdue")} · {money(data.rent_outstanding_usd)}</p>} />
          </div>

          {/* Monthly strategy */}
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-[15px] font-semibold tracking-tight text-slate-900">{t("Monthly Rental & Stall Management Strategy")}</h2>
                <p className="mt-0.5 text-xs text-slate-500">{cycleLabel}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                  {t("Billing cycle")}
                  <input type="month" value={cycle} onChange={(e) => e.target.value && setCycle(e.target.value)}
                    className="rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-emerald-500" />
                </label>
                <Btn variant="subtle" onClick={generateMonthly} loading={busy === "monthly"} icon={<CalendarRange size={15} />}>Generate monthly charges</Btn>
              </div>
            </div>
            {!strategy ? <LoadingBlock /> : (
              <div className="grid gap-5 p-5 xl:grid-cols-[1.6fr_1fr]">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-xl bg-[#e8f5ef] px-4 py-3">
                    <CalendarRange size={18} className="text-emerald-700" />
                    <p className="num text-sm text-emerald-900">
                      <b>{strategy.days_in_month}</b> {t("days")} × <b>{money(data.default_daily_rate)}</b> = <b className="text-base">{money(strategy.monthly_rate_per_stall)}</b> / {t("per stall")}
                      <span className="ml-2 text-xs text-emerald-800/70">({money(Number(strategy.monthly_rate_per_stall) * rate, "KHR")})</span>
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Metric label="Active Leases" value={String(strategy.active_leases)} icon={<Store size={15} />} />
                    <Metric label="Projected Revenue" value={money(strategy.projected_revenue_usd)} icon={<TrendingUp size={15} />} />
                    <Metric label="Outstanding Balance" value={money(strategy.outstanding_usd)} icon={<AlertTriangle size={15} />} tone="text-red-600" />
                    <Metric label="Collected (USD)" value={money(strategy.collected_usd)} icon={<DollarSign size={15} />} tone="text-emerald-700" />
                    <Metric label="Collected (KHR)" value={money(strategy.collected_khr, "KHR")} icon={<Banknote size={15} />} tone="text-emerald-700" />
                    <Metric label="Riel cash received" value={money(strategy.riel_cash_received, "KHR")} icon={<Coins size={15} />} />
                  </div>
                  <div>
                    <div className="mb-1.5 flex justify-between text-xs"><span className="font-semibold text-slate-700">{t("Collection progress")}</span><span className="num font-bold text-slate-900">{strategy.collection_percent}%</span></div>
                    <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                      <div className="bg-emerald-500 transition-all" style={{ width: `${pct(strategy.collected_usd, strategy.projected_revenue_usd)}%` }} />
                      <div className="bg-red-300 transition-all" style={{ width: `${pct(strategy.outstanding_usd, strategy.projected_revenue_usd)}%` }} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-500">
                      <Legend color="bg-emerald-500" label={`${t("Collected")} ${money(strategy.collected_usd)}`} />
                      <Legend color="bg-red-300" label={`${t("Outstanding")} ${money(strategy.outstanding_usd)}`} />
                      <Legend color="bg-slate-200" label={`${t("Projected Revenue")} ${money(strategy.projected_revenue_usd)}`} />
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-[#e2e8f0] p-4">
                  <p className="text-xs font-semibold text-slate-700">{t("Payment Methods")}</p>
                  {Object.keys(strategy.payment_methods).length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">{t("No payments this month")}</p>
                  ) : (
                    <ul className="mt-3 space-y-3">
                      {Object.entries(strategy.payment_methods).sort((a, b) => Number(b[1].amount_usd) - Number(a[1].amount_usd)).map(([m, v]) => (
                        <li key={m}>
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-2 font-medium text-slate-700">{m === "cash" ? <Banknote size={14} className="text-emerald-600" /> : <QrCode size={14} className="text-sky-600" />}{m === "cash" ? t("Cash") : methodLabel(m)}<span className="text-slate-400">× {v.count}</span></span>
                            <span className="num font-semibold text-slate-900">{money(v.amount_usd)}</span>
                          </div>
                          <Bar pct={pct(v.amount_usd, strategy.collected_usd)} color={m === "cash" ? "bg-emerald-500" : m === "aba_khqr" ? "bg-sky-500" : "bg-indigo-500"} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </Card>

          {/* Entrances */}
          <div>
            <div className="mb-3 flex items-center gap-2"><Compass size={16} className="text-emerald-700" /><h2 className="text-[15px] font-semibold text-slate-900">{t("Entrance / Zone Breakdown")}</h2></div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {data.entrances.map((e) => (
                <a key={e.key} href={`/stalls?entrance=${e.key}`} className="group block">
                  <Card className="h-full p-5 transition group-hover:-translate-y-0.5 group-hover:border-emerald-200">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{t(`${e.label} Entrance`)}</p>
                        <p className="font-mono text-[11px] text-slate-500">{e.first_code}–{e.last_code}</p>
                      </div>
                      <span className={cn("grid h-9 w-9 place-items-center rounded-xl text-xs font-extrabold", ENTRANCE_STYLE[e.key]?.tint)}>{e.label.slice(0, 1)}</span>
                    </div>
                    <p className="num mt-4 text-2xl font-bold text-slate-900">{e.occupied}<span className="text-sm font-medium text-slate-400"> / {e.total}</span></p>
                    <p className="text-[11px] text-slate-500">{t("Occupied")} · {e.occupancy_percent}%</p>
                    <div className="mt-2"><Bar pct={e.occupancy_percent} color={ENTRANCE_STYLE[e.key]?.bar || "bg-emerald-500"} /></div>
                    <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span>{t("Available")} {e.available}</span>
                      {e.reserved > 0 && <span>{t("Reserved")} {e.reserved}</span>}
                      {e.maintenance > 0 && <span>{t("Maintenance")} {e.maintenance}</span>}
                    </div>
                    <p className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">{t("Open on map")} <ArrowUpRight size={13} /></p>
                  </Card>
                </a>
              ))}
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.45fr_1fr]">
            <Card>
              <CardHeader title="Recent rent payments" action={<a href="/rentals?tab=payments" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">{t("Rent Payments")} <ArrowUpRight size={13} /></a>} />
              {data.recent_payments.length === 0 ? (
                <div className="p-5"><EmptyState icon={<Coins size={20} />} title="No rent payments yet" action={<Btn size="sm" variant="primary" onClick={() => openPos({ onDone: refreshAll })}>Collect rent</Btn>} /></div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-sm">
                    <thead className="bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-400">
                      <tr>{["Receipt", "Stall", "Vendor", "Amount", "Method", "Time"].map((h) => <th key={h} className="px-5 py-3 font-semibold">{t(h)}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {data.recent_payments.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3 font-mono text-[11px] text-slate-500">{p.receipt_no}</td>
                          <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800">{p.stall_code || "—"}</td>
                          <td className="px-5 py-3 text-slate-600">{p.vendor_name || "—"}</td>
                          <td className="num px-5 py-3 font-semibold text-slate-900">{money(p.amount, p.currency)}</td>
                          <td className="px-5 py-3 text-slate-600">{p.payment_method === "cash" ? t("Cash") : methodLabel(p.payment_method)}</td>
                          <td className="px-5 py-3 text-xs text-slate-500">{fmtDateTime(p.paid_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Recent activity" action={<a href="/settings?tab=audit" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">{t("Audit log")} <ArrowUpRight size={13} /></a>} />
              {data.recent_activity.length === 0 ? (
                <div className="p-5"><EmptyState icon={<Clock size={20} />} title="No activity yet" /></div>
              ) : (
                <ul className="divide-y divide-slate-50 px-5">
                  {data.recent_activity.map((a) => (
                    <li key={a.id} className="flex items-start gap-3 py-3.5">
                      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#e8f5ef] text-emerald-700"><CheckCircle2 size={14} /></span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold capitalize text-slate-800">{a.action.replaceAll("_", " ")} · {a.entity_type.replaceAll("_", " ")}</p>
                        <p className="truncate text-[11px] text-slate-500">{a.details || a.entity_id || "—"}</p>
                      </div>
                      <span className="shrink-0 text-[10px] text-slate-400">{fmtDateTime(a.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </Page>
  );
}

function pct(part: string | number, whole: string | number): number {
  const w = Number(whole);
  return w > 0 ? Math.min((Number(part) / w) * 100, 100) : 0;
}

function Bar({ pct: value, color }: { pct: number; color: string }) {
  return <div className="ui-progress" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}><div className={cn("ui-progress-fill", color)} style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }} /></div>;
}

function Legend({ color, label }: { color: string; label: string }) {
  return <span className="flex items-center gap-1.5"><i className={`h-2 w-2 rounded-full ${color}`} />{label}</span>;
}

function Metric({ label, value, icon, tone = "text-slate-900" }: { label: string; value: string; icon: React.ReactNode; tone?: string }) {
  const t = useT();
  return (
    <div className="rounded-2xl border border-[#E5E7E2] bg-[#FBFBF9] px-4 py-3.5 shadow-[0_2px_8px_rgba(20,28,22,0.02)]">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6E7671]"><span className="text-[#0F766E]">{icon}</span>{t(label)}</p>
      <p className={cn("num mt-1.5 text-lg font-bold tracking-tight", tone)}>{value}</p>
    </div>
  );
}
