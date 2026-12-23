"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/router";
import { Banknote, CheckCircle2, CreditCard, FileStack, Loader2, Phone, Printer, QrCode, ScanLine } from "lucide-react";
import { api, money, round2, usdToKhr } from "../lib/api";
import { rateBreakdown } from "../lib/billing";
import type { Invoice } from "../lib/billing";
import { usePrefs } from "../lib/preferences";
import { stallLocation } from "../lib/stallLayout";
import type { MonthlyChargesResult, RentCollection } from "../lib/types";
import { Page } from "../components/AppShell";
import { CycleSelect, InvoiceStatusPill, useBilling, useCycle } from "../components/Billing";
import { qrPattern } from "../components/PosDrawer";
import { ReceiptModal, receiptFromPayments } from "../components/Receipt";
import type { ReceiptData } from "../components/Receipt";
import { Btn, Card, cn, EmptyState, ErrorBanner, Input, LoadingBlock, SearchInput, useToast } from "../components/ui";

type Method = "aba_khqr" | "acleda_khqr" | "cash";

export default function PosPage() {
  const { t, lang } = usePrefs();
  const router = useRouter();
  const { toast } = useToast();
  const [cycleKey, setCycleKey] = useCycle();
  const data = useBilling(cycleKey, { vendors: true });
  const { cycle, invoices, rate, loading, error, reload } = data;
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [queueFilter, setQueueFilter] = useState<"all" | "due">("all");
  const [q, setQ] = useState("");
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [generating, setGenerating] = useState(false);

  const monthName = new Date(cycle.year, cycle.month - 1, 1).toLocaleDateString(lang === "km" ? "km-KH" : "en-US", { month: "long", year: "numeric" });
  const isDue = (i: Invoice) => i.status === "unpaid" || i.status === "partial";
  const pendingCount = invoices.filter(isDue).length;

  const queue = useMemo(() => invoices.filter((i) => {
    if (queueFilter === "due" && !isDue(i)) return false;
    const needle = q.trim().toLowerCase();
    return !needle || [i.rental.stall_code, i.rental.vendor_name, i.no].some((v) => v && v.toLowerCase().includes(needle));
  }), [invoices, queueFilter, q]);

  // Preselect from ?rental=, else the first invoice with a balance.
  useEffect(() => {
    if (loading || !invoices.length) return;
    const wanted = Number(router.query.rental);
    if (selectedId && invoices.some((i) => i.rental.id === selectedId)) return;
    const pick = invoices.find((i) => i.rental.id === wanted) || invoices.find(isDue) || invoices[0];
    setSelectedId(pick.rental.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, invoices, router.query.rental]);

  const selected = invoices.find((i) => i.rental.id === selectedId) || null;
  const vendor = selected ? data.vendors.find((v) => v.id === selected.rental.vendor_id) : undefined;

  async function generate() {
    setGenerating(true);
    try {
      const res = await api<MonthlyChargesResult>(`/api/v1/rentals/generate-monthly-charges?year=${cycle.year}&month=${cycle.month}`, { method: "POST" });
      toast(res.created ? `Generated ${res.created} daily charge(s) for ${cycle.key}.` : `Invoices for ${cycle.key} are already up to date.`);
      await reload();
    } catch (err) { toast(err instanceof Error ? err.message : "Could not generate invoices", "error"); }
    finally { setGenerating(false); }
  }

  function select(id: number) {
    setSelectedId(id);
    router.replace({ pathname: "/pos", query: { ...router.query, month: cycleKey, rental: id } }, undefined, { shallow: true });
  }

  return (
    <Page title="POS Payments" subtitle="Rent checkout for the selected billing cycle">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#e8f5ef] text-emerald-700"><CreditCard size={24} /></span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 md:text-[28px]">{t("POS Payments & Rent Checkout")}</h1>
              <p className="text-sm text-slate-500">{t("Dual currency settlement (USD + KHR @ {rate}) with instant ABA / ACLEDA KHQR verification", { rate: rate.toLocaleString("en-US") })}</p>
            </div>
          </div>
          <CycleSelect value={cycleKey} onChange={(k) => { setSelectedId(null); setCycleKey(k); }} dailyRate={data.dailyRate} />
        </div>

        {error && <ErrorBanner message={error} onRetry={reload} />}

        {loading ? <Card><LoadingBlock /></Card> : invoices.length === 0 ? (
          <Card className="p-6"><EmptyState icon={<ScanLine size={20} />} title="No leases in this cycle" message="Create a lease first, then come back to collect rent." /></Card>
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            {/* Queue */}
            <Card className="xl:sticky xl:top-[88px]">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <h2 className="text-[15px] font-bold text-slate-900">{t("Pending Stalls Queue")} ({pendingCount})</h2>
                <span className="text-xs text-slate-400">{monthName}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 px-5 pt-4">
                <SearchInput value={q} onChange={setQ} placeholder="Search stall or vendor…" className="min-w-[180px] flex-1" />
                <div className="flex rounded-xl border border-[#e2e8f0] p-0.5 text-[11px] font-semibold">
                  {(["all", "due"] as const).map((k) => (
                    <button key={k} onClick={() => setQueueFilter(k)} className={cn("rounded-lg px-3 py-1.5", queueFilter === k ? "bg-[#e8f5ef] text-emerald-800" : "text-slate-500")}>{t(k === "all" ? "All" : "Unpaid")}</button>
                  ))}
                </div>
              </div>
              <ul className="max-h-[calc(100vh-300px)] min-h-[200px] space-y-3 overflow-y-auto p-5">
                {queue.length === 0 && <li className="py-8 text-center text-xs text-slate-500">{t("Nothing to collect. All invoices are settled.")}</li>}
                {queue.map((inv) => {
                  const active = inv.rental.id === selectedId;
                  const loc = inv.rental.stall_code ? stallLocation(inv.rental.stall_code) : null;
                  const showAmount = isDue(inv) ? inv.due : inv.amount;
                  return (
                    <li key={inv.rental.id}>
                      <button onClick={() => select(inv.rental.id)} className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-left transition",
                        active ? "border-emerald-500 bg-[#f0faf5] shadow-[0_0_0_3px_rgba(16,185,129,0.12)]" : "border-[#e2e8f0] bg-white hover:border-emerald-200",
                      )}>
                        <span className="min-w-0">
                          <span className="block truncate"><span className="text-[15px] font-bold text-slate-900">{inv.rental.stall_code}</span> <span className="ml-1 text-sm text-slate-700">{inv.rental.vendor_name}</span></span>
                          <span className="mt-1 block text-xs text-slate-500">{loc ? t(loc.entrance) : "—"} · {inv.billed ? inv.billedDays : inv.cycle.days} {t("days")} × {money(inv.rental.daily_rate, inv.currency)}</span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className={cn("num block text-base font-bold", isDue(inv) ? "text-red-600" : inv.status === "paid" ? "text-emerald-700" : "text-slate-500")}>{money(showAmount, inv.currency)}</span>
                          <span className="mt-1 inline-block"><InvoiceStatusPill status={inv.status} /></span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>

            {/* Checkout */}
            {selected ? (
              <Checkout key={`${selected.rental.id}-${cycle.key}-${selected.due}`} inv={selected} rate={rate} monthName={monthName} marketName={data.marketName}
                phone={vendor?.phone || null} generating={generating} onGenerate={generate}
                onPaid={async (rec) => { setReceipt(rec); await reload(); }}
                onReceipt={() => {
                  const latest = [...selected.payments].sort((a, b) => b.paid_at.localeCompare(a.paid_at))[0];
                  if (!latest) return;
                  setReceipt(receiptFromPayments(latest.receipt_no ? data.payments.filter((p) => p.receipt_no === latest.receipt_no) : [latest], rate));
                }} />
            ) : <Card className="p-6"><EmptyState title="Select a stall" message="Choose an invoice from the queue to collect payment." /></Card>}
          </div>
        )}
      </div>
      <ReceiptModal receipt={receipt} marketName={data.marketName} onClose={() => setReceipt(null)} />
    </Page>
  );
}

function Checkout({ inv, rate, monthName, marketName, phone, generating, onGenerate, onPaid, onReceipt }: {
  inv: Invoice; rate: number; monthName: string; marketName: string; phone: string | null;
  generating: boolean; onGenerate: () => void; onPaid: (rec: ReceiptData | null) => Promise<void>; onReceipt: () => void;
}) {
  const { t } = usePrefs();
  const { toast } = useToast();
  const [method, setMethod] = useState<Method>("aba_khqr");
  const [amount, setAmount] = useState(inv.due > 0 ? inv.due.toFixed(inv.currency === "KHR" ? 0 : 2) : "");
  const [tenderUsd, setTenderUsd] = useState("");
  const [tenderKhr, setTenderKhr] = useState("");
  const [phase, setPhase] = useState<"idle" | "scanning" | "saving">("idle");
  const [err, setErr] = useState("");

  const cur = inv.currency;
  const loc = inv.rental.stall_code ? stallLocation(inv.rental.stall_code) : null;
  const amountNum = Number(amount) || 0;
  const amountUsd = cur === "KHR" ? round2(amountNum / rate) : amountNum;
  const amountKhr = cur === "KHR" ? amountNum : usdToKhr(amountNum, rate);
  const usdNum = Number(tenderUsd) || 0;
  const khrNum = Number(tenderKhr) || 0;
  const hasTender = method === "cash" && (tenderUsd !== "" || tenderKhr !== "");
  const received = cur === "KHR" ? usdNum * rate + khrNum : round2(usdNum + khrNum / rate);
  const change = hasTender ? Math.max(round2(received - amountNum), 0) : 0;
  const short = hasTender ? Math.max(round2(amountNum - received), 0) : 0;
  const canPay = (inv.status === "unpaid" || inv.status === "partial") && amountNum > 0 && amountNum <= inv.due + 0.001 && short === 0;

  async function pay() {
    setErr("");
    const ids = inv.charges.filter((c) => Number(c.due_amount) > 0).map((c) => c.id);
    if (!ids.length) return;
    if (amountNum <= 0 || amountNum > inv.due + 0.001) { setErr(`Enter an amount between 0 and ${money(inv.due, cur)}.`); return; }
    if (method !== "cash") {
      setPhase("scanning");
      await new Promise((r) => setTimeout(r, 1200));
    }
    setPhase("saving");
    try {
      const reference = method === "cash" ? null : `${method === "aba_khqr" ? "ABA" : "ACL"}-${Date.now().toString(36).toUpperCase()}`;
      const res = await api<RentCollection>(`/api/v1/rentals/${inv.rental.id}/collect`, {
        method: "POST",
        body: JSON.stringify({ amount: amountNum, payment_method: method, reference, charge_ids: ids, note: `${inv.no} · ${monthName}`,
          ...(hasTender ? { tender_usd: usdNum, tender_khr: khrNum } : {}) }),
      });
      const rec = receiptFromPayments(res.payments, rate);
      if (rec) rec.change_due = Number(res.change_due);
      toast(`${t("Payment")} ${money(amountNum, cur)} · ${inv.rental.stall_code}`);
      await onPaid(rec);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not record payment"); }
    finally { setPhase("idle"); }
  }

  const methods: { key: Method; label: string; icon: ReactNode }[] = [
    { key: "aba_khqr", label: "ABA KHQR", icon: <QrCode size={18} /> },
    { key: "acleda_khqr", label: "ACLEDA KHQR", icon: <QrCode size={18} /> },
    { key: "cash", label: t("Cash (USD + KHR)"), icon: <Banknote size={18} /> },
  ];

  return (
    <Card className="p-6 md:p-7">
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-5">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-700">{t("Selected stall invoice")}</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{t("Stall")} {inv.rental.stall_code} — {inv.rental.vendor_name}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-slate-500">
            <span>{loc ? `${t(loc.entrance)} · ${loc.row}` : "—"}</span>
            {phone && <><span>•</span><span className="inline-flex items-center gap-1"><Phone size={13} className="text-red-500" />{phone}</span></>}
            <span>•</span><span className="font-mono text-xs">{inv.no}</span>
          </p>
        </div>
        <InvoiceStatusPill status={inv.status} large />
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-slate-50 px-6 py-5">
        <div>
          <p className="text-sm text-slate-500">{t("Billing calculation")}</p>
          <p className="mt-1 text-lg font-bold text-slate-900">{inv.billed ? inv.billedDays : inv.cycle.days} {t("billable days")} × {money(inv.rental.daily_rate, cur)}/{t("day")} ({monthName})</p>
          {inv.status === "partial" && <p className="mt-1 text-xs font-semibold text-amber-700">{t("Paid")} {money(inv.paid, cur)} · {t("Balance")} {money(inv.due, cur)}</p>}
          {inv.billed && !inv.fullyBilled && <p className="mt-1 text-xs font-semibold text-amber-700">{t("{n} of {m} lease days invoiced so far", { n: inv.billedDays, m: inv.cycle.days })} · <button onClick={onGenerate} disabled={generating} className="underline hover:text-amber-900">{t("Generate invoices")}</button></p>}
          {inv.billed && rateBreakdown(inv).length > 1 && <p className="mt-1 text-xs font-semibold text-sky-700">{t("Rate changed this cycle")}: {rateBreakdown(inv).map((g) => `${g.days} × ${money(g.amount, inv.currency)}`).join(" + ")} = {money(inv.amount, inv.currency)}</p>}
          {inv.cycle.prorated && <p className="mt-1 text-xs text-amber-700">{t("Prorated")}: {inv.cycle.billableStart} → {inv.cycle.billableEnd}</p>}
        </div>
        <div className="text-right">
          <p className="num text-3xl font-bold text-emerald-700">{money(inv.amount, cur)}</p>
          <p className="num text-sm font-semibold text-slate-500">{money(cur === "KHR" ? inv.amount : usdToKhr(inv.amount, rate), "KHR")}</p>
        </div>
      </div>

      {inv.status === "not_billed" ? (
        <div className="mt-6 rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-6 text-center">
          <p className="text-sm font-semibold text-amber-900">{t("This cycle has not been invoiced yet.")}</p>
          <p className="mt-1 text-xs text-amber-800">{t("Generate the month's invoices to start collecting rent.")}</p>
          <Btn className="mt-4" variant="primary" icon={<FileStack size={15} />} loading={generating} onClick={onGenerate}>Generate invoices</Btn>
        </div>
      ) : inv.status === "paid" ? (
        <div className="mt-6 rounded-2xl border border-emerald-200 bg-[#e8f5ef] p-6 text-center">
          <CheckCircle2 size={28} className="mx-auto text-emerald-600" />
          <p className="mt-2 text-sm font-bold text-emerald-900">{inv.fullyBilled ? t("Paid in full for {month}", { month: monthName }) : t("Paid to date. Remaining days of {month} are not invoiced yet.", { month: monthName })}</p>
          {inv.payments.length > 0 && <Btn className="mt-4" icon={<Printer size={15} />} onClick={onReceipt}>Receipt</Btn>}
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm font-bold text-slate-900">1. {t("Choose Payment Method")}</p>
            <label className="flex items-center gap-2 text-xs text-slate-500">{t("Amount")}
              <Input type="number" min="0" step={cur === "KHR" ? "100" : "0.01"} value={amount} onChange={(e) => setAmount(e.target.value)} className="w-28 py-1.5 text-right" />
              <button onClick={() => setAmount(inv.due.toFixed(cur === "KHR" ? 0 : 2))} className="rounded-lg bg-slate-100 px-2 py-1.5 font-semibold text-slate-600 hover:bg-emerald-50">{t("Full")}</button>
            </label>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {methods.map((m) => (
              <button key={m.key} onClick={() => setMethod(m.key)} className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-2xl border px-3 py-5 text-sm font-bold transition",
                method === m.key ? "border-emerald-500 bg-[#e8f5ef] text-emerald-800" : "border-[#e2e8f0] bg-white text-slate-700 hover:border-emerald-200",
              )}>{m.icon}{m.label}</button>
            ))}
          </div>

          {err && <div className="mt-4"><ErrorBanner message={err} /></div>}

          {method === "cash" ? (
            <div className="mt-5 rounded-2xl border-2 border-dashed border-emerald-300 p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">{t("Tendered USD")}<Input className="mt-1.5" type="number" min="0" step="0.01" placeholder="0.00" value={tenderUsd} onChange={(e) => setTenderUsd(e.target.value)} /></label>
                <label className="block text-xs font-semibold text-slate-700">{t("Tendered KHR")}<Input className="mt-1.5" type="number" min="0" step="100" placeholder="0" value={tenderKhr} onChange={(e) => setTenderKhr(e.target.value)} /></label>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Quick onClick={() => { setTenderUsd(amountUsd.toFixed(2)); setTenderKhr(""); }}>{money(amountUsd)}</Quick>
                <Quick onClick={() => { setTenderUsd(""); setTenderKhr(String(amountKhr)); }}>{money(amountKhr, "KHR")}</Quick>
                {[50, 100, 200].filter((n) => n >= amountUsd).slice(0, 2).map((n) => <Quick key={n} onClick={() => { setTenderUsd(String(n)); setTenderKhr(""); }}>${n}</Quick>)}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                <div className="text-sm">
                  {hasTender ? (short > 0
                    ? <p className="font-semibold text-red-600">{t("Short by")} {money(short, cur)}</p>
                    : <p className="font-semibold text-emerald-700">{t("Change due")} {money(change, cur)}{cur === "USD" && change > 0 ? ` · ${money(usdToKhr(change, rate), "KHR")}` : ""}</p>)
                    : <p className="text-slate-500">{t("Amount")}: <b className="num text-slate-900">{money(amountNum, cur)}</b> · {money(amountKhr, "KHR")}</p>}
                </div>
                <Btn variant="primary" icon={<Banknote size={16} />} loading={phase === "saving"} disabled={!canPay} onClick={pay}>Confirm cash payment</Btn>
              </div>
            </div>
          ) : (
            <KhqrPanel method={method} marketName={marketName} stallCode={inv.rental.stall_code || ""} usd={amountUsd} khr={amountKhr}
              phase={phase} disabled={!canPay} onConfirm={pay} />
          )}
        </>
      )}
    </Card>
  );
}

function KhqrPanel({ method, marketName, stallCode, usd, khr, phase, disabled, onConfirm }: {
  method: Method; marketName: string; stallCode: string; usd: number; khr: number; phase: string; disabled: boolean; onConfirm: () => void;
}) {
  const { t } = usePrefs();
  const bank = method === "aba_khqr" ? "ABA" : "ACLEDA";
  const cells = useMemo(() => qrPattern(`${bank}|${stallCode}|${usd.toFixed(2)}`), [bank, stallCode, usd]);
  return (
    <div className="mt-5 flex flex-wrap items-center gap-5 rounded-2xl border-2 border-dashed border-emerald-300 p-5">
      <div className="grid h-28 w-28 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white shadow-sm">
        {phase === "scanning" ? <Loader2 size={28} className="animate-spin text-emerald-600" /> : (
          <svg viewBox="0 0 25 25" className="h-24 w-24" shapeRendering="crispEdges" aria-label={t("Scan to pay")}>
            <rect width="25" height="25" fill="#fff" />
            {cells.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#0f172a" />)}
            <rect x="10" y="10" width="5" height="5" rx="1" fill="#e21a1a" />
          </svg>
        )}
      </div>
      <div className="min-w-[180px] flex-1">
        <span className="inline-block rounded-md bg-[#e21a1a] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">{bank} KHQR</span>
        <p className="mt-1.5 text-base font-bold uppercase text-slate-900">{marketName}</p>
        <p className="text-sm text-slate-500">{t("Amount")}: <b className="num text-slate-800">{money(usd)}</b> {t("or")} <b className="num text-slate-800">{money(khr, "KHR")}</b></p>
        <p className={cn("mt-1 text-xs font-semibold", phase === "scanning" ? "text-amber-600" : "text-emerald-700")}>
          {phase === "scanning" ? t("Waiting for bank confirmation…") : t("Ready for vendor mobile banking scan")}
        </p>
        <p className="mt-1 text-[10px] text-slate-400">{t("Preview only: the QR is not a live bank code. Confirm the transfer in your banking app first.")}</p>
      </div>
      <Btn variant="primary" className="px-5 py-3" loading={phase !== "idle"} disabled={disabled} onClick={onConfirm}>{t("Simulate Scan & Confirm")}</Btn>
    </div>
  );
}

function Quick({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-emerald-100 hover:text-emerald-800">{children}</button>;
}
