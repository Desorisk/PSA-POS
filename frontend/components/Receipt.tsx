"use client";

import { useEffect } from "react";
import { Printer, Store } from "lucide-react";
import { fmtDate, methodLabel, money, usdToKhr } from "../lib/api";
import { useT } from "../lib/preferences";
import { stallLocation } from "../lib/stallLayout";
import type { RentPayment } from "../lib/types";
import { Btn, Modal } from "./ui";

export interface ReceiptData {
  receipt_no: string;
  paid_at: string;
  stall_code: string | null;
  vendor_name: string | null;
  period_from: string | null;
  period_to: string | null;
  charges_count: number;
  amount: number;
  currency: string;
  tender_usd: number | null;
  tender_khr: number | null;
  exchange_rate: number;
  change_due: number;
  method: string;
  cashier: string | null;
  reference: string | null;
  note: string | null;
}

/** Build one receipt from the payment rows that share a receipt number. */
export function receiptFromPayments(payments: RentPayment[], fallbackRate: number): ReceiptData | null {
  if (!payments.length) return null;
  const sorted = [...payments].sort((a, b) => (a.charge_date || "").localeCompare(b.charge_date || ""));
  const first = sorted[0];
  const withTender = sorted.find((p) => p.tender_usd !== null || p.tender_khr !== null);
  const amount = sorted.reduce((sum, p) => sum + Number(p.amount), 0);
  const rate = Number(withTender?.exchange_rate || fallbackRate);
  const tenderUsd = withTender?.tender_usd != null ? Number(withTender.tender_usd) : null;
  const tenderKhr = withTender?.tender_khr != null ? Number(withTender.tender_khr) : null;
  let change = 0;
  if (tenderUsd !== null || tenderKhr !== null) {
    const received = first.currency === "KHR"
      ? (tenderUsd || 0) * rate + (tenderKhr || 0)
      : (tenderUsd || 0) + (tenderKhr || 0) / rate;
    change = Math.max(received - amount, 0);
  }
  const dates = sorted.map((p) => p.charge_date).filter(Boolean) as string[];
  return {
    receipt_no: first.receipt_no || `#${first.id}`,
    paid_at: first.paid_at,
    stall_code: first.stall_code,
    vendor_name: first.vendor_name,
    period_from: dates[0] || null,
    period_to: dates[dates.length - 1] || null,
    charges_count: sorted.length,
    amount,
    currency: first.currency,
    tender_usd: tenderUsd,
    tender_khr: tenderKhr,
    exchange_rate: rate,
    change_due: change,
    method: first.payment_method,
    cashier: first.received_by_username || first.received_by,
    reference: first.reference,
    note: first.note,
  };
}

export function printReceipt() {
  const done = () => document.body.classList.remove("print-receipt");
  document.body.classList.add("print-receipt");
  window.addEventListener("afterprint", done, { once: true });
  window.print();
  // Some browsers return from print() before afterprint fires; clean up regardless.
  setTimeout(done, 1500);
}

export function ReceiptModal({ receipt, marketName = "PSA Market", onClose, autoPrint = false }: {
  receipt: ReceiptData | null; marketName?: string; onClose: () => void; autoPrint?: boolean;
}) {
  const t = useT();
  useEffect(() => {
    if (receipt && autoPrint) {
      const id = setTimeout(printReceipt, 350);
      return () => clearTimeout(id);
    }
  }, [receipt, autoPrint]);

  const loc = receipt?.stall_code ? stallLocation(receipt.stall_code) : null;
  const khrEquivalent = receipt ? (receipt.currency === "KHR" ? receipt.amount : usdToKhr(receipt.amount, receipt.exchange_rate)) : 0;
  const usdEquivalent = receipt ? (receipt.currency === "KHR" ? receipt.amount / receipt.exchange_rate : receipt.amount) : 0;

  return (
    <Modal open={!!receipt} onClose={onClose} title="Rent Receipt" subtitle={receipt?.receipt_no} size="sm"
      footer={<>
        <Btn onClick={onClose}>Close</Btn>
        <Btn variant="primary" icon={<Printer size={15} />} onClick={printReceipt}>Print receipt</Btn>
      </>}>
      {receipt && (
        <div className="receipt-print mx-auto max-w-[340px] rounded-xl border border-dashed border-slate-300 bg-white p-5 font-mono text-[12px] leading-relaxed text-slate-800">
          <div className="text-center">
            <div className="mx-auto mb-1 grid h-9 w-9 place-items-center rounded-lg bg-[#e8f5ef] text-emerald-700"><Store size={18} /></div>
            <p className="font-sans text-sm font-bold text-slate-900">{marketName}</p>
            <p className="font-sans text-[11px] text-slate-500">{t("Rent Receipt")}</p>
          </div>
          <Divider />
          <Row label={t("Receipt No.")} value={receipt.receipt_no} />
          <Row label={t("Date")} value={new Date(receipt.paid_at.endsWith("Z") ? receipt.paid_at : `${receipt.paid_at}Z`).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} />
          <Row label={t("Stall")} value={receipt.stall_code || "—"} />
          {loc && <Row label={`${t("Entrance")} / ${t("Row")}`} value={`${t(loc.entrance)} · ${loc.row}`} />}
          <Row label={t("Vendor")} value={receipt.vendor_name || "—"} />
          <Row label={t("Billing period")} value={receipt.period_from
            ? (receipt.period_from === receipt.period_to ? fmtDate(receipt.period_from) : `${fmtDate(receipt.period_from)} – ${fmtDate(receipt.period_to)}`)
            : "—"} />
          <Row label={t("Charges")} value={String(receipt.charges_count)} />
          <Divider />
          <Row label={t("Amount paid")} value={money(receipt.amount, receipt.currency)} strong />
          <Row label="USD" value={money(usdEquivalent, "USD")} />
          <Row label="KHR" value={money(khrEquivalent, "KHR")} />
          <Row label={t("Exchange rate")} value={`1 USD = ${money(receipt.exchange_rate, "KHR")}`} />
          {(receipt.tender_usd !== null || receipt.tender_khr !== null) && <>
            <Divider />
            <Row label={t("Tendered USD")} value={money(receipt.tender_usd || 0, "USD")} />
            <Row label={t("Tendered KHR")} value={money(receipt.tender_khr || 0, "KHR")} />
            <Row label={t("Change due")} value={`${money(receipt.change_due, receipt.currency)}${receipt.currency === "USD" && receipt.change_due > 0 ? ` (${money(usdToKhr(receipt.change_due, receipt.exchange_rate), "KHR")})` : ""}`} />
          </>}
          <Divider />
          <Row label={t("Payment method")} value={methodLabel(receipt.method)} />
          {receipt.reference && <Row label={t("Reference")} value={receipt.reference} />}
          {receipt.note && <Row label="Note" value={receipt.note} />}
          <Row label={t("Cashier")} value={receipt.cashier || "—"} />
          <Divider />
          <p className="text-center font-sans text-[11px] text-slate-500">{t("Thank you for your payment.")}</p>
        </div>
      )}
    </Modal>
  );
}

function Divider() {
  return <div className="my-2.5 border-t border-dashed border-slate-300" />;
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-slate-500">{label}</span>
      <span className={strong ? "text-right text-sm font-bold text-slate-900" : "text-right font-semibold text-slate-800"}>{value}</span>
    </div>
  );
}
