"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Table2, TrendingUp } from "lucide-react";
import { api, money } from "../lib/api";
import { useT } from "../lib/preferences";
import type { ForecastRange, ForecastRangeMonth, RetrainResult } from "../lib/types";
import { Btn, Card, CardHeader, ErrorBanner, LoadingBlock, Select, useToast } from "./ui";

const ACTUAL = "#0369a1";   // recorded collections (closed months)
const FORECAST = "#38bdf8"; // forecast months: lighter, since they are less certain
const HORIZONS = [12, 24, 36];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function startMonth(): { year: number; month: number } {
  // Show the last two closed months for context, then the forecast.
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 2);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

const label = (m: ForecastRangeMonth) => `${MONTHS[m.month - 1]} ${String(m.year).slice(2)}`;
const value = (m: ForecastRangeMonth) => Number(m.actual_collected_usd ?? m.predicted_collected_usd);

/** Month-by-month collection outlook. Each forecast month feeds the next, and the model retrains
 *  itself on new data once a month (or on demand with "Retrain now"). */
export default function ForecastOutlook() {
  const t = useT();
  const { toast } = useToast();
  const [horizon, setHorizon] = useState(12);
  const [data, setData] = useState<ForecastRange | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [training, setTraining] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const load = useCallback(async () => {
    const { year, month } = startMonth();
    setLoading(true);
    try {
      setError("");
      setData(await api<ForecastRange>(`/api/v1/reports/forecast/range?year=${year}&month=${month}&months=${horizon + 2}`));
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : t("Forecast unavailable"));
    } finally { setLoading(false); }
  }, [horizon, t]);

  useEffect(() => { load(); }, [load]);

  const retrain = async () => {
    setTraining(true);
    try {
      const result = await api<RetrainResult>("/api/v1/reports/forecast/retrain", { method: "POST" });
      toast(t("Trained {version} on {rows} rows · {status}", {
        version: result.version ?? "",
        rows: result.sample_rows ?? 0,
        status: result.beats_baseline ? t("model in use") : t("baseline still more accurate"),
      }));
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("Retraining failed"), "error");
    } finally { setTraining(false); }
  };

  const months = data?.months ?? [];
  const max = Math.max(1, ...months.map((m) => Math.max(value(m), Number(m.expected_gross_usd))));
  const forecastTotal = months.filter((m) => m.is_forecast).slice(0, 12)
    .reduce((sum, m) => sum + Number(m.predicted_collected_usd), 0);
  const model = data?.model;
  const W = 720, H = 200, PAD_B = 22, PAD_T = 8;
  const slot = months.length ? W / months.length : W;
  const barW = Math.max(4, Math.min(28, slot - 4));
  const y = (v: number) => PAD_T + (H - PAD_T - PAD_B) * (1 - v / max);
  const active = hover !== null ? months[hover] : null;

  return (
    <Card>
      <CardHeader title="Collection outlook" subtitle="Month-by-month forecast; the model relearns from each closed month"
        action={<div className="flex items-center gap-2">
          <Select aria-label={t("Forecast horizon")} value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className="w-32">
            {HORIZONS.map((h) => <option key={h} value={h}>{t("{n} months", { n: h })}</option>)}
          </Select>
          <Btn size="sm" icon={<RefreshCw size={14} />} loading={training} onClick={retrain}>Retrain now</Btn>
        </div>} />
      {error ? <div className="p-5"><ErrorBanner message={error} onRetry={load} /></div>
        : loading || !data ? <LoadingBlock label="Calculating forecast…" /> : (
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
              <div>
                <p className="flex items-center gap-1.5 text-xs text-slate-500"><TrendingUp size={13} />{t("Next 12 months, predicted collected")}</p>
                <p className="num mt-1 text-2xl font-bold text-slate-900">{money(forecastTotal.toFixed(2))}</p>
              </div>
              <div className="flex items-center gap-4 pb-1 text-xs text-slate-600">
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: ACTUAL }} />{t("Collected")}</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: FORECAST }} />{t("Forecast")}</span>
                <span className="flex items-center gap-1.5"><span className="h-0 w-3 border-t-2 border-dashed border-slate-400" />{t("Expected gross")}</span>
              </div>
            </div>

            <div className="relative">
              <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full" role="img" aria-label={t("Collection outlook")}
                onMouseLeave={() => setHover(null)}>
                <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#cbd5e1" strokeWidth={1} />
                {months.map((m, i) => {
                  const cx = i * slot + slot / 2;
                  const v = value(m);
                  const top = y(v);
                  const gross = y(Number(m.expected_gross_usd));
                  const showLabel = months.length <= 14 || m.month === 1 || i === 0;
                  return (
                    <g key={`${m.year}-${m.month}`} onMouseEnter={() => setHover(i)}>
                      <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
                      <path d={`M${cx - barW / 2},${y(0)} V${top + 4} q0,-4 4,-4 H${cx + barW / 2 - 4} q4,0 4,4 V${y(0)} Z`}
                        fill={m.is_forecast ? FORECAST : ACTUAL} opacity={hover === null || hover === i ? 1 : 0.55} />
                      <line x1={cx - barW / 2 - 2} x2={cx + barW / 2 + 2} y1={gross} y2={gross} stroke="#94a3b8" strokeWidth={2} strokeDasharray="3 2" />
                      {showLabel && <text x={cx} y={H - 6} textAnchor="middle" className="fill-slate-400 text-[10px]">{label(m)}</text>}
                    </g>
                  );
                })}
              </svg>
              {active && (
                <div className="pointer-events-none absolute top-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md"
                  style={{ left: `${Math.min(80, ((hover! + 0.5) / months.length) * 100)}%` }}>
                  <p className="font-semibold text-slate-900">{label(active)} · {active.is_forecast ? t("Forecast") : t("Collected")}</p>
                  <p className="num text-slate-700">{money(String(value(active)))}</p>
                  {!active.is_forecast && <p className="num text-slate-500">{t("Forecast")}: {money(active.predicted_collected_usd)}</p>}
                  <p className="num text-slate-500">{t("Expected gross")}: {money(active.expected_gross_usd)}</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-400">
                {model?.version}{model?.estimator ? ` (${model.estimator})` : ""}
                {model?.history_start && ` · ${t("trained on {start} to {end}", { start: model.history_start.slice(0, 7), end: (model.history_end || "").slice(0, 7) })}`}
                {model?.sample_rows ? ` · ${model.sample_rows} ${t("rows")}` : ""}
                {` · ${data.method === "baseline" ? t("using 3-month average (model not yet more accurate)") : t("using trained model")}`}
                {` · ${t("Later months are less certain.")}`}
              </p>
              <Btn size="sm" variant="ghost" icon={<Table2 size={14} />} onClick={() => setShowTable((s) => !s)}>
                {showTable ? "Hide table" : "Show table"}
              </Btn>
            </div>

            {showTable && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-slate-400">
                    <th className="py-1.5 pr-4 font-semibold">{t("Month")}</th>
                    <th className="py-1.5 pr-4 text-right font-semibold">{t("Expected gross")}</th>
                    <th className="py-1.5 pr-4 text-right font-semibold">{t("Forecast")}</th>
                    <th className="py-1.5 text-right font-semibold">{t("Collected")}</th>
                  </tr></thead>
                  <tbody>
                    {months.map((m) => (
                      <tr key={`${m.year}-${m.month}`} className="border-t border-slate-100 text-slate-700">
                        <td className="py-1.5 pr-4">{label(m)}</td>
                        <td className="num py-1.5 pr-4 text-right">{money(m.expected_gross_usd)}</td>
                        <td className="num py-1.5 pr-4 text-right">{money(m.predicted_collected_usd)}</td>
                        <td className="num py-1.5 text-right">{m.actual_collected_usd ? money(m.actual_collected_usd) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
    </Card>
  );
}
