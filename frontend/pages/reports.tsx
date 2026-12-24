"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, CalendarDays, Coins, AlertTriangle, TrendingUp, ReceiptText } from "lucide-react";
import { api, downloadCSV, fmtDate, isoDaysAgo, methodLabel, money, todayISO } from "../lib/api";
import { useT } from "../lib/preferences";
import type { ReportSummary, RentCharge, RentPayment } from "../lib/types";
import { Page } from "../components/AppShell";
import CollectionForecast from "../components/CollectionForecast";
import ForecastOutlook from "../components/ForecastOutlook";
import { Badge, Btn, Card, CardHeader, EmptyState, ErrorBanner, Field, Input, LoadingBlock, PageIntro, StatCard } from "../components/ui";

export default function ReportsPage() {
  const t = useT();
  const [from, setFrom] = useState(isoDaysAgo(30));
  const [to, setTo] = useState(todayISO());
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [charges, setCharges] = useState<RentCharge[]>([]);
  const [payments, setPayments] = useState<RentPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError("");
      const qs = `date_from=${from}&date_to=${to}`;
      const [r, c, p] = await Promise.all([
        api<ReportSummary>(`/api/v1/reports/summary?${qs}`),
        api<RentCharge[]>(`/api/v1/rent-charges?${qs}&limit=1000`),
        api<RentPayment[]>(`/api/v1/rent-payments?${qs}&limit=1000`),
      ]);
      setReport(r); setCharges(c); setPayments(p);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load reports"); }
    finally { setLoading(false); }
  }, [from, to]);

  useEffect(() => { load(); }, [load]);

  const billedTotal = Object.values(report?.rent.charges_total_by_currency || {}).reduce((a, b) => a + Number(b), 0);
  const rentTotal = Object.values(report?.rent.collected_by_currency || {}).reduce((a, b) => a + Number(b), 0);
  const outstanding = Object.values(report?.rent.outstanding_by_currency || {}).reduce((a, b) => a + Number(b), 0);
  const maxDaily = Math.max(1, ...(report?.rent.charges_daily || []).map((d) => Number(d.total)));

  return (
    <Page title="Reports" subtitle="Daily rent charges, collections, and stall status insights">
      <div className="space-y-6">
        <PageIntro eyebrow="Analytics" title="Rental reports"
          description="Filter by date range and export rent charges and payments as CSV."
          actions={<>
            <Btn icon={<Download size={15} />} disabled={!charges.length} onClick={() => downloadCSV(
              `psa-rent-charges-${from}-to-${to}.csv`,
              ["charge_date", "stall_code", "vendor_name", "amount", "paid_amount", "due_amount", "currency", "status"],
              charges,
            )}>Export charges CSV</Btn>
            <Btn icon={<Download size={15} />} disabled={!payments.length} onClick={() => downloadCSV(
              `psa-rent-payments-${from}-to-${to}.csv`,
              ["receipt_no", "paid_at", "charge_date", "stall_code", "vendor_name", "amount", "currency", "payment_method", "tender_usd", "tender_khr", "exchange_rate", "reference", "received_by"],
              payments.map((p) => ({ ...p, paid_at: fmtDate(p.paid_at) })),
            )}>Export payments CSV</Btn>
          </>} />

        <CollectionForecast />

        <ForecastOutlook />

        <Card>
          <div className="flex flex-wrap items-end gap-3 p-4">
            <Field label="From" className="w-44"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To" className="w-44"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            <div className="flex flex-wrap gap-1.5 pb-0.5">
              {[{ label: t("Today"), days: 0 }, { label: `7 ${t("days")}`, days: 6 }, { label: `30 ${t("days")}`, days: 29 }, { label: `90 ${t("days")}`, days: 89 }].map((p) => (
                <button key={p.label} onClick={() => { setFrom(p.days === 0 ? todayISO() : isoDaysAgo(p.days)); setTo(todayISO()); }}
                  className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-emerald-50 hover:text-emerald-800">{p.label}</button>
              ))}
            </div>
            <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-slate-400"><CalendarDays size={14} />{fmtDate(from)} – {fmtDate(to)}</span>
          </div>
        </Card>

        {error && <ErrorBanner message={error} onRetry={load} />}
        {loading || !report ? <Card><LoadingBlock label="Generating report…" /></Card> : (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Charges billed" value={money(billedTotal)} note={`${report.rent.charges_count} daily charges`} icon={<ReceiptText size={17} />} tone="emerald" />
              <StatCard label="Rent collected" value={money(rentTotal)} note={`${payments.length} payments recorded`} icon={<Coins size={17} />} tone="sky" />
              <StatCard label="Rent outstanding" value={money(outstanding)} note={`${report.rent.unpaid_count} charges due`} icon={<AlertTriangle size={17} />} tone="amber" />
              <StatCard label="Settled charges" value={String(report.rent.paid_count)} note="Fully paid in date range" icon={<TrendingUp size={17} />} />
            </div>

            <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
              <Card>
                <CardHeader title="Daily rent charges" subtitle="Total billed stall rent by day" />
                {report.rent.charges_daily.length === 0 ? <div className="p-5"><EmptyState icon={<BarChart3 size={20} />} title="No charges in this period" message="Try widening the date range." /></div> : (
                  <div className="flex h-64 items-end gap-2 overflow-x-auto p-5">
                    {report.rent.charges_daily.map((d) => (
                      <div key={d.date} className="group flex min-w-[42px] flex-1 flex-col items-center justify-end gap-2">
                        <span className="num text-[10px] font-semibold text-slate-600 opacity-0 transition group-hover:opacity-100">{money(d.total, d.currency)}</span>
                        <div className="w-full max-w-5 rounded-t-md bg-emerald-600/90 transition hover:bg-emerald-700" style={{ height: `${Math.max(6, (Number(d.total) / maxDaily) * 100)}%` }} title={`${d.date}: ${money(d.total, d.currency)} (${d.count} charges)`} />
                        <span className="whitespace-nowrap text-[9px] text-slate-400">{d.date.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card>
                <CardHeader title="Breakdown by currency" subtitle="Charges billed, rent collected, and outstanding" />
                <div className="space-y-3 p-5">
                  {Array.from(new Set([
                    ...Object.keys(report.rent.charges_total_by_currency),
                    ...Object.keys(report.rent.collected_by_currency),
                    ...Object.keys(report.rent.outstanding_by_currency),
                  ])).map((cur) => (
                    <div key={cur} className="rounded-xl border border-slate-100 p-4">
                      <div className="flex items-center justify-between"><span className="text-sm font-bold text-slate-900">{cur}</span><Badge tone="success">Active</Badge></div>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div><p className="text-slate-400">Billed</p><p className="num mt-0.5 font-semibold text-emerald-700">{money(report.rent.charges_total_by_currency[cur] || 0, cur)}</p></div>
                        <div><p className="text-slate-400">Collected</p><p className="num mt-0.5 font-semibold text-sky-700">{money(report.rent.collected_by_currency[cur] || 0, cur)}</p></div>
                        <div><p className="text-slate-400">Due</p><p className="num mt-0.5 font-semibold text-amber-700">{money(report.rent.outstanding_by_currency[cur] || 0, cur)}</p></div>
                      </div>
                    </div>
                  ))}
                  {!Object.keys(report.rent.charges_total_by_currency).length && !Object.keys(report.rent.collected_by_currency).length && (
                    <EmptyState title="No currency activity" message="Rent charges and payments in this period will be grouped here." />
                  )}
                </div>
              </Card>
            </div>

            <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
              <Card>
                <CardHeader title="Monthly collection" subtitle={`USD · 1 USD = ${money(report.exchange_rate_khr, "KHR")}`} />
                {report.monthly.length === 0 ? <div className="p-5"><EmptyState title="No charges in this period" /></div> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px] text-left text-sm">
                      <thead className="text-[11px] uppercase tracking-wide text-slate-400"><tr>{["Billing cycle", "Billed", "Collected", "Outstanding", ""].map((h) => <th key={h} className="border-b border-slate-100 px-5 py-3 font-semibold">{h && t(h)}</th>)}</tr></thead>
                      <tbody className="divide-y divide-slate-50">
                        {report.monthly.map((m) => {
                          const pct = Number(m.billed_usd) > 0 ? Math.min(Number(m.collected_usd) / Number(m.billed_usd) * 100, 100) : 0;
                          return (
                            <tr key={m.month}>
                              <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800">{m.month}</td>
                              <td className="num px-5 py-3 text-xs">{money(m.billed_usd)}</td>
                              <td className="num px-5 py-3 text-xs font-semibold text-emerald-700">{money(m.collected_usd)}</td>
                              <td className="num px-5 py-3 text-xs font-semibold text-amber-700">{money(m.outstanding_usd)}</td>
                              <td className="w-32 px-5 py-3"><div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></div></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
              <Card>
                <CardHeader title="Payment Methods" subtitle={`${payments.length} ${t("Payments recorded").toLowerCase()}`} />
                <div className="space-y-3 p-5">
                  {Object.keys(report.payment_methods).length === 0 ? <EmptyState title="No payments this month" /> : Object.entries(report.payment_methods).map(([m, v]) => {
                    const total = Object.values(report.payment_methods).reduce((a, b) => a + Number(b.amount_usd), 0);
                    return (
                      <div key={m}>
                        <div className="flex justify-between text-xs"><span className="font-medium text-slate-700">{m === "cash" ? t("Cash") : methodLabel(m)} <span className="text-slate-400">× {v.count}</span></span><span className="num font-semibold text-slate-900">{money(v.amount_usd)}</span></div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${total ? Number(v.amount_usd) / total * 100 : 0}%` }} /></div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>

            <Card>
              <CardHeader title="Entrance / Zone Breakdown" subtitle={`${t("occupancy rate")}: ${report.occupancy.percent}% · ${report.occupancy.occupied} / ${report.occupancy.total}`} />
              <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
                {report.entrances.map((e) => (
                  <a key={e.key} href={`/stalls?entrance=${e.key}`} className="rounded-xl border border-[#e2e8f0] p-4 transition hover:border-emerald-200">
                    <div className="flex items-baseline justify-between"><p className="text-sm font-bold text-slate-900">{t(`${e.label} Entrance`)}</p><span className="font-mono text-[10px] text-slate-400">{e.first_code}–{e.last_code}</span></div>
                    <p className="num mt-2 text-xl font-bold text-slate-900">{e.occupancy_percent}%</p>
                    <p className="text-[11px] text-slate-500">{e.occupied} {t("Occupied").toLowerCase()} · {e.available} {t("Available").toLowerCase()}</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${e.occupancy_percent}%` }} /></div>
                  </a>
                ))}
              </div>
            </Card>

            <Card>
              <CardHeader title="Stall status" subtitle="Market capacity across all 200 stalls" />
              <div className="grid grid-cols-2 gap-2 p-5 sm:grid-cols-4">
                {Object.entries(report.stall_status).map(([status, count]) => (
                  <div key={status} className="rounded-xl bg-slate-50 p-3 text-center">
                    <p className="num text-lg font-bold text-slate-900">{count}</p>
                    <p className="text-[11px] capitalize text-slate-500">{t(status.charAt(0).toUpperCase() + status.slice(1))}</p>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </div>
    </Page>
  );
}
