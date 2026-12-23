"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/router";
import { AlertTriangle, CheckCircle2, Download, FileStack, Printer, ReceiptText, Wallet } from "lucide-react";
import { api, downloadCSV, fmtDate, fmtDateTime, methodLabel, money, round2, usdToKhr } from "../lib/api";
import { rateBreakdown, toUsd } from "../lib/billing";
import type { Invoice } from "../lib/billing";
import { useT } from "../lib/preferences";
import type { MonthlyChargesResult, RentPayment } from "../lib/types";
import { Page } from "../components/AppShell";
import { CycleSelect, InvoiceStatusPill, useBilling, useCycle } from "../components/Billing";
import { ReceiptModal, receiptFromPayments } from "../components/Receipt";
import type { ReceiptData } from "../components/Receipt";
import {
  Btn, Card, EmptyState, ErrorBanner, LoadingBlock, Modal, PageIntro, SearchInput, StatCard, TableWrap, Tabs, Td, Th, useToast,
} from "../components/ui";

export default function InvoicesPage() {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [cycleKey, setCycleKey] = useCycle();
  const data = useBilling(cycleKey);
  const { cycle, invoices, rate, loading, error, reload } = data;
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [generating, setGenerating] = useState(false);
  const [detail, setDetail] = useState<Invoice | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  const rows = useMemo(() => invoices.filter((inv) => {
    if (filter === "due" ? !(inv.status === "unpaid" || inv.status === "partial") : filter !== "all" && inv.status !== filter) return false;
    const needle = q.trim().toLowerCase();
    return !needle || [inv.no, inv.rental.stall_code, inv.rental.vendor_name].some((v) => v && v.toLowerCase().includes(needle));
  }), [invoices, filter, q]);

  const usd = (inv: Invoice, v: number) => toUsd(v, inv.currency, rate);
  const billed = invoices.filter((i) => i.billed);
  const totalInvoiced = round2(billed.reduce((s, i) => s + usd(i, i.amount), 0));
  const totalPaid = round2(billed.reduce((s, i) => s + usd(i, i.paid), 0));
  const totalDue = round2(billed.reduce((s, i) => s + usd(i, i.due), 0));
  const unbilled = invoices.length - billed.length;
  const incomplete = invoices.filter((i) => !i.fullyBilled).length;
  const count = (s: string) => invoices.filter((i) => s === "due" ? i.status === "unpaid" || i.status === "partial" : i.status === s).length;

  async function generate() {
    setGenerating(true);
    try {
      const res = await api<MonthlyChargesResult>(`/api/v1/rentals/generate-monthly-charges?year=${cycle.year}&month=${cycle.month}`, { method: "POST" });
      toast(res.created ? `Generated ${res.created} daily charge(s) across ${res.active_rentals_checked} lease(s) for ${cycle.key}.` : `Invoices for ${cycle.key} are already up to date.`);
      await reload();
    } catch (err) { toast(err instanceof Error ? err.message : "Could not generate invoices", "error"); }
    finally { setGenerating(false); }
  }

  function openReceipt(payments: RentPayment[]) {
    if (!payments.length) return;
    const latest = [...payments].sort((a, b) => b.paid_at.localeCompare(a.paid_at))[0];
    const group = latest.receipt_no ? data.payments.filter((p) => p.receipt_no === latest.receipt_no) : [latest];
    setReceipt(receiptFromPayments(group, rate));
  }

  const payNow = (inv: Invoice) => router.push({ pathname: "/pos", query: { month: cycleKey, rental: inv.rental.id } });

  return (
    <Page title="Invoices & Rent" subtitle="Monthly rent invoices per lease, in USD and KHR">
      <div className="space-y-6">
        <PageIntro eyebrow="Billing" title="Invoices & Rent"
          description={`One invoice per lease for the cycle · 1 USD = ${money(rate, "KHR")}`}
          actions={<>
            <CycleSelect value={cycleKey} onChange={setCycleKey} dailyRate={data.dailyRate} />
            <Btn icon={<Download size={15} />} disabled={!invoices.length} onClick={() => downloadCSV(`psa-invoices-${cycle.key}.csv`,
              ["invoice_no", "stall", "vendor", "days", "amount", "paid", "due", "currency", "amount_khr", "status"],
              invoices.map((i) => ({ invoice_no: i.no, stall: i.rental.stall_code, vendor: i.rental.vendor_name, days: i.cycle.days, amount: i.amount.toFixed(2), paid: i.paid.toFixed(2), due: i.due.toFixed(2), currency: i.currency, amount_khr: i.currency === "KHR" ? i.amount : usdToKhr(i.amount, rate), status: i.status })))}>Export CSV</Btn>
            <Btn variant="primary" icon={<FileStack size={15} />} loading={generating} onClick={generate}>Generate invoices</Btn>
          </>} />

        {error && <ErrorBanner message={error} onRetry={reload} />}
        {!loading && incomplete > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="flex items-center gap-2"><AlertTriangle size={16} />{t("{n} lease(s) are not fully billed for this cycle yet. Generate invoices to bill every lease day.", { n: incomplete })}</span>
            <Btn size="sm" variant="secondary" loading={generating} onClick={generate}>Generate now</Btn>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Invoiced" value={money(totalInvoiced)} note={`${billed.length} ${t("invoices")}`} icon={<ReceiptText size={17} />} tone="emerald" />
          <StatCard label="Collected" value={money(totalPaid)} note={money(usdToKhr(totalPaid, rate), "KHR")} icon={<CheckCircle2 size={17} />} tone="sky" />
          <StatCard label="Outstanding" value={money(totalDue)} note={`${count("due")} ${t("invoices")} ${t("Unpaid").toLowerCase()}`} icon={<Wallet size={17} />} tone="amber" />
          <StatCard label="Collection rate" value={`${totalInvoiced ? Math.round(totalPaid / totalInvoiced * 100) : 0}%`} note={`${count("paid")} / ${billed.length} ${t("Paid").toLowerCase()}`} icon={<CheckCircle2 size={17} />} tone="violet"
            footer={<div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${totalInvoiced ? Math.min(totalPaid / totalInvoiced * 100, 100) : 0}%` }} /></div>} />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Tabs active={filter} onChange={setFilter} tabs={[
            { key: "all", label: "All", count: invoices.length },
            { key: "due", label: "Unpaid", count: count("due") },
            { key: "paid", label: "Paid", count: count("paid") },
            { key: "not_billed", label: "Not billed", count: unbilled },
          ]} />
          <SearchInput value={q} onChange={setQ} placeholder="Search invoice, stall or vendor…" className="ml-auto w-full sm:max-w-xs" />
        </div>

        <Card>
          {loading ? <LoadingBlock /> : rows.length === 0 ? (
            <div className="p-5"><EmptyState icon={<ReceiptText size={20} />} title="No invoices" message="Leases active in this cycle appear here. Use Generate invoices to bill the month." /></div>
          ) : (
            <TableWrap>
              <thead><tr><Th>Invoice #</Th><Th>Stall</Th><Th>Vendor</Th><Th>Amount (USD)</Th><Th>Amount (KHR)</Th><Th>Status</Th><Th className="text-right">Action</Th></tr></thead>
              <tbody>
                {rows.map((inv) => {
                  const amountUsd = usd(inv, inv.amount);
                  const amountKhr = inv.currency === "KHR" ? inv.amount : usdToKhr(inv.amount, rate);
                  return (
                    <tr key={inv.rental.id} className="hover:bg-slate-50/60">
                      <Td><button onClick={() => setDetail(inv)} className="font-mono text-xs font-bold text-slate-900 hover:text-emerald-700 hover:underline">{inv.no}</button></Td>
                      <Td className="font-semibold text-slate-900">{inv.rental.stall_code}</Td>
                      <Td>{inv.rental.vendor_name}{(inv.cycle.prorated || (inv.billed && !inv.fullyBilled)) && <span className="ml-2 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800" title={t("Billed days / lease days in cycle")}>{inv.billed && !inv.fullyBilled ? `${inv.billedDays}/${inv.cycle.days}d` : `${inv.cycle.days}d`}</span>}</Td>
                      <Td className="num font-bold text-slate-900">{money(amountUsd)}
                        {inv.status === "partial" && <span className="block text-[10px] font-semibold text-amber-700">{t("Due")} {money(usd(inv, inv.due))}</span>}</Td>
                      <Td className="num text-slate-500">{money(amountKhr, "KHR")}</Td>
                      <Td><InvoiceStatusPill status={inv.status} />{inv.overdue && <span className="ml-1.5 text-[10px] font-semibold text-red-600">{t("overdue")}</span>}</Td>
                      <Td className="text-right">
                        <div className="flex justify-end gap-1.5">
                          {inv.payments.length > 0 && (inv.status === "paid" || inv.status === "partial") && (
                            <button onClick={() => openReceipt(inv.payments)} className="rounded-lg bg-[#e8f5ef] px-3.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100">{t("Receipt")}</button>
                          )}
                          {(inv.status === "unpaid" || inv.status === "partial") && (
                            <button onClick={() => payNow(inv)} className="rounded-lg bg-[#0f7a55] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#0c6646]">{t("Pay Now")}</button>
                          )}
                          {inv.status === "not_billed" && <span className="text-xs text-slate-400">{t("Projected")}</span>}
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>

      <InvoiceDetail invoice={detail} rate={rate} onClose={() => setDetail(null)} onPay={(inv) => { setDetail(null); payNow(inv); }}
        onReceipt={(p) => { setDetail(null); openReceipt([p]); }} />
      <ReceiptModal receipt={receipt} marketName={data.marketName} onClose={() => setReceipt(null)} />
    </Page>
  );
}

function InvoiceDetail({ invoice: inv, rate, onClose, onPay, onReceipt }: {
  invoice: Invoice | null; rate: number; onClose: () => void; onPay: (inv: Invoice) => void; onReceipt: (p: RentPayment) => void;
}) {
  const t = useT();
  const receipts = useMemo(() => {
    const map = new Map<string, RentPayment[]>();
    for (const p of inv?.payments || []) {
      const key = p.receipt_no || `#${p.id}`;
      map.set(key, [...(map.get(key) || []), p]);
    }
    return Array.from(map.entries());
  }, [inv]);
  if (!inv) return null;
  const rateStr = money(inv.rental.daily_rate, inv.currency);
  return (
    <Modal open onClose={onClose} title={`${t("Invoice")} ${inv.no}`} subtitle={`${inv.rental.stall_code} · ${inv.rental.vendor_name}`} size="lg"
      footer={<>
        <Btn onClick={onClose}>Close</Btn>
        {(inv.status === "unpaid" || inv.status === "partial") && <Btn variant="primary" onClick={() => onPay(inv)}>Pay Now</Btn>}
      </>}>
      <div className="space-y-4 text-sm">
        <div className="flex items-start justify-between gap-4 rounded-xl bg-slate-50 p-4">
          <div>
            <p className="text-xs text-slate-500">{t("Billing calculation")}</p>
            <p className="mt-0.5 font-semibold text-slate-900">{inv.billed ? inv.billedDays : inv.cycle.days} {t("billable days")} × {rateStr}/{t("day")}</p>
            {inv.billed && !inv.fullyBilled && <p className="text-xs font-semibold text-amber-700">{t("{n} of {m} lease days invoiced so far", { n: inv.billedDays, m: inv.cycle.days })}</p>}
            <p className="text-xs text-slate-500">{fmtDate(inv.cycle.billableStart)} – {fmtDate(inv.cycle.billableEnd)}</p>
            {inv.billed && rateBreakdown(inv).length > 1 && <p className="mt-1 text-xs font-semibold text-sky-700">{t("Rate changed this cycle")}: {rateBreakdown(inv).map((g) => `${g.days} × ${money(g.amount, inv.currency)}`).join(" + ")} = {money(inv.amount, inv.currency)}</p>}
          </div>
          <div className="text-right">
            <p className="num text-2xl font-bold text-emerald-700">{money(inv.amount, inv.currency)}</p>
            <p className="num text-xs text-slate-500">{money(inv.currency === "KHR" ? inv.amount : usdToKhr(inv.amount, rate), "KHR")}</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center text-xs">
          <div className="rounded-xl border border-slate-100 p-3"><p className="text-slate-400">{t("Charges")}</p><p className="num mt-0.5 font-bold text-slate-900">{inv.charges.length}</p></div>
          <div className="rounded-xl border border-slate-100 p-3"><p className="text-slate-400">{t("Paid")}</p><p className="num mt-0.5 font-bold text-emerald-700">{money(inv.paid, inv.currency)}</p></div>
          <div className="rounded-xl border border-slate-100 p-3"><p className="text-slate-400">{t("Due")}</p><p className="num mt-0.5 font-bold text-amber-700">{money(inv.due, inv.currency)}</p></div>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-700">{t("Payments")}</p>
          {receipts.length === 0 ? <p className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500">{t("No payments recorded")}</p> : (
            <ul className="divide-y divide-slate-50 rounded-xl border border-[#e2e8f0]">
              {receipts.map(([no, ps]) => (
                <li key={no} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                  <span><span className="font-mono font-semibold text-slate-800">{no}</span><span className="ml-2 text-slate-500">{fmtDateTime(ps[0].paid_at)} · {methodLabel(ps[0].payment_method)}</span></span>
                  <span className="flex items-center gap-2"><span className="num font-bold text-emerald-700">{money(ps.reduce((s, p) => s + Number(p.amount), 0), ps[0].currency)}</span>
                    <Btn size="sm" variant="ghost" icon={<Printer size={13} />} onClick={() => onReceipt(ps[0])}>Receipt</Btn></span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
