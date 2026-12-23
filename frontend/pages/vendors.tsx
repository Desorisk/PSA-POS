"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Users, Plus, Pencil, Trash2, Phone, MapPin, Store, ReceiptText } from "lucide-react";
import { api } from "../lib/api";
import type { Vendor } from "../lib/types";
import { Page } from "../components/AppShell";
import { useT } from "../lib/preferences";
import {
  Btn, Card, ConfirmModal, EmptyState, ErrorBanner, Field, IconBtn, Input, LoadingBlock,
  Modal, RowActions, SearchInput, Select, StatCard, StatusBadge, TableWrap, Td, Th, Textarea, useToast,
} from "../components/ui";

export default function VendorsPage() {
  const t = useT();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [deleting, setDeleting] = useState<Vendor | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  const load = useCallback(async () => {
    try { setError(""); setVendors(await api<Vendor[]>("/api/v1/vendors")); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not load vendors"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => vendors.filter((v) => {
    if (status !== "all" && v.status !== status) return false;
    if (!q.trim()) return true;
    const needle = q.toLowerCase();
    return [v.name, v.phone, v.address, ...v.active_stalls].some((s) => s && s.toLowerCase().includes(needle));
  }), [vendors, q, status]);

  const counts = {
    total: vendors.length,
    active: vendors.filter((v) => v.status === "active").length,
    renting: vendors.filter((v) => v.active_stalls.length > 0).length,
  };

  return (
    <Page title="Vendor Management" subtitle="Register vendors and track their occupied stalls">
      {error && <ErrorBanner message={error} onRetry={load} />}
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Total vendors" value={String(counts.total)} icon={<Users size={17} />} />
          <StatCard label="Active vendors" value={String(counts.active)} icon={<Users size={17} />} tone="emerald" />
          <StatCard label="With active stalls" value={String(counts.renting)} icon={<Store size={17} />} tone="sky" />
        </div>

        <Card>
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <SearchInput value={q} onChange={setQ} placeholder="Search name, phone, stall…" className="w-full sm:max-w-xs" />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
              <option value="all">{t("All statuses")}</option><option value="active">{t("Active")}</option><option value="inactive">{t("Inactive")}</option>
            </Select>
            <Btn variant="primary" size="sm" icon={<Plus size={15} />} className="ml-auto" onClick={() => { setEditing(null); setFormOpen(true); }}>New vendor</Btn>
          </div>

          {loading ? <LoadingBlock /> : filtered.length === 0 ? (
            <div className="p-5"><EmptyState title="No vendors found" message="Register your first market vendor to start assigning stalls." action={<Btn size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => { setEditing(null); setFormOpen(true); }}>New vendor</Btn>} /></div>
          ) : (
            <TableWrap>
              <thead><tr>
                <Th>Vendor</Th><Th>Contact</Th><Th>Address</Th><Th>Active stalls</Th><Th>Rentals</Th><Th>Status</Th><Th className="text-right">Actions</Th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {filtered.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/60">
                    <Td className="font-semibold text-slate-900">{v.name}</Td>
                    <Td className="text-xs text-slate-600">{v.phone ? <span className="inline-flex items-center gap-1"><Phone size={12} className="text-slate-400" />{v.phone}</span> : "—"}</Td>
                    <Td className="max-w-[220px] truncate text-xs text-slate-500">{v.address ? <span className="inline-flex items-center gap-1"><MapPin size={12} className="text-slate-400" />{v.address}</span> : "—"}</Td>
                    <Td><div className="flex flex-wrap gap-1">{v.active_stalls.length ? v.active_stalls.slice(0, 4).map((c) => <span key={c} className="rounded-md bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-700">{c}</span>) : <span className="text-xs text-slate-400">—</span>}{v.active_stalls.length > 4 && <span className="text-[10px] text-slate-500">+{v.active_stalls.length - 4}</span>}</div></Td>
                    <Td className="text-xs text-slate-600">{v.total_rentals}</Td>
                    <Td><StatusBadge status={v.status} /></Td>
                    <Td><RowActions>
                      <IconBtn label="Quick Assign Vendor / Create Lease" onClick={() => window.location.href = "/stalls?status=available"}><ReceiptText size={15} /></IconBtn>
                      <IconBtn label="Edit" onClick={() => { setEditing(v); setFormOpen(true); }}><Pencil size={15} /></IconBtn>
                      <IconBtn label="Delete" danger onClick={() => setDeleting(v)}><Trash2 size={15} /></IconBtn>
                    </RowActions></Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>

      <VendorForm open={formOpen} vendor={editing}
        onClose={() => { setFormOpen(false); setEditing(null); }}
        onSaved={async (msg) => { toast(msg); setFormOpen(false); setEditing(null); await load(); }} />

      <ConfirmModal open={!!deleting} title="Delete vendor" message={`Delete ${deleting?.name}? Vendors with rental history cannot be deleted; mark them inactive instead.`}
        onClose={() => setDeleting(null)} loading={saving}
        onConfirm={async () => {
          if (!deleting) return;
          setSaving(true);
          try {
            await api<void>(`/api/v1/vendors/${deleting.id}`, { method: "DELETE" });
            toast(`${deleting.name} deleted.`);
            setDeleting(null);
            await load();
          } catch (err) { toast(err instanceof Error ? err.message : "Could not delete", "error"); }
          finally { setSaving(false); }
        }} />
    </Page>
  );
}

function VendorForm({ open, vendor, onClose, onSaved }: {
  open: boolean; vendor: Vendor | null; onClose: () => void; onSaved: (msg: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [status, setStatus] = useState("active");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(vendor?.name || "");
    setPhone(vendor?.phone || "");
    setAddress(vendor?.address || "");
    setStatus(vendor?.status || "active");
    setError("");
  }, [open, vendor]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setSaving(true); setError("");
    try {
      await api(vendor ? `/api/v1/vendors/${vendor.id}` : "/api/v1/vendors", {
        method: vendor ? "PATCH" : "POST",
        body: JSON.stringify({ name: name.trim(), phone: phone || null, address: address || null, status }),
      });
      await onSaved(vendor ? `Vendor ${name} updated.` : `Vendor ${name} registered.`);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save vendor"); }
    finally { setSaving(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title={vendor ? "Edit vendor" : "Register vendor"} subtitle="Vendor contact and account details">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Full name or business name" required><Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sophea Food Stall" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="e.g. +855 12 345 678" /></Field>
          <Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
        </div>
        <Field label="Address"><Textarea value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Optional address or notes" /></Field>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-2"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn type="submit" variant="primary" loading={saving}>Save vendor</Btn></div>
      </form>
    </Modal>
  );
}
