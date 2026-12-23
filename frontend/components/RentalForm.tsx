"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api, money, prorationFor, round2, todayISO } from "../lib/api";
import type { Rental, Stall, Vendor } from "../lib/types";
import { Btn, Field, Input, Modal, Select } from "./ui";

export function RentalForm({ open, stalls, vendors, currencies, defaultCurrency, defaultRate, onClose, onSaved }: {
  open: boolean; stalls: Stall[]; vendors: Vendor[]; currencies: string[]; defaultCurrency: string; defaultRate: string;
  onClose: () => void; onSaved: (msg: string) => Promise<void>;
}) {
  const [stallId, setStallId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState("");
  const [rate, setRate] = useState(defaultRate);
  const [currency, setCurrency] = useState(defaultCurrency);
  const [generate, setGenerate] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const availableStalls = stalls.filter((s) => s.status === "available");
  const activeVendors = vendors.filter((v) => v.status === "active");

  useEffect(() => {
    if (!open) return;
    setStallId(""); setVendorId(""); setStartDate(todayISO()); setEndDate("");
    setRate(defaultRate); setCurrency(defaultCurrency); setGenerate(true); setError("");
    if (!availableStalls.length) setError("No available stalls. Free a stall or register a new one first.");
    else if (!activeVendors.length) setError("No active vendors. Register a vendor first.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setSaving(true); setError("");
    try {
      const res = await api<Rental>("/api/v1/rentals", {
        method: "POST",
        body: JSON.stringify({
          stall_id: Number(stallId), vendor_id: Number(vendorId), start_date: startDate,
          end_date: endDate || null, daily_rate: Number(rate), currency, generate_month_charges: generate,
        }),
      });
      await onSaved(`Rental created for ${res.stall_code} · ${res.vendor_name}.`);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create rental"); }
    finally { setSaving(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="New rental agreement" subtitle="Assign an available stall to an active vendor">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Available stall" required hint="Only stalls currently available are shown">
            <Select required value={stallId} onChange={(e) => setStallId(e.target.value)}>
              <option value="">{availableStalls.length ? "Select available stall…" : "No available stalls"}</option>
              {availableStalls.map((s) => <option key={s.id} value={s.id}>{s.stall_code}{s.name ? ` · ${s.name}` : ""}</option>)}
            </Select>
          </Field>
          <Field label="Active vendor" required>
            <Select required value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              <option value="">Select vendor…</option>
              {activeVendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date" required><Input required type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
          <Field label="End date" hint="Leave blank for open-ended"><Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Daily rate" required><Input required type="number" step="0.01" min="0" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
          <Field label="Currency" required><Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select></Field>
        </div>
        {startDate && (() => {
          const pr = prorationFor(startDate);
          const days = endDate && endDate <= pr.monthEnd && endDate >= startDate ? pr.remainingDays - prorationFor(endDate).remainingDays + 1 : pr.remainingDays;
          return (
            <div className="rounded-xl border border-emerald-200 bg-[#e8f5ef] px-4 py-3 text-xs text-emerald-900">
              <p className="num"><b>{days}</b> × {money(Number(rate) || 0, currency)} = <b>{money(round2(days * (Number(rate) || 0)), currency)}</b> <span className="text-emerald-800/70">({pr.daysInMonth} × {money(Number(rate) || 0, currency)} = {money(round2(pr.daysInMonth * (Number(rate) || 0)), currency)})</span></p>
              <label className="mt-2 flex cursor-pointer items-center gap-2"><input type="checkbox" checked={generate} onChange={(e) => setGenerate(e.target.checked)} className="accent-emerald-600" />Generate charges for the rest of this month</label>
            </div>
          );
        })()}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-2"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn type="submit" variant="primary" loading={saving}>Create rental</Btn></div>
      </form>
    </Modal>
  );
}
