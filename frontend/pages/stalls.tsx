"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/router";
import { Store, Pencil, Trash2, Map as MapIcon, List, MapPin, Users, Eye, Coins, UserPlus, Wrench, CalendarRange, AlertTriangle } from "lucide-react";
import { api, fmtDate, money, prorationFor, round2, todayISO } from "../lib/api";
import { useT } from "../lib/preferences";
import {
  ENTRANCES, ROW_LETTERS, entranceFromKey, entranceKey, entranceRange, rowRange, rowsForEntrance, stallCodesForRow, stallLocation,
} from "../lib/stallLayout";
import type { Rental, Setting, Stall, StallStatus, Vendor } from "../lib/types";
import { Page } from "../components/AppShell";
import { usePos } from "../components/PosDrawer";
import {
  Badge, Btn, Card, cn, ConfirmModal, EmptyState, ErrorBanner, Field, IconBtn, Input, LoadingBlock,
  Modal, RowActions, SearchInput, Select, StatCard, StatusBadge, TableWrap, Td, Th, useToast,
} from "../components/ui";

const statuses: ("all" | StallStatus)[] = ["all", "available", "occupied", "reserved", "maintenance"];
type PayFilter = "all" | "paid" | "partial" | "unpaid";

/** Tile colour: stall status first, then the rent state of occupied stalls. */
function tileClass(s: Stall): string {
  if (s.status === "available") return "border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50";
  if (s.status === "reserved") return "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100";
  if (s.status === "maintenance") return "border-slate-300 bg-slate-200 text-slate-500 hover:bg-slate-300";
  switch (s.payment_state) {
    case "unpaid": return "border-red-500 bg-red-500 text-white hover:bg-red-600";
    case "partial": return "border-amber-400 bg-amber-400 text-amber-950 hover:bg-amber-500";
    case "paid": return "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700";
    default: return "border-sky-500 bg-sky-500 text-white hover:bg-sky-600";
  }
}

const LEGEND = [
  { label: "Available", cls: "border-emerald-300 bg-white" },
  { label: "Paid", cls: "border-emerald-600 bg-emerald-600" },
  { label: "Partial", cls: "border-amber-400 bg-amber-400" },
  { label: "Unpaid", cls: "border-red-500 bg-red-500" },
  { label: "No charges yet", cls: "border-sky-500 bg-sky-500" },
  { label: "Reserved", cls: "border-amber-300 bg-amber-50" },
  { label: "Maintenance", cls: "border-slate-300 bg-slate-200" },
];

export default function StallsPage() {
  const t = useT();
  const router = useRouter();
  const { openPos } = usePos();
  const [stalls, setStalls] = useState<Stall[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | StallStatus>("all");
  const [pay, setPay] = useState<PayFilter>("all");
  const [entrance, setEntrance] = useState("all");
  const [row, setRow] = useState("all");
  const [view, setView] = useState<"map" | "table">("map");
  const [editing, setEditing] = useState<Stall | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Stall | null>(null);
  const [detail, setDetail] = useState<Stall | null>(null);
  const [assigning, setAssigning] = useState<Stall | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  const load = useCallback(async () => {
    try {
      setError("");
      setStalls(await api<Stall[]>("/api/v1/stalls"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load stalls");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Deep links from the dashboard: /stalls?entrance=north&view=table
  useEffect(() => {
    if (!router.isReady) return;
    const e = typeof router.query.entrance === "string" ? entranceFromKey(router.query.entrance) : null;
    if (e) { setEntrance(e); setRow("all"); }
    if (router.query.view === "table") setView("table");
    if (typeof router.query.status === "string" && statuses.includes(router.query.status as StallStatus)) setStatus(router.query.status as StallStatus);
  }, [router.isReady, router.query.entrance, router.query.view, router.query.status]);

  function changeEntrance(value: string) {
    setEntrance(value); setRow("all");
    const key = value === "all" ? null : entranceKey(value);
    router.replace({ pathname: "/stalls", query: key ? { entrance: key } : {} }, undefined, { shallow: true });
  }

  const byCode = useMemo(() => new Map(stalls.map((s) => [s.stall_code, s])), [stalls]);
  const counts = useMemo(() => ({
    total: stalls.length,
    occupied: stalls.filter((s) => s.status === "occupied").length,
    available: stalls.filter((s) => s.status === "available").length,
    other: stalls.filter((s) => s.status === "reserved" || s.status === "maintenance").length,
    unpaid: stalls.filter((s) => s.payment_state === "unpaid" || s.payment_state === "partial").length,
  }), [stalls]);

  const rowOptions = useMemo(() => entrance === "all" ? [] : rowsForEntrance(entrance), [entrance]);

  const matches = useCallback((s: Stall) => {
    if (status !== "all" && s.status !== status) return false;
    if (pay !== "all" && s.payment_state !== pay) return false;
    const loc = stallLocation(s.stall_code);
    if (entrance !== "all" && loc?.entrance !== entrance) return false;
    if (row !== "all" && loc?.row !== row) return false;
    if (!q.trim()) return true;
    const needle = q.toLowerCase();
    return [s.stall_code, s.name, s.location_note, loc?.entrance, loc?.row, s.current_rental?.vendor_name]
      .some((v) => v && v.toLowerCase().includes(needle));
  }, [status, pay, entrance, row, q]);

  const filtered = useMemo(() => stalls.filter(matches), [stalls, matches]);
  // Stalls outside the A001-A200 layout (custom codes) are listed under the map.
  const unmapped = useMemo(() => filtered.filter((s) => !stallLocation(s.stall_code)), [filtered]);

  function onTile(s: Stall) {
    if (s.status === "available") setAssigning(s);
    else if (s.status === "occupied" && s.current_rental) openPos({ stallId: s.id, onDone: load });
    else setDetail(s);
  }

  const visibleEntrances = entrance === "all" ? ENTRANCES : ENTRANCES.filter((e) => e === entrance);

  return (
    <Page title="Market Map" subtitle="Live stall map by entrance and row, with rent status">
      {error && <ErrorBanner message={error} onRetry={load} />}
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Total Stalls" value={String(counts.total)} icon={<Store size={17} />} />
          <StatCard label="Available" value={String(counts.available)} icon={<Store size={17} />} tone="emerald" />
          <StatCard label="Occupied" value={String(counts.occupied)} icon={<Users size={17} />} tone="sky" />
          <StatCard label="Unpaid" value={String(counts.unpaid)} note="charges need follow-up" icon={<AlertTriangle size={17} />} tone="red" />
          <StatCard label="Reserved / Maint." value={String(counts.other)} icon={<Wrench size={17} />} tone="amber" />
        </div>

        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <SearchInput value={q} onChange={setQ} placeholder="Search code, name, location, vendor…" className="w-full sm:max-w-xs" />
            <Select value={entrance} onChange={(e) => changeEntrance(e.target.value)} className="w-auto" aria-label={t("Entrance")}>
              <option value="all">{t("All entrances")}</option>
              {ENTRANCES.map((en) => <option key={en} value={en}>{t(en)} · {entranceRange(en)}</option>)}
            </Select>
            <Select value={row} onChange={(e) => setRow(e.target.value)} disabled={entrance === "all"} className="w-auto" aria-label={t("Row")}>
              <option value="all">{t("All rows")}</option>
              {rowOptions.map((r) => <option key={r} value={r}>{r}</option>)}
            </Select>
            <Select value={pay} onChange={(e) => setPay(e.target.value as PayFilter)} className="w-auto" aria-label={t("Payment")}>
              <option value="all">{t("Payment")}: {t("All")}</option>
              <option value="paid">{t("Paid")}</option><option value="partial">{t("Partial")}</option><option value="unpaid">{t("Unpaid")}</option>
            </Select>
            <div className="flex flex-wrap gap-1">
              {statuses.map((s) => (
                <button key={s} onClick={() => setStatus(s)} className={cn("rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                  status === s ? "bg-[#0f7a55] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}>
                  {t(s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1))}
                </button>
              ))}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <div className="flex rounded-lg border border-[#e2e8f0] bg-white p-0.5">
                <button onClick={() => setView("map")} title={t("Map view")} className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold", view === "map" ? "bg-[#e8f5ef] text-emerald-800" : "text-slate-500")}><MapIcon size={14} />{t("Map view")}</button>
                <button onClick={() => setView("table")} title={t("Table view")} className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold", view === "table" ? "bg-[#e8f5ef] text-emerald-800" : "text-slate-500")}><List size={14} />{t("Table view")}</button>
              </div>
              <Btn variant="primary" size="sm" icon={<Pencil size={14} />} onClick={() => setCreating(true)}>Edit stall</Btn>
            </div>
          </div>

          {loading ? <LoadingBlock /> : view === "map" ? (
            <div className="space-y-5 p-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-slate-50 px-4 py-2.5 text-[11px] text-slate-600">
                <span className="font-semibold text-slate-700">{t("Legend")}:</span>
                {LEGEND.map((l) => <span key={l.label} className="flex items-center gap-1.5"><i className={cn("h-3 w-3 rounded border", l.cls)} />{t(l.label)}</span>)}
                <span className="basis-full text-slate-500 lg:ml-auto lg:basis-auto">{t("Click an available stall to assign a vendor, or an occupied stall to collect rent.")}</span>
              </div>
              <div className={cn("grid gap-4", visibleEntrances.length > 1 && "2xl:grid-cols-2")}>
                {visibleEntrances.map((en) => {
                  const codes = ROW_LETTERS.flatMap((l) => stallCodesForRow(en, l));
                  const occ = codes.filter((c) => byCode.get(c)?.status === "occupied").length;
                  return (
                    <div key={en} className="rounded-2xl border border-[#e2e8f0] p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{t(en)}</p>
                          <p className="font-mono text-[11px] text-slate-500">{entranceRange(en)}</p>
                        </div>
                        <Badge tone="info">{occ} / {codes.length} {t("occupied")}</Badge>
                      </div>
                      <div className="space-y-2.5">
                        {ROW_LETTERS.map((letter) => {
                          const label = `${en.replace(" Entrance", "")} Row ${letter}`;
                          if (row !== "all" && row !== label) return null;
                          return (
                            <div key={letter} className="flex items-center gap-3">
                              <div className="w-16 shrink-0">
                                <p className="text-[11px] font-bold text-slate-700">{t("Row")} {letter}</p>
                                <p className="font-mono text-[9px] text-slate-400">{rowRange(en, letter)}</p>
                              </div>
                              <div className="grid flex-1 grid-cols-5 gap-1.5 sm:grid-cols-10">
                                {stallCodesForRow(en, letter).map((code) => {
                                  const s = byCode.get(code);
                                  if (!s) return <div key={code} className="grid h-12 place-items-center rounded-lg border border-dashed border-slate-200 font-mono text-[10px] text-slate-300">{code}</div>;
                                  const hit = matches(s);
                                  return (
                                    <button key={code} onClick={() => onTile(s)} title={[code, s.current_rental?.vendor_name, s.location_note, s.payment_state && Number(s.outstanding_amount) > 0 ? `${t("Outstanding")}: ${money(s.outstanding_amount, s.current_rental?.currency)}` : ""].filter(Boolean).join(" · ")}
                                      className={cn("relative flex h-12 flex-col items-center justify-center rounded-lg border px-0.5 transition focus:outline-none focus:ring-2 focus:ring-emerald-500/40",
                                        tileClass(s), !hit && "opacity-20")}>
                                      <span className="font-mono text-[10px] font-bold leading-none">{code.slice(1)}</span>
                                      <span className="mt-0.5 w-full truncate text-center text-[8px] leading-tight opacity-90">{s.current_rental?.vendor_name?.split(" ")[0] || (s.status === "available" ? "+" : "")}</span>
                                      {s.unpaid_charges > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-white px-1 text-[8px] font-bold text-red-600 shadow">{s.unpaid_charges}</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
              {unmapped.length > 0 && (
                <div className="rounded-2xl border border-dashed border-slate-200 p-4">
                  <p className="mb-2 text-xs font-semibold text-slate-600">Other stalls</p>
                  <div className="flex flex-wrap gap-1.5">
                    {unmapped.map((s) => <button key={s.id} onClick={() => onTile(s)} className={cn("rounded-lg border px-2 py-1 font-mono text-[11px] font-bold", tileClass(s))}>{s.stall_code}</button>)}
                  </div>
                </div>
              )}
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-5"><EmptyState title="No stalls match your filters" /></div>
          ) : (
            <TableWrap>
              <thead><tr>
                <Th>Code</Th><Th>Name</Th><Th>Entrance</Th><Th>Location note</Th><Th>Status</Th><Th>Payment</Th><Th>Current vendor</Th><Th>Outstanding</Th><Th className="text-right">Actions</Th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {filtered.map((s) => {
                  const loc = stallLocation(s.stall_code);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/60">
                      <Td className="font-mono font-semibold text-slate-900">{s.stall_code}</Td>
                      <Td>{s.name || "—"}</Td>
                      <Td className="text-xs text-slate-500">{loc ? `${t(loc.entrance)} · ${loc.row}` : "—"}</Td>
                      <Td className="max-w-[200px] truncate text-xs text-slate-500">{s.location_note || "—"}</Td>
                      <Td><StatusBadge status={s.status} /></Td>
                      <Td>{s.payment_state ? <StatusBadge status={s.payment_state} /> : <span className="text-xs text-slate-400">—</span>}</Td>
                      <Td className="text-xs">{s.current_rental?.vendor_name || "—"}</Td>
                      <Td className={cn("num text-xs font-semibold", Number(s.outstanding_amount) > 0 ? "text-red-600" : "text-slate-400")}>{s.current_rental ? money(s.outstanding_amount, s.current_rental.currency) : "—"}</Td>
                      <Td><RowActions>
                        {s.status === "available" && <IconBtn label="Quick Assign Vendor / Create Lease" onClick={() => setAssigning(s)}><UserPlus size={15} /></IconBtn>}
                        {s.status === "occupied" && s.current_rental && <IconBtn label="POS Rent Collection" onClick={() => openPos({ stallId: s.id, onDone: load })}><Coins size={15} /></IconBtn>}
                        <IconBtn label="Details" onClick={() => setDetail(s)}><Eye size={15} /></IconBtn>
                        <IconBtn label="Edit" onClick={() => setEditing(s)}><Pencil size={15} /></IconBtn>
                        <IconBtn label="Delete" danger onClick={() => setDeleting(s)}><Trash2 size={15} /></IconBtn>
                      </RowActions></Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>

      <StallForm open={creating || !!editing} stall={editing} stalls={stalls}
        onClose={() => { setCreating(false); setEditing(null); }}
        onSaved={async (msg) => { toast(msg); setCreating(false); setEditing(null); await load(); }} />

      <QuickAssign stall={assigning} onClose={() => setAssigning(null)}
        onSaved={async (msg) => { toast(msg); setAssigning(null); await load(); }} />

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `${t("Stall")} ${detail.stall_code}` : ""} subtitle={detail?.name || ""}
        footer={<>
          <Btn onClick={() => setDetail(null)}>Close</Btn>
          {detail?.status === "available" && <Btn icon={<UserPlus size={14} />} onClick={() => { setAssigning(detail); setDetail(null); }}>Create lease</Btn>}
          {detail?.current_rental && <Btn icon={<Coins size={14} />} onClick={() => { openPos({ stallId: detail.id, onDone: load }); setDetail(null); }}>Collect rent</Btn>}
          {detail && <Btn variant="primary" onClick={() => { setEditing(detail); setDetail(null); }} icon={<Pencil size={14} />}>Edit stall</Btn>}
        </>}>
        {detail && <div className="space-y-4 text-sm">
          <div className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
            <div><p className="text-xs text-slate-500">{t("Status")}</p><div className="mt-1"><StatusBadge status={detail.status} /></div></div>
            {stallLocation(detail.stall_code) && <Detail label={t("Entrance")} value={t(stallLocation(detail.stall_code)!.entrance)} />}
            {stallLocation(detail.stall_code) && <Detail label={t("Row")} value={stallLocation(detail.stall_code)!.row} />}
          </div>
          <div className="flex items-start gap-2 rounded-xl border border-slate-100 px-4 py-3 text-xs text-slate-600">
            <MapPin size={14} className="mt-0.5 shrink-0 text-slate-400" />
            <span><span className="font-semibold text-slate-700">{t("Location note")}:</span> {detail.location_note || "—"}</span>
          </div>
          {detail.current_rental ? (
            <div className="rounded-xl border border-sky-100 bg-sky-50/50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">{t("Active")}</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Detail label={t("Vendor")} value={detail.current_rental.vendor_name} />
                <Detail label={t("Daily rate")} value={`${money(detail.current_rental.daily_rate, detail.current_rental.currency)} / ${t("days")}`} />
                <Detail label={t("Start date")} value={fmtDate(detail.current_rental.start_date)} />
                <Detail label={t("End date")} value={fmtDate(detail.current_rental.end_date)} />
                <Detail label={t("Outstanding")} value={money(detail.outstanding_amount, detail.current_rental.currency)} />
                <div><p className="text-[11px] text-slate-500">{t("Payment")}</p><div className="mt-1">{detail.payment_state ? <StatusBadge status={detail.payment_state} /> : "—"}</div></div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">—</div>
          )}
        </div>}
      </Modal>

      <ConfirmModal open={!!deleting} title="Delete stall" message={`Delete ${deleting?.stall_code}? Stalls with rental history cannot be deleted.`}
        onClose={() => setDeleting(null)} loading={saving}
        onConfirm={async () => {
          if (!deleting) return;
          setSaving(true);
          try {
            await api<void>(`/api/v1/stalls/${deleting.id}`, { method: "DELETE" });
            toast(`${deleting.stall_code} deleted.`);
            setDeleting(null);
            await load();
          } catch (err) { toast(err instanceof Error ? err.message : "Could not delete", "error"); }
          finally { setSaving(false); }
        }} />
    </Page>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[11px] text-slate-500">{label}</p><p className="mt-0.5 font-semibold text-slate-900">{value}</p></div>;
}

function QuickAssign({ stall, onClose, onSaved }: { stall: Stall | null; onClose: () => void; onSaved: (msg: string) => Promise<void> }) {
  const t = useT();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [settings, setSettings] = useState<Setting[]>([]);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [vendorId, setVendorId] = useState("");
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState("");
  const [rate, setRate] = useState("5.00");
  const [currency, setCurrency] = useState("USD");
  const [generate, setGenerate] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!stall) return;
    setMode("existing"); setVendorId(""); setNewName(""); setNewPhone("");
    setStartDate(todayISO()); setEndDate(""); setGenerate(true); setError("");
    Promise.all([api<Vendor[]>("/api/v1/vendors?status=active"), api<Setting[]>("/api/v1/settings")])
      .then(([v, s]) => {
        setVendors(v.filter((x) => x.status === "active"));
        setSettings(s);
        setRate(s.find((x) => x.setting_key === "daily_rent_usd")?.setting_value || "5.00");
        setCurrency(s.find((x) => x.setting_key === "default_currency")?.setting_value || "USD");
        if (!v.some((x) => x.status === "active")) setMode("new");
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load vendors"));
  }, [stall]);

  const currencies = (settings.find((s) => s.setting_key === "supported_currencies")?.setting_value || "USD,KHR").split(",").map((c) => c.trim()).filter(Boolean);
  const pr = prorationFor(startDate || todayISO());
  const billedDays = endDate && endDate <= pr.monthEnd && endDate >= startDate
    ? prorationFor(startDate).remainingDays - prorationFor(endDate).remainingDays + 1
    : pr.remainingDays;
  const rateNum = Number(rate) || 0;
  const prorated = round2(billedDays * rateNum);
  const fullMonth = round2(pr.daysInMonth * rateNum);
  const loc = stall ? stallLocation(stall.stall_code) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!stall) return;
    setSaving(true); setError("");
    try {
      let vid = Number(vendorId);
      if (mode === "new") {
        const v = await api<Vendor>("/api/v1/vendors", { method: "POST", body: JSON.stringify({ name: newName.trim(), phone: newPhone.trim() || null }) });
        vid = v.id;
        setMode("existing"); setVendorId(String(v.id));
        setVendors((prev) => [...prev, v]);
      }
      const res = await api<Rental>("/api/v1/rentals", {
        method: "POST",
        body: JSON.stringify({
          stall_id: stall.id, vendor_id: vid, start_date: startDate, end_date: endDate || null,
          daily_rate: rateNum, currency, generate_month_charges: generate,
        }),
      });
      await onSaved(`${res.stall_code} → ${res.vendor_name}${generate ? ` · ${res.total_charges} ${t("days")}` : ""}`);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create lease"); }
    finally { setSaving(false); }
  }

  return (
    <Modal open={!!stall} onClose={onClose} title="Quick Assign Vendor / Create Lease"
      subtitle={stall ? `${stall.stall_code}${loc ? ` · ${t(loc.entrance)} · ${loc.row}` : ""}` : ""}>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex rounded-xl border border-[#e2e8f0] p-0.5 text-xs font-semibold">
          {(["existing", "new"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={cn("flex-1 rounded-lg px-3 py-2", mode === m ? "bg-[#e8f5ef] text-emerald-800" : "text-slate-500")}>
              {t(m === "existing" ? "Existing vendor" : "Register new vendor")}
            </button>
          ))}
        </div>
        {mode === "existing" ? (
          <Field label="Vendor" required>
            <Select required value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              <option value="">—</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}{v.active_stalls.length ? ` · ${v.active_stalls.join(", ")}` : ""}</option>)}
            </Select>
          </Field>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" required><Input required minLength={2} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Sophea Food Stall" /></Field>
            <Field label="Phone"><Input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+855 …" /></Field>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date" required><Input required type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Field>
          <Field label="End date"><Input type="date" min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Daily rate" required><Input required type="number" step="0.01" min="0" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
          <Field label="Currency"><Select value={currency} onChange={(e) => setCurrency(e.target.value)}>{currencies.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-[#e8f5ef] p-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-emerald-800"><CalendarRange size={14} />{t("Prorated first month")}</p>
          <p className="num mt-2 text-sm text-emerald-900">
            <b>{billedDays}</b> {t("remaining days")} × <b>{money(rateNum, currency)}</b> = <b className="text-lg">{money(prorated, currency)}</b>
          </p>
          <p className="mt-1 text-[11px] text-emerald-800/70">{fmtDate(startDate)} – {fmtDate(endDate && endDate <= pr.monthEnd ? endDate : pr.monthEnd)} · {pr.daysInMonth} {t("days")} = {money(fullMonth, currency)}</p>
          <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-emerald-900">
            <input type="checkbox" checked={generate} onChange={(e) => setGenerate(e.target.checked)} className="accent-emerald-600" />
            {t("Generate charges for the rest of this month")}
          </label>
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-1"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn type="submit" variant="primary" loading={saving} icon={<UserPlus size={15} />}>Create lease</Btn></div>
      </form>
    </Modal>
  );
}

function StallForm({ open, stall, stalls, onClose, onSaved }: {
  open: boolean; stall: Stall | null; stalls: Stall[]; onClose: () => void; onSaved: (msg: string) => Promise<void>;
}) {
  const t = useT();
  const [entrance, setEntrance] = useState("");
  const [row, setRow] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<StallStatus>("available");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Only stalls currently marked available can be picked; Entrance -> Row -> Stall code cascades.
  const availableStalls = useMemo(() => stalls.filter((s) => s.status === "available"), [stalls]);
  const rowOptions = useMemo(() => entrance ? rowsForEntrance(entrance) : [], [entrance]);
  const codeOptions = useMemo(() => availableStalls.filter((s) => {
    const loc = stallLocation(s.stall_code);
    if (!loc) return false;
    if (entrance && loc.entrance !== entrance) return false;
    if (row && loc.row !== row) return false;
    return true;
  }), [availableStalls, entrance, row]);

  useEffect(() => {
    if (!open) return;
    const loc = stall ? stallLocation(stall.stall_code) : null;
    setEntrance(loc?.entrance || "");
    setRow(loc?.row || "");
    setCode(stall?.stall_code || "");
    setName(stall?.name || "");
    setNote(stall?.location_note || "");
    setStatus(stall?.status || "available");
    setError("");
  }, [open, stall]);

  function pickEntrance(selected: string) {
    setEntrance(selected); setRow(""); setCode(""); setName(""); setNote(""); setStatus("available"); setError("");
  }

  function pickRow(selected: string) {
    setRow(selected); setCode(""); setName(""); setNote("");
    setStatus("available"); setError("");
  }

  function pickCode(selected: string) {
    setCode(selected);
    const chosen = availableStalls.find((s) => s.stall_code === selected);
    if (chosen) {
      setName(chosen.name || "");
      setNote(chosen.location_note || "");
      setStatus(chosen.status);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault(); setSaving(true); setError("");
    try {
      const target = stall || availableStalls.find((s) => s.stall_code === code);
      if (!target) {
        setError("Please choose an entrance, a row, and an available stall code.");
        return;
      }
      await api(`/api/v1/stalls/${target.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: name || null, location_note: note.trim() || null, status }),
      });
      await onSaved(`Stall ${target.stall_code} updated.`);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save stall"); }
    finally { setSaving(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title={stall ? `${t("Edit")} ${stall.stall_code}` : "Edit stall"}
      subtitle={stall ? "Update stall details and availability" : "Choose an entrance, then a row, then an available stall"}>
      <form onSubmit={submit} className="space-y-4">
        {!stall && <>
          <Field label="Entrance" required hint="4 entrances · 50 stalls each">
            <Select required value={entrance} onChange={(e) => pickEntrance(e.target.value)}>
              <option value="">—</option>
              {ENTRANCES.map((en) => <option key={en} value={en}>{t(en)} · {entranceRange(en)}</option>)}
            </Select>
          </Field>
          <Field label="Row" required hint={entrance ? "5 rows · 10 stalls per row" : "Choose an entrance first"}>
            <Select required value={row} onChange={(e) => pickRow(e.target.value)} disabled={!entrance}>
              <option value="">—</option>
              {rowOptions.map((r) => <option key={r} value={r}>{r}</option>)}
            </Select>
          </Field>
          <Field label="Code" required hint={row ? `Available stalls in ${row}` : "Choose an entrance and row first"}>
            <Select required value={code} onChange={(e) => pickCode(e.target.value)} disabled={!row}>
              <option value="">{!row ? "—" : (codeOptions.length ? "—" : "No available stalls in this row")}</option>
              {codeOptions.map((s) => <option key={s.id} value={s.stall_code}>{s.stall_code}{s.name ? ` · ${s.name}` : ""}</option>)}
            </Select>
          </Field>
        </>}
        {stall && stallLocation(stall.stall_code) && (
          <div className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600">
            {t(stallLocation(stall.stall_code)!.entrance)} · {stallLocation(stall.stall_code)!.row}
          </div>
        )}
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Corner Food Stall" /></Field>
        <Field label="Location note" hint="Landmark or directions, e.g. next to the fish section"><Input value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field label="Status">
          <Select value={status} onChange={(e) => setStatus(e.target.value as StallStatus)}>
            <option value="available">{t("Available")}</option><option value="occupied">{t("Occupied")}</option>
            <option value="reserved">{t("Reserved")}</option><option value="maintenance">{t("Maintenance")}</option>
          </Select>
        </Field>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-2"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn type="submit" variant="primary" loading={saving}>Save stall</Btn></div>
      </form>
    </Modal>
  );
}
