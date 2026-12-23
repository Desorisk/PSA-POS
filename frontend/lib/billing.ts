import { daysInMonth, round2, todayISO } from "./api";
import type { RentCharge, RentPayment, Rental, Stall } from "./types";

/** A billing cycle is one calendar month, written "YYYY-MM". */
export interface Cycle {
  key: string;
  year: number;
  month: number;
  start: string;
  end: string;
  days: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function cycleOf(key: string): Cycle {
  const [y, m] = key.split("-").map(Number);
  const year = y || new Date().getFullYear();
  const month = m >= 1 && m <= 12 ? m : new Date().getMonth() + 1;
  const days = daysInMonth(year, month);
  return { key: `${year}-${pad(month)}`, year, month, start: `${year}-${pad(month)}-01`, end: `${year}-${pad(month)}-${pad(days)}`, days };
}

export function currentCycleKey(): string {
  return todayISO().slice(0, 7);
}

export function shiftCycle(key: string, delta: number): string {
  const c = cycleOf(key);
  const d = new Date(c.year, c.month - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function cycleLabel(key: string, locale = "en-US"): string {
  const c = cycleOf(key);
  return new Date(c.year, c.month - 1, 1).toLocaleDateString(locale, { month: "short", year: "numeric" });
}

/** Read `?month=YYYY-MM` from a router query, falling back to the current month. */
export function cycleFromQuery(value: unknown): string {
  return typeof value === "string" && /^\d{4}-\d{2}$/.test(value) ? cycleOf(value).key : currentCycleKey();
}

function daysBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00Z`).getTime();
  const b = new Date(`${to}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86_400_000) + 1;
}

export function leaseId(r: Pick<Rental, "id" | "start_date">): string {
  return `LSE-${r.start_date.slice(0, 4)}-${100 + r.id}`;
}

export function invoiceNo(rentalId: number, cycle: Cycle): string {
  return `INV-${cycle.year}${pad(cycle.month)}-${300 + rentalId}`;
}

/** What a lease bills in a cycle: the overlap of the lease period with the month. */
export interface LeaseCycle {
  billableStart: string;
  billableEnd: string;
  days: number;
  prorated: boolean;
  total: number;
}

export function leaseCycle(r: Pick<Rental, "start_date" | "end_date" | "daily_rate">, cycle: Cycle): LeaseCycle | null {
  const start = r.start_date > cycle.start ? r.start_date : cycle.start;
  const end = r.end_date && r.end_date < cycle.end ? r.end_date : cycle.end;
  if (start > end) return null;
  const days = daysBetween(start, end);
  return { billableStart: start, billableEnd: end, days, prorated: days < cycle.days, total: round2(days * Number(r.daily_rate)) };
}

export type InvoiceStatus = "paid" | "partial" | "unpaid" | "not_billed";

export interface Invoice {
  no: string;
  rental: Rental;
  stall: Stall | null;
  cycle: LeaseCycle;
  currency: string;
  /** Charges generated for this lease inside the cycle. */
  charges: RentCharge[];
  billed: boolean;
  /** Days with a generated charge, and whether every lease day in the cycle has one. */
  billedDays: number;
  fullyBilled: boolean;
  amount: number;
  paid: number;
  due: number;
  /** Portion of `due` dated today or earlier. */
  dueNow: number;
  status: InvoiceStatus;
  overdue: boolean;
  payments: RentPayment[];
}

/**
 * One invoice per lease per month. The amount is the sum of generated daily charges; before the
 * month has been billed the projected lease total is shown and the invoice is "not billed".
 */
export function buildInvoices(rentals: Rental[], charges: RentCharge[], payments: RentPayment[], stalls: Stall[], cycle: Cycle): Invoice[] {
  const today = todayISO();
  const byRental = new Map<number, RentCharge[]>();
  for (const c of charges) {
    if (c.charge_date < cycle.start || c.charge_date > cycle.end) continue;
    const list = byRental.get(c.rental_id) || [];
    list.push(c);
    byRental.set(c.rental_id, list);
  }
  const chargeIds = new Set(charges.map((c) => c.id));
  const stallById = new Map(stalls.map((s) => [s.id, s]));

  const invoices: Invoice[] = [];
  for (const r of rentals) {
    const lc = leaseCycle(r, cycle);
    const rows = (byRental.get(r.id) || []).sort((a, b) => a.charge_date.localeCompare(b.charge_date));
    if (!lc && !rows.length) continue;
    const billed = rows.length > 0;
    const amount = billed ? round2(rows.reduce((s, c) => s + Number(c.amount), 0)) : lc?.total ?? 0;
    const paid = round2(rows.reduce((s, c) => s + Number(c.paid_amount), 0));
    const due = round2(rows.reduce((s, c) => s + Number(c.due_amount), 0));
    const dueNow = round2(rows.filter((c) => c.charge_date <= today).reduce((s, c) => s + Number(c.due_amount), 0));
    const status: InvoiceStatus = !billed ? "not_billed" : due <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid";
    const ids = new Set(rows.map((c) => c.id));
    const invoicePayments = payments.filter((p) => p.rental_id === r.id && (
      p.charge_id != null ? ids.has(p.charge_id) || (!chargeIds.has(p.charge_id) && inCycle(p.charge_date, cycle))
        : inCycle(p.charge_date, cycle)));
    invoices.push({
      no: invoiceNo(r.id, cycle),
      rental: r,
      stall: stallById.get(r.stall_id) || null,
      cycle: lc || { billableStart: rows[0].charge_date, billableEnd: rows[rows.length - 1].charge_date, days: rows.length, prorated: rows.length < cycle.days, total: amount },
      currency: r.currency,
      charges: rows,
      billed,
      billedDays: rows.length,
      fullyBilled: billed && rows.length >= (lc?.days ?? rows.length),
      amount,
      paid,
      due,
      dueNow,
      status,
      overdue: rows.some((c) => c.charge_date < today && Number(c.due_amount) > 0),
      payments: invoicePayments,
    });
  }
  return invoices.sort((a, b) => (a.rental.stall_code || "").localeCompare(b.rental.stall_code || ""));
}

function inCycle(date: string | null, cycle: Cycle): boolean {
  return !!date && date >= cycle.start && date <= cycle.end;
}

/** Days grouped by charged amount, e.g. [{amount: 5, days: 10}, {amount: 3, days: 2}] after a rate change. */
export function rateBreakdown(inv: Invoice): { amount: number; days: number }[] {
  const m = new Map<number, number>();
  for (const c of inv.charges) m.set(Number(c.amount), (m.get(Number(c.amount)) || 0) + 1);
  return Array.from(m.entries()).map(([amount, days]) => ({ amount, days })).sort((a, b) => b.days - a.days);
}

/** Convert an amount in `currency` to USD at the KHR rate. */
export function toUsd(amount: number, currency: string, rate: number): number {
  return currency.toUpperCase() === "KHR" ? round2(amount / rate) : amount;
}
