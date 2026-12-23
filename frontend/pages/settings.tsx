"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Save, ShieldCheck, History, RotateCcw, Database, ScrollText, BookOpen, ArrowRight } from "lucide-react";
import { api, fmtDateTime, money } from "../lib/api";
import { useT } from "../lib/preferences";
import type { AuditLog, Setting } from "../lib/types";
import { Page } from "../components/AppShell";
import {
  Badge, Btn, Card, CardHeader, EmptyState, ErrorBanner, Input,
  LoadingBlock, Select, TableWrap, Tabs, Td, Th, useToast,
} from "../components/ui";

const KEY_SETTINGS = ["daily_rent_usd", "exchange_rate_khr", "supported_currencies", "default_currency"];

const SETTING_META: Record<string, { label: string; type?: "number"; step?: string; suffix?: string }> = {
  daily_rent_usd: { label: "Daily Rent Rate", type: "number", step: "0.01", suffix: "USD / stall / day" },
  exchange_rate_khr: { label: "Exchange rate", type: "number", step: "1", suffix: "KHR per 1 USD" },
  supported_currencies: { label: "Supported currencies", suffix: "e.g. USD,KHR" },
  default_currency: { label: "Default currency" },
  market_name: { label: "Market name" },
};

const BUSINESS_RULES = [
  "A lease can only be created for an Available stall and an Active vendor; creating it marks the stall Occupied.",
  "Ending a lease frees the stall and removes only unpaid charges dated after the end date; paid history is never deleted.",
  "Default rent is the daily_rent_usd setting (USD 5.00 / stall / day). A month bills days-in-month × daily rate per stall.",
  "Leases starting or ending mid-month are prorated: remaining_days × daily_rate.",
  "Charge generation (daily or monthly) is idempotent: one charge per lease per day, enforced by a unique (rental_id, charge_date) key.",
  "A payment applies to charges of one lease, oldest first, and can never exceed the remaining balance.",
  "Split tender: USD + KHR at exchange_rate_khr must cover the amount applied; change is returned in the lease currency.",
  "Payment methods: Cash, ABA KHQR, ACLEDA KHQR. Every payment gets a receipt number and records the cashier.",
  "Only charges dated today or earlier count as outstanding / overdue; pre-generated future days are upcoming.",
  "Stalls and vendors with rental history cannot be deleted. Every create, update, payment and setting change is written to the audit log.",
  "All money is stored as Numeric(12,2) decimals; KHR is displayed with 0 decimals, USD with 2.",
];

const SCHEMA = [
  { table: "users", purpose: "Administrator / cashier accounts", cols: "id, full_name, email, password_hash, role, is_active" },
  { table: "vendors", purpose: "Market traders", cols: "id, name, phone, address, status (active | inactive)" },
  { table: "stalls", purpose: "200 stalls A001–A200 over 4 entrances × 5 rows", cols: "id, stall_code ◆, name, location_note, status" },
  { table: "stall_rentals", purpose: "Leases linking a vendor to a stall", cols: "id, stall_id →, vendor_id →, start_date, end_date, daily_rate, currency, status" },
  { table: "rent_charges", purpose: "One row per lease per day", cols: "id, rental_id →, charge_date, amount, paid_amount, currency, status · unique(rental_id, charge_date)" },
  { table: "rent_payments", purpose: "POS collections with tender & receipt", cols: "id, rental_id →, charge_id →, receipt_no, amount, currency, payment_method, tender_usd, tender_khr, exchange_rate, reference, note, received_by_user_id →, paid_at" },
  { table: "market_settings", purpose: "Key/value configuration", cols: "id, setting_key ◆, setting_value, description" },
  { table: "audit_logs", purpose: "Who changed what and when", cols: "id, user_id →, action, entity_type, entity_id, details, created_at" },
];

export default function SettingsPage() {
  const t = useT();
  const router = useRouter();
  const [tab, setTab] = useState("blueprint");
  const [settings, setSettings] = useState<Setting[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [actionFilter, setActionFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingKey, setSavingKey] = useState("");
  const { toast } = useToast();

  const load = useCallback(async () => {
    try {
      setError("");
      const [s, l] = await Promise.all([api<Setting[]>("/api/v1/settings"), api<AuditLog[]>("/api/v1/audit-logs?limit=300")]);
      setSettings(s); setLogs(l);
      setDrafts(Object.fromEntries(s.map((item) => [item.setting_key, item.setting_value])));
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load settings"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!router.isReady) return;
    const requested = router.query.tab;
    if (requested === "blueprint" || requested === "settings" || requested === "audit") setTab(requested);
  }, [router.isReady, router.query.tab]);

  function changeTab(next: string) {
    setTab(next);
    router.replace({ pathname: "/settings", query: { tab: next } }, undefined, { shallow: true });
  }

  async function save(key: string) {
    const value = drafts[key] ?? "";
    setSavingKey(key);
    try {
      await api(`/api/v1/settings/${key}`, { method: "PUT", body: JSON.stringify({ setting_value: value }) });
      toast(`${t(SETTING_META[key]?.label || key)} · ${t("Save")} ✓`);
      await load();
    } catch (err) { toast(err instanceof Error ? err.message : "Could not save setting", "error"); }
    finally { setSavingKey(""); }
  }

  const value = (key: string, fallback: string) => settings.find((s) => s.setting_key === key)?.setting_value || fallback;
  const rate = Number(value("daily_rent_usd", "5.00"));
  const fx = Number(value("exchange_rate_khr", "4100"));
  const actions = Array.from(new Set(logs.map((l) => l.action)));
  const filteredLogs = logs.filter((l) => actionFilter === "all" || l.action === actionFilter);

  const editor = (keys: string[]) => (
    <div className="grid gap-4 p-5 md:grid-cols-2">
      {settings.filter((s) => keys.includes(s.setting_key)).sort((a, b) => keys.indexOf(a.setting_key) - keys.indexOf(b.setting_key)).map((s) => {
        const meta = SETTING_META[s.setting_key];
        const dirty = drafts[s.setting_key] !== s.setting_value;
        return (
          <div key={s.id} className="rounded-xl border border-[#e2e8f0] bg-slate-50/50 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">{meta ? t(meta.label) : s.setting_key.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}</p>
                <p className="mt-0.5 font-mono text-[10px] text-slate-400">{s.setting_key}{meta?.suffix ? ` · ${meta.suffix}` : ""}</p>
                {s.description && <p className="mt-0.5 text-[11px] text-slate-500">{s.description}</p>}
              </div>
              {dirty && <Badge tone="warning">{t("Unsaved")}</Badge>}
            </div>
            <div className="mt-3 flex gap-2">
              <Input type={meta?.type || "text"} step={meta?.step} min={meta?.type ? "0" : undefined} value={drafts[s.setting_key] ?? ""}
                onChange={(e) => setDrafts((d) => ({ ...d, [s.setting_key]: e.target.value }))} className="flex-1" />
              <Btn variant="primary" size="sm" icon={<Save size={14} />} loading={savingKey === s.setting_key}
                disabled={!dirty} onClick={() => save(s.setting_key)}>Save</Btn>
              {dirty && <Btn size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => setDrafts((d) => ({ ...d, [s.setting_key]: s.setting_value }))} />}
            </div>
          </div>
        );
      })}
    </div>
  );

  const auditTable = (rows: AuditLog[]) => rows.length === 0 ? <div className="p-5"><EmptyState icon={<History size={20} />} title="No activity yet" /></div> : (
    <TableWrap>
      <thead><tr><Th>Time</Th><Th>User</Th><Th>Action</Th><Th>Entity</Th><Th>Details</Th></tr></thead>
      <tbody className="divide-y divide-slate-50">
        {rows.map((l) => (
          <tr key={l.id} className="hover:bg-slate-50/60">
            <Td className="whitespace-nowrap text-xs text-slate-500">{fmtDateTime(l.created_at)}</Td>
            <Td className="text-xs font-medium text-slate-800">{l.username || "system"}</Td>
            <Td><Badge tone={l.action === "payment" ? "success" : l.action === "delete" ? "danger" : "info"}>{l.action.replaceAll("_", " ")}</Badge></Td>
            <Td className="text-xs capitalize text-slate-600">{l.entity_type.replaceAll("_", " ")} {l.entity_id ? `#${l.entity_id}` : ""}</Td>
            <Td className="max-w-md truncate text-xs text-slate-500">{l.details || "—"}</Td>
          </tr>
        ))}
      </tbody>
    </TableWrap>
  );

  return (
    <Page title="Settings" subtitle="Market defaults, system blueprint, and activity log">
      {error && <ErrorBanner message={error} onRetry={load} />}
      <div className="space-y-6">
        <Tabs active={tab} onChange={changeTab} tabs={[
          { key: "blueprint", label: "System Blueprint" },
          { key: "settings", label: "Market settings", count: settings.length },
          { key: "audit", label: "Audit log", count: logs.length },
        ]} />

        {loading ? <Card><LoadingBlock /></Card> : tab === "blueprint" ? (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <Card className="p-5"><p className="text-xs uppercase tracking-wide text-slate-500">{t("Daily Rent Rate")}</p><p className="num mt-2 text-2xl font-bold text-slate-900">{money(rate)}</p><p className="text-xs text-slate-500">{money(rate * fx, "KHR")} · {t("per stall / day")}</p></Card>
              <Card className="p-5"><p className="text-xs uppercase tracking-wide text-slate-500">{t("Exchange rate")}</p><p className="num mt-2 text-2xl font-bold text-slate-900">{money(fx, "KHR")}</p><p className="text-xs text-slate-500">= 1 USD</p></Card>
              <Card className="p-5"><p className="text-xs uppercase tracking-wide text-slate-500">31 {t("days")}</p><p className="num mt-2 text-2xl font-bold text-slate-900">{money(rate * 31)}</p><p className="text-xs text-slate-500">31 × {money(rate)} · {t("per stall")}</p></Card>
            </div>

            <div className="grid gap-6 xl:grid-cols-[1fr_1.15fr]">
              <Card>
                <CardHeader title="Business rules" subtitle="Enforced by the API on every request" action={<BookOpen size={16} className="text-emerald-700" />} />
                <ol className="space-y-2.5 p-5">
                  {BUSINESS_RULES.map((rule, i) => (
                    <li key={i} className="flex gap-3 text-[13px] leading-relaxed text-slate-700">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#e8f5ef] text-[11px] font-bold text-emerald-700">{i + 1}</span>
                      <span>{rule}</span>
                    </li>
                  ))}
                </ol>
              </Card>
              <Card>
                <CardHeader title="Database schema" subtitle="8 tables · PostgreSQL 16 · → foreign key · ◆ unique" action={<Database size={16} className="text-emerald-700" />} />
                <ul className="divide-y divide-slate-50">
                  {SCHEMA.map((s) => (
                    <li key={s.table} className="px-5 py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-mono text-[13px] font-bold text-slate-900">{s.table}</span>
                        <span className="text-[11px] text-slate-500">{s.purpose}</span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] leading-relaxed text-slate-500">{s.cols}</p>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>

            <Card>
              <CardHeader title="Market settings" subtitle="PUT /api/v1/settings/{key} · applies to new leases, charges and POS immediately"
                action={<button onClick={() => changeTab("settings")} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">{t("All")} <ArrowRight size={13} /></button>} />
              {editor(KEY_SETTINGS)}
            </Card>

            <Card>
              <CardHeader title="Audit log" subtitle="GET /api/v1/audit-logs · latest 8"
                action={<button onClick={() => changeTab("audit")} className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">{t("All")} <ArrowRight size={13} /></button>} />
              {auditTable(logs.slice(0, 8))}
            </Card>
          </div>
        ) : tab === "settings" ? (
          <Card>
            <CardHeader title="Market settings" subtitle="Stored in the market_settings table" action={<ScrollText size={16} className="text-emerald-700" />} />
            {editor(settings.map((s) => s.setting_key).sort((a, b) => (KEY_SETTINGS.indexOf(a) + 1 || 99) - (KEY_SETTINGS.indexOf(b) + 1 || 99)))}
          </Card>
        ) : (
          <Card>
            <CardHeader title="Audit log" subtitle="Record of every create, update, and rent payment action"
              action={<>
                <Select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className="w-auto py-1.5 text-xs">
                  <option value="all">{t("All actions")}</option>
                  {actions.map((a) => <option key={a} value={a}>{a.replaceAll("_", " ")}</option>)}
                </Select>
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-400"><ShieldCheck size={14} /> {logs.length}</span>
              </>} />
            {auditTable(filteredLogs)}
          </Card>
        )}
      </div>
    </Page>
  );
}
