"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/router";
import { CalendarClock, Coins, FileSignature, FileText, Plus, Printer, Scissors, StopCircle, Wallet } from "lucide-react";
import { api, fmtDate, money, todayISO, usdToKhr } from "../lib/api";
import { leaseCycle, leaseId } from "../lib/billing";
import type { Cycle } from "../lib/billing";
import { useT } from "../lib/preferences";
import { stallLocation } from "../lib/stallLayout";
import type { Rental } from "../lib/types";
import { Page } from "../components/AppShell";
import { CycleSelect, useBilling, useCycle } from "../components/Billing";
import { RentalForm } from "../components/RentalForm";
import {
  Btn, Card, ConfirmModal, EmptyState, ErrorBanner, LoadingBlock, Modal, PageIntro, SearchInput, Select,
  StatCard, StatusBadge, TableWrap, Td, Th, useToast,
} from "../components/ui";

export default function LeasesPage() {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [cycleKey, setCycleKey] = useCycle();
  const data = useBilling(cycleKey, { vendors: true });
  const { cycle, rentals, stalls, vendors, loading, error, reload, setting } = data;
  const [q, setQ] = useState("");
  const [scope, setScope] = useState("cycle");
  const [creating, setCreating] = useState(false);
  const [ending, setEnding] = useState<Rental | null>(null);
  const [contract, setContract] = useState<Rental | null>(null);
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => rentals
    .map((r) => ({ r, lc: leaseCycle(r, cycle) }))
    .filter(({ r, lc }) => scope === "cycle" ? !!lc : scope === "all" ? true : r.status === scope)
    .filter(({ r }) => {
      const needle = q.trim().toLowerCase();
      return !needle || [leaseId(r), r.stall_code, r.vendor_name].some((v) => v && v.toLowerCase().includes(needle));
    })
    .sort((a, b) => a.r.id - b.r.id), [rentals, cycle, scope, q]);

  const inCycle = rentals.map((r) => leaseCycle(r, cycle)).filter((x) => x !== null);
  const contractValue = inCycle.reduce((s, lc) => s + lc.total, 0);
  const prorated = inCycle.filter((lc) => lc.prorated).length;
  const endingSoon = rentals.filter((r) => r.status === "active" && r.end_date && r.end_date >= cycle.start && r.end_date <= cycle.end).length;
  const currencies = setting("supported_currencies", "USD,KHR").split(",").map((c) => c.trim()).filter(Boolean);

  return (
    <Page title="Leases & Contracts" subtitle="Stall lease agreements and what each one bills in the selected cycle">
      <div className="space-y-6">
        <PageIntro eyebrow="Contracts" title="Leases & Contracts"
          description="Each lease bills its daily rate for every day it covers in the billing cycle. Leases that start or end mid-month are prorated."
          actions={<>
            <CycleSelect value={cycleKey} onChange={setCycleKey} dailyRate={data.dailyRate} />
            <Btn variant="primary" icon={<Plus size={15} />} onClick={() => setCreating(true)}>New lease</Btn>
          </>} />

        {error && <ErrorBanner message={error} onRetry={reload} />}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Leases this cycle" value={String(inCycle.length)} note={`${rentals.filter((r) => r.status === "active").length} ${t("Active").toLowerCase()}`} icon={<FileSignature size={17} />} tone="emerald" />
          <StatCard label="Cycle contract value" value={money(contractValue)} note={`${money(usdToKhr(contractValue, data.rate), "KHR")}`} icon={<Wallet size={17} />} tone="sky" />
          <StatCard label="Prorated leases" value={String(prorated)} note="Started or ending mid-cycle" icon={<Scissors size={17} />} tone="amber" />
          <StatCard label="Ending this cycle" value={String(endingSoon)} note="Active leases with an end date this month" icon={<CalendarClock size={17} />} tone="violet" />
        </div>

        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <SearchInput value={q} onChange={setQ} placeholder="Search lease, stall or tenant…" className="w-full sm:max-w-xs" />
            <div className="w-48 shrink-0"><Select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="cycle">{t("In this cycle")}</option>
              <option value="active">{t("Active")}</option>
              <option value="ended">{t("Ended")}</option>
              <option value="all">{t("All contracts")}</option>
            </Select></div>
            <span className="ml-auto text-xs text-slate-400">{rows.length} {t("leases")}</span>
          </div>
          {loading ? <LoadingBlock /> : rows.length === 0 ? (
            <div className="p-5"><EmptyState icon={<FileText size={20} />} title="No leases in this cycle" message="Create a lease to assign an available stall to an active vendor."
              action={<Btn size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>New lease</Btn>} /></div>
          ) : (
            <TableWrap>
              <thead><tr><Th>Lease ID</Th><Th>Stall</Th><Th>Tenant</Th><Th>Start Date</Th><Th>Billable Days</Th><Th>Cycle Total</Th><Th>Status</Th><Th className="text-right">Actions</Th></tr></thead>
              <tbody>
                {rows.map(({ r, lc }) => {
                  const loc = r.stall_code ? stallLocation(r.stall_code) : null;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/60">
                      <Td><button onClick={() => setContract(r)} className="font-mono text-xs font-bold text-emerald-700 hover:underline">{leaseId(r)}</button></Td>
                      <Td className="font-semibold text-slate-900">{r.stall_code}{loc && <span className="ml-1 font-normal text-slate-500">({t(loc.entrance)})</span>}</Td>
                      <Td className="font-medium text-slate-900">{r.vendor_name}</Td>
                      <Td className="text-xs">{lc ? fmtDate(lc.billableStart) : fmtDate(r.start_date)}
                        {lc && lc.billableStart !== r.start_date && <span className="block text-[10px] text-slate-400">{t("Since")} {fmtDate(r.start_date)}</span>}
                      </Td>
                      <Td className="text-xs">{lc ? <span className="inline-flex items-center gap-2">{lc.days} {t("days")}
                        {lc.prorated && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">{t("Prorated")}</span>}</span> : <span className="text-slate-400">—</span>}</Td>
                      <Td className="num font-bold text-slate-900">{lc ? money(lc.total, r.currency) : "—"}</Td>
                      <Td><StatusBadge status={r.status} /></Td>
                      <Td className="text-right"><div className="flex justify-end gap-1">
                        <Btn size="sm" variant="ghost" icon={<FileText size={13} />} onClick={() => setContract(r)}>Contract</Btn>
                        {r.status === "active" && <>
                          <Btn size="sm" variant="subtle" icon={<Coins size={13} />} onClick={() => router.push({ pathname: "/pos", query: { month: cycleKey, rental: r.id } })}>Collect</Btn>
                          <Btn size="sm" variant="ghost" icon={<StopCircle size={13} />} onClick={() => setEnding(r)}>End</Btn>
                        </>}
                      </div></Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>

      <RentalForm open={creating} stalls={stalls} vendors={vendors} currencies={currencies} defaultCurrency={setting("default_currency", "USD")}
        defaultRate={setting("daily_rent_usd", "5.00")} onClose={() => setCreating(false)}
        onSaved={async (msg) => { toast(msg); setCreating(false); await reload(); }} />

      <ContractModal rental={contract} cycle={cycle} marketName={data.marketName} rate={data.rate} onClose={() => setContract(null)} />

      <ConfirmModal open={!!ending} title="End lease" danger={false} confirmLabel="End lease"
        message={`End lease ${ending ? leaseId(ending) : ""} for ${ending?.stall_code} (${ending?.vendor_name}) today? The stall becomes available and unpaid future charges are removed.`}
        onClose={() => setEnding(null)} loading={saving}
        onConfirm={async () => {
          if (!ending) return;
          setSaving(true);
          try {
            await api(`/api/v1/rentals/${ending.id}/end`, { method: "POST", body: JSON.stringify({ end_date: todayISO() }) });
            toast(`Lease ${leaseId(ending)} ended.`);
            setEnding(null);
            await reload();
          } catch (err) { toast(err instanceof Error ? err.message : "Could not end lease", "error"); }
          finally { setSaving(false); }
        }} />
    </Page>
  );
}

function printContract() {
  const done = () => document.body.classList.remove("print-contract");
  document.body.classList.add("print-contract");
  window.addEventListener("afterprint", done, { once: true });
  window.print();
  setTimeout(done, 1500);
}

function ContractModal({ rental, cycle, marketName, rate, onClose }: { rental: Rental | null; cycle: Cycle; marketName: string; rate: number; onClose: () => void }) {
  const t = useT();
  const r = rental;
  const lc = r ? leaseCycle(r, cycle) : null;
  const loc = r?.stall_code ? stallLocation(r.stall_code) : null;
  const monthly = r ? Number(r.daily_rate) * 30 : 0;
  return (
    <Modal open={!!r} onClose={onClose} title="Lease contract" subtitle={r ? leaseId(r) : undefined} size="lg"
      footer={<><Btn onClick={onClose}>Close</Btn><Btn variant="primary" icon={<Printer size={15} />} onClick={printContract}>Print contract</Btn></>}>
      {r && (
        <article className="contract-print space-y-4 text-sm leading-relaxed text-slate-700">
          <header className="text-center">
            <p className="text-lg font-bold text-slate-900">{marketName}</p>
            <p className="text-xs uppercase tracking-[0.2em] text-slate-500">{t("Stall Lease Agreement")}</p>
            <p className="mt-1 font-mono text-xs text-emerald-700">{leaseId(r)}</p>
          </header>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl border border-slate-200 p-4 text-xs">
            <Term k={t("Landlord")} v={marketName} />
            <Term k={t("Tenant")} v={r.vendor_name || "—"} />
            <Term k={t("Stall")} v={`${r.stall_code}${loc ? ` · ${t(loc.entrance)} · ${loc.row}` : ""}`} />
            <Term k={t("Status")} v={t(r.status === "active" ? "Active" : "Ended")} />
            <Term k={t("Start date")} v={fmtDate(r.start_date)} />
            <Term k={t("End date")} v={r.end_date ? fmtDate(r.end_date) : t("Open-ended")} />
            <Term k={t("Daily rate")} v={`${money(r.daily_rate, r.currency)} · ${money(usdToKhr(Number(r.daily_rate), rate), "KHR")}`} />
            <Term k={t("Approx. monthly rent")} v={`${money(monthly, r.currency)} (30 ${t("days")})`} />
          </dl>
          {lc && (
            <div className="rounded-xl bg-[#e8f5ef] px-4 py-3 text-xs text-emerald-900">
              <b>{t("Billing cycle")} {cycle.key}:</b> {fmtDate(lc.billableStart)} – {fmtDate(lc.billableEnd)} · {lc.days} × {money(r.daily_rate, r.currency)} = <b>{money(lc.total, r.currency)}</b>{lc.prorated ? ` (${t("Prorated")})` : ""}
            </div>
          )}
          <ol className="list-decimal space-y-1.5 pl-5 text-xs">
            <li>{t("Rent is charged per calendar day the lease is active and billed monthly. A lease starting or ending mid-month pays only the days it covers.")}</li>
            <li>{t("Rent is payable in USD or KHR (cash, ABA KHQR or ACLEDA KHQR) at the market rate on the day of payment. A receipt is issued for every payment.")}</li>
            <li>{t("Unpaid daily charges become overdue the following day and remain owed after the lease ends.")}</li>
            <li>{t("The tenant may not sub-let the stall. Either party may end the lease; the stall is released on the end date.")}</li>
          </ol>
          <div className="grid grid-cols-2 gap-8 pt-8 text-xs">
            <div><div className="border-t border-slate-400 pt-1.5">{t("Market management")}</div></div>
            <div><div className="border-t border-slate-400 pt-1.5">{t("Tenant")} · {r.vendor_name}</div></div>
          </div>
        </article>
      )}
    </Modal>
  );
}

function Term({ k, v }: { k: string; v: string }) {
  return <div><dt className="text-[10px] uppercase tracking-wide text-slate-400">{k}</dt><dd className="font-semibold text-slate-900">{v}</dd></div>;
}
