"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Banknote, CheckCircle2, Coins, Loader2, QrCode, Search, Store, X } from "lucide-react";
import { api, fmtDate, money, PAYMENT_METHODS, round2, todayISO, usdToKhr } from "../lib/api";
import { useT } from "../lib/preferences";
import { stallLocation } from "../lib/stallLayout";
import type { RentCharge, RentCollection, RentPayment, Setting, Stall } from "../lib/types";
import { ReceiptModal, receiptFromPayments } from "./Receipt";
import type { ReceiptData } from "./Receipt";
import { Btn, cn, ErrorBanner, Field, Input, useToast } from "./ui";

type OpenOptions = { stallId?: number; chargeId?: number; onDone?: () => void };
type PosCtx = { openPos: (opts?: OpenOptions) => void };

const PosContext = createContext<PosCtx>({ openPos: () => {} });

export function usePos(): PosCtx {
  return useContext(PosContext);
}

export function PosProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<OpenOptions | null>(null);
  const openPos = useCallback((o: OpenOptions = {}) => setOpts({ ...o }), []);
  return (
    <PosContext.Provider value={{ openPos }}>
      {children}
      {opts && <PosDrawer options={opts} onClose={() => setOpts(null)} />}
    </PosContext.Provider>
  );
}

function PosDrawer({ options, onClose }: { options: OpenOptions; onClose: () => void }) {
  const t = useT();
  const { toast } = useToast();
  const [stalls, setStalls] = useState<Stall[]>([]);
  const [settings, setSettings] = useState<Setting[]>([]);
  const [stallId, setStallId] = useState<number | null>(options.stallId ?? null);
  const [stallQuery, setStallQuery] = useState("");
  const [charges, setCharges] = useState<RentCharge[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [includeUpcoming, setIncludeUpcoming] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<string>("cash");
  const [tenderUsd, setTenderUsd] = useState("");
  const [tenderKhr, setTenderKhr] = useState("");
  const [reference, setReference] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingCharges, setLoadingCharges] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const amountTouched = useRef(false);
  const today = todayISO();

  const setting = (key: string, fallback: string) => settings.find((s) => s.setting_key === key)?.setting_value || fallback;
  const rate = Number(setting("exchange_rate_khr", "4100")) || 4100;
  const marketName = setting("market_name", "PSA Market");

  useEffect(() => {
    Promise.all([api<Stall[]>("/api/v1/stalls"), api<Setting[]>("/api/v1/settings")])
      .then(([s, st]) => { setStalls(s); setSettings(st); })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load stalls"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !receipt) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, receipt]);

  const stall = stalls.find((s) => s.id === stallId) || null;
  const rental = stall?.current_rental || null;
  const currency = rental?.currency || "USD";

  const loadCharges = useCallback(async (rentalId: number, preselect?: number) => {
    setLoadingCharges(true);
    try {
      const rows = await api<RentCharge[]>(`/api/v1/rent-charges?rental_id=${rentalId}&due_only=true&limit=1000`);
      rows.sort((a, b) => a.charge_date.localeCompare(b.charge_date));
      setCharges(rows);
      const initial = preselect && rows.some((c) => c.id === preselect)
        ? [preselect]
        : rows.filter((c) => c.charge_date <= today).map((c) => c.id);
      setSelected(new Set(initial));
      if (preselect && rows.find((c) => c.id === preselect && c.charge_date > today)) setIncludeUpcoming(true);
      amountTouched.current = false;
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load charges"); }
    finally { setLoadingCharges(false); }
  }, [today]);

  useEffect(() => {
    if (rental) loadCharges(rental.id, options.chargeId);
    else { setCharges([]); setSelected(new Set()); }
    // Only re-run when the chosen rental changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rental?.id]);

  const visibleCharges = useMemo(
    () => charges.filter((c) => includeUpcoming || c.charge_date <= today || selected.has(c.id)),
    [charges, includeUpcoming, today, selected],
  );
  const selectedDue = useMemo(
    () => round2(charges.filter((c) => selected.has(c.id)).reduce((sum, c) => sum + Number(c.due_amount), 0)),
    [charges, selected],
  );

  // Keep amount equal to the selected balance until the cashier edits it.
  useEffect(() => {
    if (!amountTouched.current) setAmount(selectedDue ? selectedDue.toFixed(currency === "KHR" ? 0 : 2) : "");
  }, [selectedDue, currency]);

  const amountNum = Number(amount) || 0;
  const usdNum = Number(tenderUsd) || 0;
  const khrNum = Number(tenderKhr) || 0;
  const hasTender = method === "cash" && (tenderUsd !== "" || tenderKhr !== "");
  const received = currency === "KHR" ? usdNum * rate + khrNum : round2(usdNum + khrNum / rate);
  const change = hasTender ? Math.max(round2(received - amountNum), 0) : 0;
  const short = hasTender ? Math.max(round2(amountNum - received), 0) : 0;
  const amountKhr = currency === "KHR" ? amountNum : usdToKhr(amountNum, rate);
  const amountUsd = currency === "KHR" ? round2(amountNum / rate) : amountNum;

  const filteredStalls = useMemo(() => {
    const q = stallQuery.trim().toLowerCase();
    return stalls
      .filter((s) => s.current_rental)
      .filter((s) => !q || [s.stall_code, s.current_rental?.vendor_name, s.location_note].some((v) => v && v.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.outstanding_amount) - Number(a.outstanding_amount) || a.stall_code.localeCompare(b.stall_code));
  }, [stalls, stallQuery]);

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    amountTouched.current = false;
  }

  function selectAllVisible() {
    const allSelected = visibleCharges.every((c) => selected.has(c.id));
    setSelected(allSelected ? new Set() : new Set(visibleCharges.map((c) => c.id)));
    amountTouched.current = false;
  }

  async function confirm() {
    if (!rental || !stall) return;
    setError("");
    const ids = charges.filter((c) => selected.has(c.id)).map((c) => c.id);
    if (!ids.length) { setError("Select at least one charge to collect."); return; }
    if (amountNum <= 0) { setError("Enter an amount greater than zero."); return; }
    if (amountNum > selectedDue + 0.001) { setError(`Amount exceeds the selected balance of ${money(selectedDue, currency)}.`); return; }
    if (short > 0) { setError(`Tendered amount is short by ${money(short, currency)}.`); return; }
    const body = {
      amount: amountNum,
      payment_method: method,
      reference: reference.trim() || null,
      ...(hasTender ? { tender_usd: usdNum, tender_khr: khrNum } : {}),
    };
    setSaving(true);
    try {
      let rec: ReceiptData | null;
      if (ids.length === 1) {
        const payment = await api<RentPayment>(`/api/v1/rent-charges/${ids[0]}/payments`, { method: "POST", body: JSON.stringify(body) });
        rec = receiptFromPayments([payment], rate);
      } else {
        const res = await api<RentCollection>(`/api/v1/rentals/${rental.id}/collect`, { method: "POST", body: JSON.stringify({ ...body, charge_ids: ids }) });
        rec = receiptFromPayments(res.payments, rate);
        if (rec) rec.change_due = Number(res.change_due);
      }
      toast(`${t("Payment")} ${money(amountNum, currency)} · ${stall.stall_code}`);
      setReceipt(rec);
      setTenderUsd(""); setTenderKhr(""); setReference("");
      await loadCharges(rental.id);
      api<Stall[]>("/api/v1/stalls").then(setStalls).catch(() => {});
      options.onDone?.();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not record payment"); }
    finally { setSaving(false); }
  }

  const loc = stall ? stallLocation(stall.stall_code) : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-[560px] flex-col bg-white shadow-2xl" role="dialog" aria-label={t("POS Rent Collection")}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#e8f5ef] text-emerald-700"><Coins size={18} /></span>
            <div>
              <h2 className="text-base font-bold text-slate-900">{t("POS Rent Collection")}</h2>
              <p className="text-[11px] text-slate-500">1 USD = {money(rate, "KHR")} · {t("Exchange rate")}</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={t("Close")}><X size={18} /></button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {error && <ErrorBanner message={error} />}

          {/* Stall picker */}
          <section>
            <p className="mb-2 text-xs font-semibold text-slate-700">{t("Select stall")}</p>
            {loading ? <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={14} className="animate-spin" />{t("Loading…")}</div> : stall ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-[#e8f5ef] px-4 py-3">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-bold text-slate-900">{stall.stall_code} <span className="font-sans text-xs font-medium text-slate-500">· {loc ? `${t(loc.entrance)} · ${loc.row}` : ""}</span></p>
                  <p className="truncate text-xs text-slate-600">{rental?.vendor_name || "—"} · {rental ? `${money(rental.daily_rate, rental.currency)}/${t("days")}` : ""}</p>
                </div>
                <Btn size="sm" onClick={() => { setStallId(null); setError(""); }}>{t("Edit")}</Btn>
              </div>
            ) : (
              <div className="rounded-xl border border-[#e2e8f0]">
                <div className="relative border-b border-slate-100">
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input autoFocus value={stallQuery} onChange={(e) => setStallQuery(e.target.value)} placeholder={t("Search code, name, location, vendor…")}
                    className="w-full rounded-t-xl bg-transparent py-2.5 pl-9 pr-3 text-sm outline-none" />
                </div>
                <ul className="max-h-64 divide-y divide-slate-50 overflow-y-auto">
                  {filteredStalls.length === 0 && <li className="px-4 py-6 text-center text-xs text-slate-500">{t("Choose an occupied stall to see its rent charges.")}</li>}
                  {filteredStalls.map((s) => (
                    <li key={s.id}>
                      <button onClick={() => { setStallId(s.id); setError(""); setIncludeUpcoming(false); }} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-slate-50">
                        <span className="min-w-0">
                          <span className="font-mono text-xs font-bold text-slate-900">{s.stall_code}</span>
                          <span className="ml-2 truncate text-xs text-slate-600">{s.current_rental?.vendor_name}</span>
                        </span>
                        {Number(s.outstanding_amount) > 0
                          ? <span className="num shrink-0 text-xs font-semibold text-red-600">{money(s.outstanding_amount, s.current_rental?.currency)}</span>
                          : <span className="shrink-0 text-[11px] font-medium text-emerald-700">{t("Paid")}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {stall && rental && (
            <>
              {/* Charges */}
              <section>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-700">{t("Charges due")}</p>
                  <div className="flex items-center gap-3 text-[11px]">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600">
                      <input type="checkbox" checked={includeUpcoming} onChange={(e) => setIncludeUpcoming(e.target.checked)} className="accent-emerald-600" />
                      {t("Include upcoming days")}
                    </label>
                    {visibleCharges.length > 0 && <button onClick={selectAllVisible} className="font-semibold text-emerald-700 hover:underline">{t("Select all")}</button>}
                  </div>
                </div>
                {loadingCharges ? <div className="flex items-center gap-2 py-4 text-xs text-slate-500"><Loader2 size={14} className="animate-spin" />{t("Loading…")}</div>
                  : visibleCharges.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
                      <CheckCircle2 size={18} className="mx-auto mb-1 text-emerald-600" />{t("No charges due for this stall.")}
                    </div>
                  ) : (
                    <ul className="max-h-56 divide-y divide-slate-50 overflow-y-auto rounded-xl border border-[#e2e8f0]">
                      {visibleCharges.map((c) => (
                        <li key={c.id}>
                          <label className="flex cursor-pointer items-center gap-3 px-4 py-2 hover:bg-slate-50">
                            <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} className="accent-emerald-600" />
                            <span className="flex-1 text-xs text-slate-700">{fmtDate(c.charge_date)}
                              {c.charge_date < today && <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">{t("overdue")}</span>}
                              {c.charge_date > today && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">+</span>}
                            </span>
                            {c.status === "partial" && <span className="text-[10px] font-semibold text-amber-700">{t("Partial")}</span>}
                            <span className="num text-xs font-semibold text-slate-900">{money(c.due_amount, c.currency)}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                <div className="mt-2 flex justify-between text-xs text-slate-500">
                  <span>{selected.size} {t("Charges").toLowerCase()}</span>
                  <span className="num font-semibold text-slate-800">{money(selectedDue, currency)} · {money(currency === "KHR" ? selectedDue : usdToKhr(selectedDue, rate), "KHR")}</span>
                </div>
              </section>

              {/* Amount & method */}
              <section className="grid gap-4 sm:grid-cols-2">
                <Field label="Amount to apply" hint={`≈ ${currency === "KHR" ? money(amountUsd, "USD") : money(amountKhr, "KHR")}`}>
                  <div className="flex gap-2">
                    <Input type="number" min="0" step={currency === "KHR" ? "100" : "0.01"} value={amount}
                      onChange={(e) => { amountTouched.current = true; setAmount(e.target.value); }} />
                    <Btn type="button" size="sm" onClick={() => { amountTouched.current = false; setAmount(selectedDue.toFixed(currency === "KHR" ? 0 : 2)); }}>{t("Full")}</Btn>
                  </div>
                </Field>
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-slate-700">{t("Payment method")}</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {PAYMENT_METHODS.map((m) => (
                      <button key={m.value} type="button" onClick={() => setMethod(m.value)} className={cn(
                        "flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition",
                        method === m.value ? "border-emerald-500 bg-[#e8f5ef] text-emerald-800" : "border-[#e2e8f0] text-slate-600 hover:bg-slate-50",
                      )}>
                        {m.value === "cash" ? <Banknote size={16} /> : <QrCode size={16} />}
                        {m.value === "cash" ? t("Cash") : m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {method === "cash" ? (
                <section className="rounded-xl border border-[#e2e8f0] p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Tendered USD"><Input type="number" min="0" step="0.01" placeholder="0.00" value={tenderUsd} onChange={(e) => setTenderUsd(e.target.value)} /></Field>
                    <Field label="Tendered KHR"><Input type="number" min="0" step="100" placeholder="0" value={tenderKhr} onChange={(e) => setTenderKhr(e.target.value)} /></Field>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <QuickBtn onClick={() => { setTenderUsd(amountUsd.toFixed(2)); setTenderKhr(""); }}>{money(amountUsd, "USD")}</QuickBtn>
                    <QuickBtn onClick={() => { setTenderUsd(""); setTenderKhr(String(amountKhr)); }}>{money(amountKhr, "KHR")}</QuickBtn>
                    {[5, 10, 20, 50].filter((n) => n >= amountUsd).slice(0, 2).map((n) => (
                      <QuickBtn key={n} onClick={() => { setTenderUsd(String(n)); setTenderKhr(""); }}>${n}</QuickBtn>
                    ))}
                  </div>
                  {hasTender && (
                    <div className="mt-3 space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                      <div className="flex justify-between"><span className="text-slate-500">{t("Total received")}</span><span className="num font-semibold text-slate-900">{money(received, currency)}</span></div>
                      {short > 0
                        ? <div className="flex justify-between text-red-700"><span>{t("Short by")}</span><span className="num font-bold">{money(short, currency)}</span></div>
                        : <div className="flex justify-between text-emerald-700"><span>{t("Change due")}</span><span className="num font-bold">{money(change, currency)}{currency === "USD" && change > 0 ? ` · ${money(usdToKhr(change, rate), "KHR")}` : ""}</span></div>}
                    </div>
                  )}
                </section>
              ) : (
                <KhqrCard method={method} stallCode={stall.stall_code} vendor={rental.vendor_name} usd={amountUsd} khr={amountKhr} />
              )}

              <Field label="Reference / note"><Input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} placeholder={method === "cash" ? "" : "Transaction ID"} /></Field>
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-4">
          <div>
            <p className="text-[11px] text-slate-500">{t("Amount to apply")}</p>
            <p className="num text-lg font-bold text-slate-900">{money(amountNum, currency)} <span className="text-xs font-medium text-slate-500">· {money(amountKhr, "KHR")}</span></p>
          </div>
          <Btn variant="primary" loading={saving} disabled={!stall || !rental || !selected.size || amountNum <= 0 || short > 0}
            icon={<CheckCircle2 size={16} />} onClick={confirm}>{t("Confirm payment")}</Btn>
        </div>
      </aside>
      <ReceiptModal receipt={receipt} marketName={marketName} onClose={() => setReceipt(null)} />
    </div>
  );
}

function QuickBtn({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-emerald-100 hover:text-emerald-800">{children}</button>;
}

/** Visual KHQR card. The pattern is decorative: it is not a scannable payment code. */
function KhqrCard({ method, stallCode, vendor, usd, khr }: { method: string; stallCode: string; vendor: string; usd: number; khr: number }) {
  const t = useT();
  const bank = method === "aba_khqr" ? "ABA" : "ACLEDA";
  const accent = method === "aba_khqr" ? "#0b6b84" : "#1d3a7a";
  const cells = useMemo(() => qrPattern(`${bank}|${stallCode}|${usd.toFixed(2)}`), [bank, stallCode, usd]);
  return (
    <section className="mx-auto w-full max-w-[300px] overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-sm">
      <div className="flex items-center justify-between px-4 py-2.5 text-white" style={{ background: "#e21a1a" }}>
        <span className="text-sm font-extrabold tracking-wide">KHQR</span>
        <span className="text-[11px] font-semibold opacity-90">{bank}</span>
      </div>
      <div className="px-5 pb-4 pt-3">
        <p className="text-[11px] text-slate-500">{vendor} · {stallCode}</p>
        <p className="num text-xl font-bold text-slate-900">{money(usd, "USD")}</p>
        <p className="num text-xs text-slate-500">{money(khr, "KHR")}</p>
        <div className="my-3 border-t border-dashed border-slate-200" />
        <svg viewBox="0 0 25 25" className="mx-auto h-40 w-40" shapeRendering="crispEdges" aria-label={t("Scan to pay")}>
          <rect width="25" height="25" fill="#fff" />
          {cells.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#0f172a" />)}
          <rect x="10" y="10" width="5" height="5" rx="1" fill={accent} />
        </svg>
        <p className="mt-2 text-center text-[11px] font-semibold text-slate-600">{t("Scan to pay")}</p>
        <p className="mt-1 text-center text-[10px] leading-snug text-slate-400">Preview only · connect your bank&apos;s KHQR merchant code to accept live payments. Confirm the transfer before recording it.</p>
      </div>
    </section>
  );
}

export function qrPattern(seed: string): [number, number][] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const rand = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 1000) / 1000; };
  const cells: [number, number][] = [];
  const finder = (x: number, y: number) => {
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
      const edge = i === 0 || i === 6 || j === 0 || j === 6;
      const core = i >= 2 && i <= 4 && j >= 2 && j <= 4;
      if (edge || core) cells.push([x + i, y + j]);
    }
  };
  finder(1, 1); finder(17, 1); finder(1, 17);
  const reserved = (x: number, y: number) => (x < 9 && y < 9) || (x > 15 && y < 9) || (x < 9 && y > 15) || (x >= 9 && x <= 15 && y >= 9 && y <= 15);
  for (let x = 1; x < 24; x++) for (let y = 1; y < 24; y++) {
    if (!reserved(x, y) && rand() > 0.52) cells.push([x, y]);
  }
  return cells;
}
