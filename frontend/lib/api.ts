export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
export const TOKEN_KEY = "psa_pos_token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string | null {
  return typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { ...init, headers, cache: "no-store" });
  } catch {
    throw new ApiError("Cannot reach the API. Make sure the backend service is running.", 0);
  }

  if (response.status === 401 && !path.includes("/auth/login")) {
    clearToken();
    if (typeof window !== "undefined" && window.location.pathname !== "/login") {
      window.location.href = "/login";
    }
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    if (body && typeof body === "object" && "detail" in body) {
      const d = (body as { detail: unknown }).detail;
      if (typeof d === "string") detail = d;
      else if (Array.isArray(d)) {
        detail = d.map((e: { loc?: string[]; msg?: string }) =>
          `${(e.loc || []).slice(1).join(".")}: ${e.msg || "invalid"}`,
        ).join("; ");
      }
    }
    throw new ApiError(detail, response.status);
  }
  return body as T;
}

export function money(value: string | number | null | undefined, currency = "USD"): string {
  const num = Number(value ?? 0);
  const decimals = currency.toUpperCase() === "KHR" ? 0 : 2;
  if (currency.toUpperCase() === "KHR") {
    // Riel is shown with the ៛ symbol and no decimals.
    const n = Math.round(Number.isFinite(num) ? num : 0);
    return `${n < 0 ? "-" : ""}៛${Math.abs(n).toLocaleString("en-US")}`;
  }
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number.isFinite(num) ? num : 0);
  } catch {
    return `${currency} ${(Number.isFinite(num) ? num : 0).toFixed(decimals)}`;
  }
}

export function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function todayISO(): string {
  const d = new Date();
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

export function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const offset = d.getTimezoneOffset();
  return new Date(d.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

export function downloadCSV(filename: string, columns: string[], rows: object[]): void {
  const escape = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const csv = [
    columns.join(","),
    ...rows.map((r) => columns.map((c) => escape((r as Record<string, unknown>)[c])).join(",")),
  ].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Round to 2 decimals without float drift (amounts are re-validated server-side as Decimals). */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function usdToKhr(usd: number, rate: number): number {
  return Math.round(usd * rate);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** Days from `iso` (inclusive) to the end of its month, plus that month's length. */
export function prorationFor(iso: string): { remainingDays: number; daysInMonth: number; monthEnd: string } {
  const [y, m, d] = iso.split("-").map(Number);
  const dim = daysInMonth(y, m);
  return { remainingDays: Math.max(dim - d + 1, 0), daysInMonth: dim, monthEnd: `${y}-${String(m).padStart(2, "0")}-${String(dim).padStart(2, "0")}` };
}

export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "aba_khqr", label: "ABA KHQR" },
  { value: "acleda_khqr", label: "ACLEDA KHQR" },
] as const;

export function methodLabel(method: string): string {
  const legacy: Record<string, string> = { card: "Card", khqr: "KHQR", transfer: "Bank transfer" };
  return PAYMENT_METHODS.find((m) => m.value === method)?.label || legacy[method] || method;
}
