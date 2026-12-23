"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { AlertTriangle, Clock, Coins, Gauge, Lightbulb, LineChart, Store, TrendingDown, TrendingUp } from "lucide-react";
import { api, methodLabel, money, round2, todayISO } from "../lib/api";
import { leaseCycle, shiftCycle, toUsd } from "../lib/billing";
import { useT } from "../lib/preferences";
import { ENTRANCES, stallLocation } from "../lib/stallLayout";
import type { RentCharge, ReportSummary } from "../lib/types";
import { Page } from "../components/AppShell";
import { CycleSelect, useBilling, useCycle } from "../components/Billing";
import { Btn, Card, CardHeader, cn, EmptyState, ErrorBanner, LoadingBlock, PageIntro, StatCard, TableWrap, Td, Th } from "../components/ui";

const AGING = [
  { key: "current", label: "Due today", min: 0, max: 0, color: "bg-emerald-500" },
  { key: "1-7", label: "1–7 days", min: 1, max: 7, color: "bg-amber-400" },
  { key: "8-30", label: "8–30 days", min: 8, max: 30, color: "bg-orange-500" },
  { key: "31-60", label: "31–60 days", min: 31, max: 60, color: "bg-red-500" },
  { key: "60+", label: "60+ days", min: 61, max: Infinity, color: "bg-red-800" },
] as const;

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function ageDays(date: string, today: string): number {
  return Math.round((new Date(`${today}T00:00:00Z`).getTime() - new Date(`${date}T00:00:00Z`).getTime()) / 86_400_000);
}

export default function AnalyticsPage() {
  const t = useT();
  const router = useRouter();
  const [cycleKey, setCycleKey] = useCycle();
  const data = useBilling(cycleKey);
  const { cycle, invoices, payments, rentals, stalls, rate, loading, error, reload } = data;
  const [trend, setTrend] = useState<ReportSummary | null>(null);
  const [openCharges, setOpenCharges] = useState<RentCharge[]>([]);
  const [extraError, setExtraError] = useState("");
  const today = todayISO();

  const loadExtra = useCallback(async () => {
    try {
      setExtraError("");
      const from = `${shiftCycle(cycleKey, -5)}-01`;
      const [s, due] = await Promise.all([
        api<ReportSummary>(`/api/v1/reports/summary?date_from=${from}&date_to=${cycle.end}`),
        api<RentCharge[]>("/api/v1/rent-charges?due_only=true&limit=50000"),
      ]);
      setTrend(s); setOpenCharges(due);
    } catch (err) { setExtraError(err instanceof Error ? err.message : "Could not load analytics"); }
  }, [cycleKey, cycle.end]);
  useEffect(() => { loadExtra(); }, [loadExtra]);

  const usd = useCallback((v: number, cur: string) => toUsd(v, cur, rate), [rate]);

  // ---- Cycle performance
  const billed = invoices.filter((i) => i.billed);
  const billedTotal = round2(billed.reduce((s, i) => s + usd(i.amount, i.currency), 0));
  const collectedTotal = round2(billed.reduce((s, i) => s + usd(i.paid, i.currency), 0));
  const billedToDate = round2(billed.reduce((s, i) => s + i.charges.filter((c) => c.charge_date <= today).reduce((a, c) => a + usd(Number(c.amount), i.currency), 0), 0));
  const collectionRate = billedToDate ? Math.min(Math.round(collectedTotal / billedToDate * 100), 100) : 0;
  const projected = round2(rentals.reduce((s, r) => { const lc = leaseCycle(r, cycle); return s + (lc ? usd(lc.total, r.currency) : 0); }, 0));
  const historicRate = useMemo(() => {
    const months = (trend?.monthly || []).filter((m) => m.month < cycle.key && Number(m.billed_usd) > 0);
    const b = months.reduce((s, m) => s + Number(m.billed_usd), 0);
    const c = months.reduce((s, m) => s + Number(m.collected_usd), 0);
    return b ? Math.min(c / b, 1) : 0.9;
  }, [trend, cycle.key]);
  const forecast = round2(collectedTotal + Math.max(projected - collectedTotal, 0) * historicRate);

  // ---- Payment delay: days between the charge date and when it was paid
  const cyclePayments = useMemo(() => payments.filter((p) => p.charge_date && p.charge_date >= cycle.start && p.charge_date <= cycle.end), [payments, cycle]);
  const avgDelay = useMemo(() => {
    // Paying ahead counts as on time (0), so this measures lateness rather than rewarding prepayment.
    const delays = cyclePayments.map((p) => Math.max(0, ageDays(p.charge_date as string, p.paid_at.slice(0, 10))));
    return delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : null;
  }, [cyclePayments]);

  // ---- Receivables aging (everything owed up to today, all cycles)
  const aging = useMemo(() => {
    const buckets = AGING.map((b) => ({ ...b, amount: 0, count: 0 }));
    const debtors = new Map<number, { rental_id: number; stall_id: number | null; stall: string; vendor: string; due: number; oldest: string; charges: number }>();
    for (const c of openCharges) {
      if (c.charge_date > today) continue;
      const due = usd(Number(c.due_amount), c.currency);
      if (due <= 0) continue;
      const age = ageDays(c.charge_date, today);
      const b = buckets.find((x) => age >= x.min && age <= x.max);
      if (b) { b.amount += due; b.count += 1; }
      const d = debtors.get(c.rental_id) || { rental_id: c.rental_id, stall_id: c.stall_id, stall: c.stall_code || "—", vendor: c.vendor_name || "—", due: 0, oldest: c.charge_date, charges: 0 };
      d.due += due; d.charges += 1; if (c.charge_date < d.oldest) d.oldest = c.charge_date;
      debtors.set(c.rental_id, d);
    }
    const total = buckets.reduce((s, b) => s + b.amount, 0);
    const top = Array.from(debtors.values()).sort((a, b) => b.due - a.due).slice(0, 8);
    return { buckets, total: round2(total), top, debtorCount: debtors.size };
  }, [openCharges, today, usd]);
  const atRisk = round2(aging.buckets.filter((b) => b.min > 30).reduce((s, b) => s + b.amount, 0));

  // ---- Entrance performance for the cycle
  const entrances = useMemo(() => ENTRANCES.map((name) => {
    const inv = billed.filter((i) => i.rental.stall_code && stallLocation(i.rental.stall_code)?.entrance === name);
    const b = inv.reduce((s, i) => s + usd(i.amount, i.currency), 0);
    const c = inv.reduce((s, i) => s + usd(i.paid, i.currency), 0);
    // Rate against what was due up to today, matching the headline collection rate.
    const dueToDate = inv.reduce((s, i) => s + i.charges.filter((x) => x.charge_date <= today).reduce((a, x) => a + usd(Number(x.amount), i.currency), 0), 0);
    const inStalls = stalls.filter((s) => stallLocation(s.stall_code)?.entrance === name);
    const occupied = inStalls.filter((s) => s.status === "occupied").length;
    const vacant = inStalls.filter((s) => s.status === "available").length;
    return { name, billed: round2(b), collected: round2(c), rate: dueToDate ? Math.min(Math.round(c / dueToDate * 100), 100) : 0, occupied, total: inStalls.length, vacant, occupancy: inStalls.length ? Math.round(occupied / inStalls.length * 100) : 0 };
  }), [billed, stalls, usd, today]);
  const vacancyLoss = round2(stalls.filter((s) => s.status === "available").length * data.dailyRate * cycle.days);

  // ---- Payment mix and weekday pattern for payments received in the cycle
  const paidInCycle = useMemo(() => payments.filter((p) => p.paid_at.slice(0, 7) === cycle.key), [payments, cycle.key]);
  const methodMix = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of paidInCycle) m.set(p.payment_method, (m.get(p.payment_method) || 0) + usd(Number(p.amount), p.currency));
    const total = Array.from(m.values()).reduce((a, b) => a + b, 0);
    return { rows: Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k, v: round2(v), pct: total ? Math.round(v / total * 100) : 0 })), total };
  }, [paidInCycle, usd]);
  const weekday = useMemo(() => {
    const w = WEEKDAYS.map(() => 0);
    for (const p of paidInCycle) { const d = new Date(p.paid_at.endsWith("Z") ? p.paid_at : `${p.paid_at}Z`).getDay(); w[(d + 6) % 7] += usd(Number(p.amount), p.currency); }
    return w.map(round2);
  }, [paidInCycle, usd]);
  const maxWeekday = Math.max(1, ...weekday);

  // ---- Trend
  const months = useMemo(() => {
    const keys = Array.from({ length: 6 }, (_, i) => shiftCycle(cycleKey, i - 5));
    return keys.map((k) => {
      const m = trend?.monthly.find((x) => x.month === k);
      const b = Number(m?.billed_usd || 0), c = Number(m?.collected_usd || 0);
      return { key: k, billed: b, collected: c, rate: b ? Math.round(Math.min(c / b, 1) * 100) : null };
    });
  }, [trend, cycleKey]);
  const maxTrend = Math.max(1, ...months.flatMap((m) => [m.billed, m.collected]));
  const prev = months[months.length - 2];

  // ---- Generated insights
  const insights = useMemo(() => {
    const out: { tone: "good" | "warn" | "bad"; text: string }[] = [];
    if (prev?.rate != null && billedToDate > 0) {
      const diff = collectionRate - prev.rate;
      out.push({ tone: diff >= 0 ? "good" : "warn", text: t("Collection rate is {rate}% this cycle, {diff} points {dir} last month.", { rate: collectionRate, diff: Math.abs(diff), dir: t(diff >= 0 ? "above" : "below") }) });
    }
    const ranked = entrances.filter((e) => e.billed > 0).sort((a, b) => a.rate - b.rate);
    if (ranked.length > 1) {
      out.push({ tone: "warn", text: t("{name} has the lowest collection rate ({rate}%). Prioritise follow-ups there.", { name: t(ranked[0].name), rate: ranked[0].rate }) });
      out.push({ tone: "good", text: t("{name} leads collections at {rate}%.", { name: t(ranked[ranked.length - 1].name), rate: ranked[ranked.length - 1].rate }) });
    }
    if (atRisk > 0) out.push({ tone: "bad", text: t("{amount} has been unpaid for more than 30 days and is at risk.", { amount: money(atRisk) }) });
    if (aging.top[0]) out.push({ tone: "warn", text: t("Largest balance: {stall} · {vendor} owes {amount}.", { stall: aging.top[0].stall, vendor: aging.top[0].vendor, amount: money(aging.top[0].due) }) });
    if (vacancyLoss > 0) out.push({ tone: "warn", text: t("Vacant stalls leave {amount} of potential rent unbilled this cycle.", { amount: money(vacancyLoss) }) });
    const khqr = methodMix.rows.filter((r) => r.k.includes("khqr")).reduce((s, r) => s + r.pct, 0);
    if (methodMix.total > 0) out.push({ tone: khqr >= 50 ? "good" : "warn", text: t("{pct}% of this cycle's collections were paid by KHQR.", { pct: khqr }) });
    if (avgDelay != null) out.push({ tone: avgDelay <= 3 ? "good" : "warn", text: t("Vendors pay on average {days} days after the charge date (prepayments count as on time).", { days: avgDelay.toFixed(1) }) });
    return out;
  }, [collectionRate, billedToDate, prev, entrances, atRisk, aging.top, vacancyLoss, methodMix, avgDelay, t]);

  const ready = !loading && trend;

  return (
    <Page title="Analytics" subtitle="Collection performance, receivables risk and market insights">
      <div className="space-y-6">
        <PageIntro eyebrow="Insights" title="Rent analytics"
          description="Trends, receivables aging, entrance performance and automatic insights for the selected billing cycle."
          actions={<CycleSelect value={cycleKey} onChange={setCycleKey} dailyRate={data.dailyRate} />} />

        {(error || extraError) && <ErrorBanner message={error || extraError} onRetry={() => { reload(); loadExtra(); }} />}
        {!ready ? <Card><LoadingBlock label="Analysing…" /></Card> : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Collection rate" value={`${collectionRate}%`} note={`${money(collectedTotal)} / ${money(billedToDate)} ${t("due to date")}`} icon={<Gauge size={17} />} tone="emerald"
                footer={<Bar pct={collectionRate} />} />
              <StatCard label="Month-end forecast" value={money(forecast)} note={t("{pct}% of {amount} projected · at {hist}% historic rate", { pct: projected ? Math.round(forecast / projected * 100) : 0, amount: money(projected), hist: Math.round(historicRate * 100) })} icon={<LineChart size={17} />} tone="sky" />
              <StatCard label="Avg. days to pay" value={avgDelay == null ? "—" : avgDelay.toFixed(1)} note={`${cyclePayments.length} ${t("payments")} · ${t("days late, prepaid counts as 0")}`} icon={<Clock size={17} />} tone="violet" />
              <StatCard label="At-risk receivables" value={money(atRisk)} note={`${t("Unpaid more than 30 days")} · ${aging.debtorCount} ${t("debtors")}`} icon={<AlertTriangle size={17} />} tone="red" />
            </div>

            <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
              <Card>
                <CardHeader title="6-month collection trend" subtitle="USD billed vs collected, with collection rate" action={<Legend items={[["bg-slate-300", "Billed"], ["bg-emerald-600", "Collected"]]} />} />
                <div className="flex h-72 items-end gap-3 px-5 pb-4 pt-8">
                  {months.map((m) => (
                    <div key={m.key} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                      <span className={cn("num text-[11px] font-bold", m.rate == null ? "text-slate-300" : m.rate >= 90 ? "text-emerald-700" : m.rate >= 70 ? "text-amber-700" : "text-red-600")}>{m.rate == null ? "—" : `${m.rate}%`}</span>
                      <div className="flex h-full w-full items-end justify-center gap-1">
                        <div className="w-1/3 max-w-6 rounded-t-md bg-slate-300" style={{ height: `${(m.billed / maxTrend) * 100}%` }} title={`${t("Billed")}: ${money(m.billed)}`} />
                        <div className="w-1/3 max-w-6 rounded-t-md bg-emerald-600" style={{ height: `${(m.collected / maxTrend) * 100}%` }} title={`${t("Collected")}: ${money(m.collected)}`} />
                      </div>
                      <span className={cn("font-mono text-[10px]", m.key === cycle.key ? "font-bold text-emerald-700" : "text-slate-400")}>{m.key}</span>
                    </div>
                  ))}
                </div>
              </Card>

              <Card>
                <CardHeader title="Automatic insights" subtitle="Generated from current billing data" />
                <ul className="space-y-2.5 p-5">
                  {insights.length === 0 && <li className="text-xs text-slate-500">{t("Not enough data yet.")}</li>}
                  {insights.map((ins, i) => (
                    <li key={i} className="flex gap-3 text-[13px] leading-snug text-slate-700">
                      <span className={cn("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg",
                        ins.tone === "good" ? "bg-emerald-50 text-emerald-600" : ins.tone === "warn" ? "bg-amber-50 text-amber-600" : "bg-red-50 text-red-600")}>
                        {ins.tone === "good" ? <TrendingUp size={13} /> : ins.tone === "warn" ? <Lightbulb size={13} /> : <TrendingDown size={13} />}
                      </span>
                      {ins.text}
                    </li>
                  ))}
                </ul>
              </Card>
            </div>

            <div className="grid gap-5 xl:grid-cols-[1fr_1.4fr]">
              <Card>
                <CardHeader title="Receivables aging" subtitle={`${t("Total owed")}: ${money(aging.total)}`} />
                <div className="p-5">
                  {aging.total === 0 ? <EmptyState title="Nothing overdue" message="All charges due up to today are paid." /> : (
                    <>
                      <div className="flex h-4 overflow-hidden rounded-full bg-slate-100">
                        {aging.buckets.map((b) => b.amount > 0 && <div key={b.key} className={b.color} style={{ width: `${b.amount / aging.total * 100}%` }} title={`${t(b.label)}: ${money(b.amount)}`} />)}
                      </div>
                      <ul className="mt-4 space-y-2.5">
                        {aging.buckets.map((b) => (
                          <li key={b.key} className="flex items-center gap-3 text-xs">
                            <span className={cn("h-2.5 w-2.5 rounded-sm", b.color)} />
                            <span className="flex-1 text-slate-600">{t(b.label)} <span className="text-slate-400">· {b.count} {t("charges").toLowerCase()}</span></span>
                            <span className="num font-semibold text-slate-900">{money(b.amount)}</span>
                            <span className="num w-10 text-right text-slate-400">{Math.round(b.amount / aging.total * 100)}%</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </Card>

              <Card>
                <CardHeader title="Top outstanding balances" subtitle="Leases with the largest unpaid rent to date" />
                {aging.top.length === 0 ? <div className="p-5"><EmptyState title="No outstanding balances" /></div> : (
                  <TableWrap>
                    <thead><tr><Th>Stall</Th><Th>Vendor</Th><Th>Owed</Th><Th>Oldest</Th><Th>Risk</Th><Th className="text-right">Action</Th></tr></thead>
                    <tbody>
                      {aging.top.map((d) => {
                        const age = ageDays(d.oldest, today);
                        const risk = age > 30 ? ["High", "bg-red-50 text-red-700"] : age > 7 ? ["Medium", "bg-amber-50 text-amber-800"] : ["Low", "bg-emerald-50 text-emerald-700"];
                        return (
                          <tr key={d.rental_id} className="hover:bg-slate-50/60">
                            <Td className="font-mono font-semibold text-slate-900">{d.stall}</Td>
                            <Td className="text-xs">{d.vendor}</Td>
                            <Td className="num font-bold text-red-600">{money(d.due)}</Td>
                            <Td className="text-xs text-slate-500">{age} {t("days")}</Td>
                            <Td><span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", risk[1])}>{t(risk[0])}</span></Td>
                            <Td className="text-right"><Btn size="sm" variant="subtle" icon={<Coins size={13} />} onClick={() => router.push({ pathname: "/pos", query: { month: d.oldest.slice(0, 7), rental: d.rental_id } })}>Collect</Btn></Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableWrap>
                )}
              </Card>
            </div>

            <Card>
              <CardHeader title="Entrance performance" subtitle={`${t("Billing cycle")} ${cycle.key} · ${t("Vacancy opportunity")}: ${money(vacancyLoss)}`} />
              <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
                {entrances.map((e) => (
                  <div key={e.name} className="rounded-xl border border-[#e2e8f0] p-4">
                    <div className="flex items-center justify-between"><p className="text-sm font-bold text-slate-900">{t(e.name)}</p><Store size={15} className="text-slate-400" /></div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div><p className="text-slate-400">{t("Billed")}</p><p className="num font-semibold text-slate-900">{money(e.billed)}</p></div>
                      <div><p className="text-slate-400">{t("Collected")}</p><p className="num font-semibold text-emerald-700">{money(e.collected)}</p></div>
                    </div>
                    <Metric label="Collection rate" pct={e.rate} />
                    <Metric label="occupancy rate" pct={e.occupancy} sub={`${e.occupied}/${e.total} · ${e.vacant} ${t("Available").toLowerCase()}`} />
                  </div>
                ))}
              </div>
            </Card>

            <div className="grid gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader title="Payment method mix" subtitle={`${paidInCycle.length} ${t("payments")} · ${money(methodMix.total)}`} />
                <div className="space-y-3 p-5">
                  {methodMix.rows.length === 0 ? <EmptyState title="No payments this month" /> : methodMix.rows.map((r) => (
                    <div key={r.k}>
                      <div className="flex justify-between text-xs"><span className="font-medium text-slate-700">{r.k === "cash" ? t("Cash") : methodLabel(r.k)}</span><span className="num font-semibold text-slate-900">{money(r.v)} · {r.pct}%</span></div>
                      <Bar pct={r.pct} />
                    </div>
                  ))}
                </div>
              </Card>
              <Card>
                <CardHeader title="Collections by weekday" subtitle="When vendors pay during the cycle" />
                <div className="flex h-52 items-end gap-3 p-5">
                  {weekday.map((v, i) => (
                    <div key={WEEKDAYS[i]} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                      <span className="num text-[10px] text-slate-500">{v ? money(v).replace(/\.00$/, "") : ""}</span>
                      <div className="w-full max-w-8 rounded-t-md bg-emerald-600/90" style={{ height: `${Math.max(v ? 4 : 0, v / maxWeekday * 100)}%` }} />
                      <span className="text-[10px] font-semibold text-slate-400">{t(WEEKDAYS[i])}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </>
        )}
      </div>
    </Page>
  );
}

function Bar({ pct }: { pct: number }) {
  return <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(Math.max(pct, 0), 100)}%` }} /></div>;
}

function Metric({ label, pct, sub }: { label: string; pct: number; sub?: string }) {
  const t = useT();
  return (
    <div className="mt-3">
      <div className="flex justify-between text-[11px]"><span className="text-slate-500">{t(label)}</span><span className="num font-bold text-slate-800">{pct}%</span></div>
      <Bar pct={pct} />
      {sub && <p className="mt-1 text-[10px] text-slate-400">{sub}</p>}
    </div>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  const t = useT();
  return <div className="flex gap-3 text-[11px] text-slate-500">{items.map(([c, l]) => <span key={l} className="inline-flex items-center gap-1.5"><span className={cn("h-2.5 w-2.5 rounded-sm", c)} />{t(l)}</span>)}</div>;
}
