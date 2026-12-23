"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import { ReceiptText, Plus, Coins, CheckCircle2, StopCircle, CreditCard, CalendarDays, Wallet, CalendarRange, Printer } from "lucide-react";
import { api, fmtDate, fmtDateTime, methodLabel, money, todayISO } from "../lib/api";
import { useT } from "../lib/preferences";
import type { MonthlyChargesResult, RentCharge, RentPayment, Rental, Setting, Stall, Vendor } from "../lib/types";
import { Page } from "../components/AppShell";
import { usePos } from "../components/PosDrawer";
import { RentalForm } from "../components/RentalForm";
import { ReceiptModal, receiptFromPayments } from "../components/Receipt";
import type { ReceiptData } from "../components/Receipt";
import {
  Badge, Btn, Card, CardHeader, ConfirmModal, EmptyState, ErrorBanner, Field, Input,
  LoadingBlock, PageIntro, SearchInput, Select, StatCard, StatusBadge, TableWrap, Td, Th, Tabs, useToast,
} from "../components/ui";

export default function RentalsPage() {
  const router = useRouter();
  const t = useT();
  const { openPos } = usePos();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [tab, setTab] = useState("rentals");
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [charges, setCharges] = useState<RentCharge[]>([]);
  const [payments, setPayments] = useState<RentPayment[]>([]);
  const [stalls, setStalls] = useState<Stall[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [settings, setSettings] = useState<Setting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [rentalStatus, setRentalStatus] = useState("all");
  const [chargeStatus, setChargeStatus] = useState("all");
  const [chargeDate, setChargeDate] = useState(todayISO());
  const [generating, setGenerating] = useState(false);
  const [rentalForm, setRentalForm] = useState(false);
  const [ending, setEnding] = useState<Rental | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  const load = useCallback(async () => {
    try {
      setError("");
      const [r, c, p, s, v, st] = await Promise.all([
        api<Rental[]>("/api/v1/rentals"),
        api<RentCharge[]>("/api/v1/rent-charges?limit=3000"),
        api<RentPayment[]>("/api/v1/rent-payments?limit=500"),
        api<Stall[]>("/api/v1/stalls"),
        api<Vendor[]>("/api/v1/vendors"),
        api<Setting[]>("/api/v1/settings"),
      ]);
      setRentals(r); setCharges(c); setPayments(p); setStalls(s); setVendors(v); setSettings(st);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load rental data"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!router.isReady) return;
    const requestedTab = router.query.tab;
    if (requestedTab === "rentals" || requestedTab === "charges" || requestedTab === "payments") {
      setTab(requestedTab);
    }
  }, [router.isReady, router.query.tab]);

  const setting = (key: string, fallback: string) => settings.find((s) => s.setting_key === key)?.setting_value || fallback;
  const currencies = setting("supported_currencies", "USD,KHR").split(",").map((c) => c.trim()).filter(Boolean);
  const defaultCurrency = setting("default_currency", "USD");
  const defaultRate = setting("daily_rent_usd", "5.00");
  const exchangeRate = Number(setting("exchange_rate_khr", "4100")) || 4100;
  const marketName = setting("market_name", "PSA Market");

  function showReceipt(p: RentPayment) {
    const group = p.receipt_no ? payments.filter((x) => x.receipt_no === p.receipt_no) : [p];
    setReceipt(receiptFromPayments(group, exchangeRate));
  }

  async function generateMonthly() {
    const [y, m] = month.split("-").map(Number);
    if (!y || !m) return;
    setGenerating(true);
    try {
      const res = await api<MonthlyChargesResult>(`/api/v1/rentals/generate-monthly-charges?year=${y}&month=${m}`, { method: "POST" });
      toast(res.created ? `Generated ${res.created} charge(s) for ${res.active_rentals_checked} lease(s) in ${month}.` : `Charges for ${month} are already up to date.`);
      setTab("charges");
      await load();
    } catch (err) { toast(err instanceof Error ? err.message : "Could not generate charges", "error"); }
    finally { setGenerating(false); }
  }

  // Charges pre-generated for later days of the month are listed but not yet owed.
  const today = todayISO();
  const outstanding = useMemo(() => charges.filter((c) => c.charge_date <= today)
    .reduce((sum, c) => sum + Math.max(Number(c.amount) - Number(c.paid_amount), 0), 0), [charges, today]);
  const filteredRentals = useMemo(() => rentals.filter((r) => {
    if (rentalStatus !== "all" && r.status !== rentalStatus) return false;
    if (!q.trim()) return true;
    const needle = q.toLowerCase();
    return [r.stall_code, r.vendor_name, r.currency].some((v) => v && v.toLowerCase().includes(needle));
  }), [rentals, q, rentalStatus]);
  const filteredCharges = useMemo(() => charges.filter((c) => {
    if (chargeStatus === "due" && (c.status === "paid" || c.charge_date > today)) return false;
    if (chargeStatus === "upcoming" ? c.charge_date <= today : c.charge_date > today) return false;
    if (chargeStatus === "overdue" && (c.status === "paid" || c.charge_date >= today)) return false;
    if (!["all", "due", "upcoming", "overdue"].includes(chargeStatus) && c.status !== chargeStatus) return false;
    if (!q.trim()) return true;
    const needle = q.toLowerCase();
    return [c.stall_code, c.vendor_name, c.charge_date].some((v) => v && v.toLowerCase().includes(needle));
  }), [charges, q, chargeStatus, today]);

  async function generateCharges() {
    setGenerating(true);
    try {
      const res = await api<{ created: number }>(`/api/v1/rentals/generate-daily-charges?charge_date=${chargeDate}`, { method: "POST" });
      toast(res.created ? `Generated ${res.created} charge${res.created === 1 ? "" : "s"} for ${chargeDate}.` : `No new charges for ${chargeDate}.`, "success");
      setTab("charges");
      await load();
    } catch (err) { toast(err instanceof Error ? err.message : "Could not generate charges", "error"); }
    finally { setGenerating(false); }
  }

  return (
    <Page title="Rental Management" subtitle="Assign stalls, generate daily and monthly charges, and collect rent">
      {error && <ErrorBanner message={error} onRetry={load} />}
      <div className="space-y-6">
        <PageIntro eyebrow="Rent operations" title="Rentals & collections"
          description="Manage rental agreements, daily stall charges, and payment history."
          actions={<>
            <Btn icon={<Plus size={15} />} onClick={() => setRentalForm(true)}>New rental</Btn>
            <Btn variant="primary" icon={<Coins size={15} />} onClick={() => openPos({ onDone: load })}>POS Rent Collection</Btn>
          </>} />

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Active rentals" value={String(rentals.filter((r) => r.status === "active").length)} icon={<ReceiptText size={17} />} tone="emerald" />
          <StatCard label="Total charges" value={String(charges.length)} icon={<CalendarDays size={17} />} />
          <StatCard label="Outstanding rent" value={money(outstanding)} icon={<Wallet size={17} />} tone="amber" />
          <StatCard label="Payments recorded" value={String(payments.length)} icon={<CheckCircle2 size={17} />} tone="sky" />
        </div>

        <Tabs active={tab} onChange={setTab} tabs={[
          { key: "rentals", label: "Rental agreements", count: rentals.length },
          { key: "charges", label: "Daily Rent Charges", count: charges.length },
          { key: "payments", label: "Rent payments", count: payments.length },
        ]} />

        {loading ? <Card><LoadingBlock /></Card> : tab === "rentals" ? (
          <Card>
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
              <SearchInput value={q} onChange={setQ} placeholder="Search stall or vendor…" className="w-full sm:max-w-xs" />
              <Select value={rentalStatus} onChange={(e) => setRentalStatus(e.target.value)} className="w-auto">
                <option value="all">All statuses</option><option value="active">Active</option><option value="ended">Ended</option>
              </Select>
              <span className="ml-auto text-xs text-slate-400">{filteredRentals.length} agreement{filteredRentals.length === 1 ? "" : "s"}</span>
            </div>
            {filteredRentals.length === 0 ? <div className="p-5"><EmptyState icon={<ReceiptText size={20} />} title="No rentals found" message="Create a rental to assign an available stall to an active vendor." action={<Btn size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => setRentalForm(true)}>New rental</Btn>} /></div> : (
              <TableWrap>
                <thead><tr><Th>Stall</Th><Th>Vendor</Th><Th>Start</Th><Th>End date</Th><Th>Daily rate</Th><Th>Outstanding</Th><Th>Charges</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {filteredRentals.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/60">
                      <Td className="font-mono font-semibold text-slate-900">{r.stall_code || `#${r.stall_id}`}</Td>
                      <Td className="font-medium">{r.vendor_name || `#${r.vendor_id}`}</Td>
                      <Td className="text-xs">{fmtDate(r.start_date)}</Td>
                      <Td className="text-xs">{fmtDate(r.end_date)}</Td>
                      <Td className="num text-xs font-semibold">{money(r.daily_rate, r.currency)}</Td>
                      <Td className={`num text-xs font-semibold ${Number(r.outstanding_amount) > 0 ? "text-amber-700" : "text-slate-500"}`}>{money(r.outstanding_amount, r.currency)}</Td>
                      <Td className="text-xs text-slate-500">{r.total_charges}</Td>
                      <Td><StatusBadge status={r.status} /></Td>
                      <Td className="text-right">{r.status === "active" ? <div className="flex justify-end gap-1">
                        <Btn size="sm" variant="subtle" icon={<Coins size={13} />} onClick={() => openPos({ stallId: r.stall_id, onDone: load })}>Collect rent</Btn>
                        <Btn size="sm" variant="ghost" icon={<StopCircle size={14} />} onClick={() => setEnding(r)}>End</Btn>
                      </div> : <span className="text-xs text-slate-400">—</span>}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        ) : tab === "charges" ? (
          <Card>
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
              <Field label="Charge date" className="w-44"><Input type="date" value={chargeDate} onChange={(e) => setChargeDate(e.target.value)} /></Field>
              <Btn size="md" icon={<Coins size={15} />} onClick={generateCharges} loading={generating}>Generate for date</Btn>
              <Field label="Billing cycle" className="w-44"><Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field>
              <Btn size="md" variant="subtle" icon={<CalendarRange size={15} />} onClick={generateMonthly} loading={generating}>Generate for month</Btn>
              <SearchInput value={q} onChange={setQ} placeholder="Search stall or vendor…" className="w-full sm:max-w-xs" />
              <Select value={chargeStatus} onChange={(e) => setChargeStatus(e.target.value)} className="w-auto">
                <option value="all">{t("All")}</option><option value="due">{t("Due")} ({t("Unpaid")}/{t("Partial")})</option>
                <option value="overdue">{t("overdue")}</option><option value="upcoming">{t("Upcoming")} ({charges.filter((c) => c.charge_date > today).length})</option>
                <option value="unpaid">{t("Unpaid")}</option><option value="partial">{t("Partial")}</option><option value="paid">{t("Paid")}</option>
              </Select>
            </div>
            {filteredCharges.length === 0 ? <div className="p-5"><EmptyState icon={<CalendarDays size={20} />} title="No rent charges yet" message="Generate daily charges for active rentals to start collecting rent." /></div> : (
              <TableWrap>
                <thead><tr><Th>Date</Th><Th>Stall</Th><Th>Vendor</Th><Th>Amount</Th><Th>Paid</Th><Th>Due</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {filteredCharges.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/60">
                      <Td className="text-xs">{fmtDate(c.charge_date)}</Td>
                      <Td className="font-mono font-semibold">{c.stall_code || "—"}</Td>
                      <Td>{c.vendor_name || "—"}</Td>
                      <Td className="num text-xs font-semibold">{money(c.amount, c.currency)}</Td>
                      <Td className="num text-xs text-slate-600">{money(c.paid_amount, c.currency)}</Td>
                      <Td className={`num text-xs font-semibold ${Number(c.due_amount) > 0 ? "text-amber-700" : "text-emerald-700"}`}>{money(c.due_amount, c.currency)}</Td>
                      <Td><StatusBadge status={c.status} /></Td>
                      <Td className="text-right">{Number(c.due_amount) > 0
                        ? <Btn size="sm" variant="subtle" icon={<CreditCard size={13} />} onClick={() => openPos({ stallId: c.stall_id ?? undefined, chargeId: c.id, onDone: load })}>Record payment</Btn>
                        : <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 size={13} /> Settled</span>}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        ) : (
          <Card>
            <CardHeader title="Rent payment history" subtitle="All recorded stall rent payments" />
            {payments.length === 0 ? <div className="p-5"><EmptyState icon={<Wallet size={20} />} title="No payments recorded" message="Collect a daily charge to see payments here." /></div> : (
              <TableWrap>
                <thead><tr><Th>Receipt</Th><Th>Paid at</Th><Th>Charge date</Th><Th>Stall</Th><Th>Vendor</Th><Th>Amount</Th><Th>Method</Th><Th>Reference</Th><Th>Received by</Th><Th className="text-right">Print</Th></tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <Td className="font-mono text-[11px] text-slate-500">{p.receipt_no || "—"}</Td>
                      <Td className="text-xs">{fmtDateTime(p.paid_at)}</Td>
                      <Td className="text-xs">{fmtDate(p.charge_date)}</Td>
                      <Td className="font-mono text-xs font-semibold">{p.stall_code || "—"}</Td>
                      <Td className="text-xs">{p.vendor_name || "—"}</Td>
                      <Td className="num text-xs font-semibold text-emerald-700">{money(p.amount, p.currency)}</Td>
                      <Td><Badge tone={p.payment_method === "cash" ? "success" : "info"}>{p.payment_method === "cash" ? t("Cash") : methodLabel(p.payment_method)}</Badge></Td>
                      <Td className="text-xs text-slate-500">{p.reference || "—"}</Td>
                      <Td className="text-xs text-slate-500">{p.received_by || "—"}</Td>
                      <Td className="text-right"><Btn size="sm" variant="ghost" icon={<Printer size={14} />} onClick={() => showReceipt(p)}>Receipt</Btn></Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        )}
      </div>

      <RentalForm open={rentalForm} stalls={stalls} vendors={vendors} currencies={currencies} defaultCurrency={defaultCurrency} defaultRate={defaultRate}
        onClose={() => setRentalForm(false)} onSaved={async (msg) => { toast(msg); setRentalForm(false); await load(); }} />

      <ReceiptModal receipt={receipt} marketName={marketName} onClose={() => setReceipt(null)} />

      <ConfirmModal open={!!ending} title="End rental agreement" danger={false} confirmLabel="End rental"
        message={`End the rental for ${ending?.stall_code} (${ending?.vendor_name})? The stall will become available again and no new charges will be generated.`}
        onClose={() => setEnding(null)} loading={saving}
        onConfirm={async () => {
          if (!ending) return;
          setSaving(true);
          try {
            await api(`/api/v1/rentals/${ending.id}/end`, { method: "POST", body: JSON.stringify({ end_date: todayISO() }) });
            toast(`Rental for ${ending.stall_code} ended.`);
            setEnding(null);
            await load();
          } catch (err) { toast(err instanceof Error ? err.message : "Could not end rental", "error"); }
          finally { setSaving(false); }
        }} />
    </Page>
  );
}
