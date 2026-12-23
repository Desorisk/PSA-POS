"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import { CalendarDays, ChevronDown, Check } from "lucide-react";
import { api, money } from "../lib/api";
import { buildInvoices, cycleFromQuery, cycleLabel, cycleOf, shiftCycle } from "../lib/billing";
import type { Cycle, Invoice } from "../lib/billing";
import { usePrefs } from "../lib/preferences";
import type { RentCharge, RentPayment, Rental, Setting, Stall, Vendor } from "../lib/types";
import { cn } from "./ui";

/** Selected billing month, kept in `?month=YYYY-MM` so it follows the user between pages. */
export function useCycle(): [string, (key: string) => void] {
  const router = useRouter();
  const key = cycleFromQuery(router.query.month);
  const setKey = useCallback((next: string) => {
    router.replace({ pathname: router.pathname, query: { ...router.query, month: next } }, undefined, { shallow: true });
  }, [router]);
  return [key, setKey];
}

export interface BillingData {
  cycle: Cycle;
  rentals: Rental[];
  charges: RentCharge[];
  payments: RentPayment[];
  stalls: Stall[];
  vendors: Vendor[];
  settings: Setting[];
  invoices: Invoice[];
  rate: number;
  dailyRate: number;
  marketName: string;
  setting: (key: string, fallback: string) => string;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
}

export function useBilling(cycleKey: string, opts: { vendors?: boolean } = {}): BillingData {
  const cycle = useMemo(() => cycleOf(cycleKey), [cycleKey]);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [charges, setCharges] = useState<RentCharge[]>([]);
  const [payments, setPayments] = useState<RentPayment[]>([]);
  const [stalls, setStalls] = useState<Stall[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [settings, setSettings] = useState<Setting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const wantVendors = !!opts.vendors;

  const reload = useCallback(async () => {
    try {
      setError("");
      const [r, c, p, s, st, v] = await Promise.all([
        api<Rental[]>("/api/v1/rentals"),
        api<RentCharge[]>(`/api/v1/rent-charges?date_from=${cycle.start}&date_to=${cycle.end}&limit=20000`),
        api<RentPayment[]>(`/api/v1/rent-payments?charge_from=${cycle.start}&charge_to=${cycle.end}&limit=20000`),
        api<Stall[]>("/api/v1/stalls?limit=1000"),
        api<Setting[]>("/api/v1/settings"),
        wantVendors ? api<Vendor[]>("/api/v1/vendors") : Promise.resolve([] as Vendor[]),
      ]);
      setRentals(r); setCharges(c); setPayments(p); setStalls(s); setSettings(st); setVendors(v);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load billing data"); }
    finally { setLoading(false); }
  }, [cycle.start, cycle.end, wantVendors]);

  useEffect(() => { setLoading(true); reload(); }, [reload]);

  const setting = useCallback((key: string, fallback: string) => settings.find((s) => s.setting_key === key)?.setting_value || fallback, [settings]);
  const invoices = useMemo(() => buildInvoices(rentals, charges, payments, stalls, cycle), [rentals, charges, payments, stalls, cycle]);

  return {
    cycle, rentals, charges, payments, stalls, vendors, settings, invoices,
    rate: Number(setting("exchange_rate_khr", "4100")) || 4100,
    dailyRate: Number(setting("daily_rent_usd", "5.00")) || 5,
    marketName: setting("market_name", "PSA Market"),
    setting, loading, error, reload,
  };
}

/** "Dec 2026 (31d · $155)" month switcher. */
export function CycleSelect({ value, onChange, dailyRate }: { value: string; onChange: (key: string) => void; dailyRate: number }) {
  const { lang } = usePrefs();
  const locale = lang === "km" ? "km-KH" : "en-US";
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const label = (key: string) => {
    const c = cycleOf(key);
    return `${cycleLabel(key, locale)} (${c.days}d · ${money(c.days * dailyRate).replace(/\.00$/, "")})`;
  };
  const options = Array.from({ length: 12 }, (_, i) => shiftCycle(value, 3 - i));

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-2.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 shadow-sm hover:border-emerald-300">
        <CalendarDays size={16} className="text-emerald-700" />
        <span className="num">{label(value)}</span>
        <ChevronDown size={15} className="text-slate-400" />
      </button>
      {open && (
        <ul className="absolute right-0 z-40 mt-2 max-h-80 w-64 overflow-y-auto rounded-xl border border-[#e2e8f0] bg-white py-1 shadow-2xl">
          {options.map((k) => (
            <li key={k}>
              <button type="button" onClick={() => { onChange(k); setOpen(false); }} className={cn(
                "flex w-full items-center justify-between px-3.5 py-2 text-left text-xs hover:bg-slate-50",
                k === value ? "font-bold text-emerald-800" : "text-slate-700",
              )}>
                <span className="num">{label(k)}</span>
                {k === value && <Check size={14} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** PAID / UNPAID / PARTIAL / NOT BILLED pill used by the invoice and POS screens. */
export function InvoiceStatusPill({ status, large = false }: { status: Invoice["status"]; large?: boolean }) {
  const { t } = usePrefs();
  const map = {
    paid: { label: "Paid", cls: "bg-emerald-50 text-emerald-700" },
    partial: { label: "Partial", cls: "bg-amber-50 text-amber-800" },
    unpaid: { label: "Unpaid", cls: "bg-red-50 text-red-600" },
    not_billed: { label: "Not billed", cls: "bg-slate-100 text-slate-500" },
  }[status];
  return <span className={cn("inline-flex items-center rounded-full font-bold uppercase tracking-wide", large ? "px-3 py-1 text-xs" : "px-2.5 py-0.5 text-[10px]", map.cls)}>{t(map.label)}</span>;
}
