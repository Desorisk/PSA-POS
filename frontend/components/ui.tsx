"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { AlertCircle, CheckCircle2, Info, Loader2, X, Search, Inbox } from "lucide-react";
import { useT } from "../lib/preferences";

/** Translate plain-string children; leave elements untouched. */
function useTr() {
  const t = useT();
  return (node: ReactNode) => (typeof node === "string" ? t(node) : node);
}

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

// ---------- Toast ----------
type ToastKind = "success" | "error" | "info";
type ToastItem = { id: number; kind: ToastKind; text: string };
type ToastCtx = { toast: (text: string, kind?: ToastKind) => void };
const ToastContext = createContext<ToastCtx>({ toast: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const toast = useCallback((text: string, kind: ToastKind = "success") => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, kind, text }]);
    setTimeout(() => setItems((prev) => prev.filter((i) => i.id !== id)), 4200);
  }, []);
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-[min(92vw,380px)] flex-col gap-2">
        {items.map((item) => (
          <div key={item.id} role="status" className={cn(
            "pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-[0_12px_28px_-8px_rgba(20,28,22,0.16)] backdrop-blur",
            item.kind === "success" && "border-emerald-200 bg-white text-emerald-900",
            item.kind === "error" && "border-red-200 bg-white text-red-900",
            item.kind === "info" && "border-slate-200 bg-white text-slate-800",
          )}>
            {item.kind === "success" ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-600" />
              : item.kind === "error" ? <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-600" />
              : <Info size={18} className="mt-0.5 shrink-0 text-slate-500" />}
            <span className="flex-1 leading-snug">{item.text}</span>
            <button onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))} className="text-slate-400 hover:text-slate-700" aria-label="Dismiss">
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastCtx {
  return useContext(ToastContext);
}

// ---------- Layout primitives ----------
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("ui-card", className)}>{children}</section>;
}

export function CardHeader({ title: rawTitle, subtitle: rawSubtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  const t = useT();
  const title = t(rawTitle);
  const subtitle = rawSubtitle ? t(rawSubtitle) : undefined;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100/80 px-6 py-4">
      <div className="min-w-0">
        <h2 className="text-[15px] font-bold tracking-tight text-slate-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

export function PageIntro({ eyebrow: e, title: tt, description: d, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  const t = useT();
  const eyebrow = e ? t(e) : undefined;
  const title = t(tt);
  const description = d ? t(d) : undefined;
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        {eyebrow && <p className="page-eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="page-heading">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ---------- Button ----------
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "subtle";
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
};

export function Btn({ variant = "secondary", size = "md", loading = false, icon, className, children, disabled, ...rest }: BtnProps) {
  const tr = useTr();
  const base = "btn-pill focus:outline-none disabled:cursor-not-allowed disabled:opacity-50";
  const sizes = size === "sm" ? "!px-3 !py-1.5 !text-xs" : "";
  const variants = {
    primary: "btn-primary",
    secondary: "btn-outline",
    ghost: "btn-outline !border-transparent !bg-transparent !shadow-none hover:!bg-[#F4F5F2]",
    danger: "bg-red-600 text-white hover:bg-red-700",
    subtle: "btn-outline !border-transparent !bg-[#E7EFEA] !text-[var(--forest)] hover:!bg-[#DCE9E2]",
  };
  return (
    <button {...rest} disabled={disabled || loading} className={cn(base, sizes, variants[variant], className)}>
      {loading ? <Loader2 size={15} className="animate-spin" /> : icon}
      {tr(children)}
    </button>
  );
}

// ---------- Badges ----------
const toneClasses: Record<string, string> = {
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
  warning: "bg-amber-50 text-amber-800 ring-amber-200/80",
  danger: "bg-red-50 text-red-700 ring-red-200/80",
  info: "bg-sky-50 text-sky-700 ring-sky-200/80",
  neutral: "bg-slate-100 text-slate-600 ring-slate-200/80",
};

export function Badge({ tone = "neutral", children, dot = false }: { tone?: keyof typeof toneClasses; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset", toneClasses[tone])}>
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", tone === "success" ? "bg-emerald-500" : tone === "warning" ? "bg-amber-500" : tone === "danger" ? "bg-red-500" : tone === "info" ? "bg-sky-500" : "bg-slate-400")} />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const t = useT();
  const map: Record<string, { label: string; tone: keyof typeof toneClasses }> = {
    available: { label: "Available", tone: "success" },
    occupied: { label: "Occupied", tone: "info" },
    reserved: { label: "Reserved", tone: "warning" },
    maintenance: { label: "Maintenance", tone: "danger" },
    active: { label: "Active", tone: "success" },
    inactive: { label: "Inactive", tone: "neutral" },
    ended: { label: "Ended", tone: "neutral" },
    unpaid: { label: "Unpaid", tone: "danger" },
    partial: { label: "Partial", tone: "warning" },
    paid: { label: "Paid", tone: "success" },
    completed: { label: "Completed", tone: "success" },
    voided: { label: "Voided", tone: "neutral" },
  };
  const item = map[status] || { label: status, tone: "neutral" as const };
  return <Badge tone={item.tone} dot>{t(item.label)}</Badge>;
}

// ---------- Form fields ----------
export function Field({ label: l, hint: h, required, children, className }: { label: string; hint?: string; required?: boolean; children: ReactNode; className?: string }) {
  const t = useT();
  const label = t(l);
  const hint = h ? t(h) : undefined;
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-xs font-semibold text-slate-700">
        {label}{required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

const inputClass = "ui-input w-full px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-50 disabled:text-slate-400";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputClass, props.className)} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return <select {...props} className={cn(inputClass, "pr-8", props.className)}>{props.children}</select>;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(inputClass, "min-h-[76px] resize-y", props.className)} />;
}

export function SearchInput({ value, onChange, placeholder: p = "Search…", className }: {
  value: string; onChange: (v: string) => void; placeholder?: string; className?: string;
}) {
  const t = useT();
  const placeholder = t(p);
  return (
    <div className={cn("relative", className)}>
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className={cn(inputClass, "pl-9")} />
    </div>
  );
}

// ---------- Modal ----------
export function Modal({ open, onClose, title: rawTitle, subtitle, children, footer, size = "md" }: {
  open: boolean; onClose: () => void; title: string; subtitle?: string;
  children: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" | "xl";
}) {
  const t = useT();
  const title = t(rawTitle);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, onClose]);

  if (!open) return null;
  const widths = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/45 p-4 backdrop-blur-[2px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={cn("my-auto w-full rounded-2xl bg-white shadow-2xl", widths[size])} role="dialog" aria-modal="true" aria-label={title}>
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3.5 rounded-b-2xl">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmModal({ open, title, message, confirmLabel = "Delete", danger = true, loading, onConfirm, onClose }: {
  open: boolean; title: string; message: string; confirmLabel?: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={
      <>
        <Btn onClick={onClose} disabled={loading}>Cancel</Btn>
        <Btn variant={danger ? "danger" : "primary"} loading={loading} onClick={onConfirm}>{confirmLabel}</Btn>
      </>
    }>
      <p className="text-sm leading-relaxed text-slate-600">{message}</p>
    </Modal>
  );
}

// ---------- States ----------
export function EmptyState({ title: rawTitle, message: m, action, icon }: { title: string; message?: string; action?: ReactNode; icon?: ReactNode }) {
  const t = useT();
  const title = t(rawTitle);
  const message = m ? t(m) : undefined;
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#E5E7E2] bg-[#F8F9F6] px-6 py-12 text-center">
      <div className="ui-icon-badge mb-3 bg-white text-[#0F766E] shadow-sm">{icon || <Inbox size={20} />}</div>
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {message && <p className="mt-1 max-w-sm text-xs text-slate-500">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-3.5 text-sm text-red-800">
      <span className="flex items-center gap-2"><AlertCircle size={17} className="shrink-0" />{message}</span>
      {onRetry && <Btn size="sm" variant="secondary" onClick={onRetry}>Try again</Btn>}
    </div>
  );
}

export function LoadingBlock({ label: l = "Loading…" }: { label?: string }) {
  const label = useT()(l);
  return (
    <div className="flex items-center justify-center gap-2.5 py-14 text-sm text-slate-500">
      <Loader2 size={18} className="animate-spin text-emerald-600" />{label}
    </div>
  );
}

// ---------- Stat card & tabs ----------
export function StatCard({ label, value, note, icon, tone = "neutral", footer, href }: {
  label: string; value: string; note?: string; icon: ReactNode; tone?: "neutral" | "emerald" | "amber" | "sky" | "red" | "violet";
  footer?: ReactNode; href?: string;
}) {
  const t = useT();
  const tones = {
    neutral: "bg-slate-100 text-slate-600",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    sky: "bg-sky-50 text-sky-700",
    red: "bg-red-50 text-red-700",
    violet: "bg-violet-50 text-violet-700",
  };
  const body = (
    <Card className={cn("ui-card-hover flex min-h-[176px] flex-col justify-between p-[22px_24px]", href && "cursor-pointer")}>
      <div>
        <div className="flex items-start justify-between gap-3">
          <p className="ui-card-label">{t(label)}</p>
          <span className={cn("ui-icon-badge", tones[tone])}>{icon}</span>
        </div>
        <p className="ui-card-metric num mt-[10px]">{value}</p>
        {note && <p className="mt-1 text-[12.5px] text-[#6E7671]">{t(note)}</p>}
      </div>
      {footer && <div className="mt-5">{footer}</div>}
    </Card>
  );
  return href ? <a href={href} className="block h-full">{body}</a> : body;
}

export function Tabs({ tabs, active, onChange }: { tabs: { key: string; label: string; count?: number }[]; active: string; onChange: (key: string) => void }) {
  const t = useT();
  return (
    <div className="ui-tabs flex flex-wrap gap-1 rounded-2xl border border-[#E5E7E2] bg-white p-1 shadow-[0_2px_8px_rgba(20,28,22,0.03)]">
      {tabs.map((tab) => (
        <button key={tab.key} onClick={() => onChange(tab.key)} className={cn(
          "ui-tab flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold transition-all duration-200",
          active === tab.key ? "is-active bg-[var(--forest)] text-[var(--on-forest)] shadow-[0_4px_12px_-4px_rgba(13,74,50,0.45)]" : "text-[#6E7671] hover:bg-[#F4F5F2] hover:text-[#141411]",
        )}>
          {t(tab.label)}
          {tab.count !== undefined && <span className={cn("rounded-full px-1.5 py-0.5 text-[10px]", active === tab.key ? "bg-white text-emerald-700" : "bg-slate-100 text-slate-600")}>{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function TableWrap({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto"><table className="ui-table w-full min-w-[620px] text-left text-sm">{children}</table></div>;
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  const tr = useTr();
  return <th className={cn("border-b border-[#F1F2EE] px-6 py-3", className)}>{tr(children)}</th>;
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cn("border-b border-[#F1F2EE] px-6 py-3.5 align-middle text-slate-700", className)}>{children}</td>;
}

export function RowActions({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-end gap-1">{children}</div>;
}

export function IconBtn({ label: l, onClick, children, danger }: { label: string; onClick: () => void; children: ReactNode; danger?: boolean }) {
  const label = useT()(l);
  return (
    <button onClick={onClick} title={label} aria-label={label} className={cn(
      "rounded-lg p-1.5 transition", danger ? "text-slate-400 hover:bg-red-50 hover:text-red-600" : "text-slate-400 hover:bg-emerald-50 hover:text-emerald-700",
    )}>{children}</button>
  );
}
