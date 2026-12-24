"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Sparkles } from "lucide-react";
import { api, money } from "../lib/api";
import { useT } from "../lib/preferences";
import type { CollectionForecast as Forecast } from "../lib/types";
import { Card, CardHeader, ErrorBanner, Input, LoadingBlock } from "./ui";

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** Model forecast of rent collected per entrance for one billing month. Loads independently of
 *  the rest of the report so a missing model never blocks the page. */
export default function CollectionForecast() {
  const t = useT();
  const [month, setMonth] = useState(currentMonth());
  const [data, setData] = useState<Forecast | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [year, mon] = month.split("-").map(Number);
    if (!year || !mon) return;
    setLoading(true);
    try {
      setError("");
      setData(await api<Forecast>(`/api/v1/reports/forecast?year=${year}&month=${mon}`));
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : t("Forecast unavailable"));
    } finally { setLoading(false); }
  }, [month, t]);

  useEffect(() => { load(); }, [load]);

  const model = data?.model;
  const usingBaseline = data?.method === "baseline";
  // Accuracy of the figure actually shown: the baseline's error when falling back to it.
  const shownMae = usingBaseline ? model?.baseline_cv_mae_usd : model?.cv_mae_usd;
  const worseThanBaseline = !usingBaseline && model?.cv_mae_usd && model?.baseline_cv_mae_usd
    && Number(model.cv_mae_usd) > Number(model.baseline_cv_mae_usd);
  const pct = (predicted: string, gross: string) =>
    Number(gross) > 0 ? Math.round(Number(predicted) / Number(gross) * 1000) / 10 : 0;

  return (
    <Card>
      <CardHeader title="Collection forecast" subtitle="Predicted rent collected per entrance"
        action={<Input type="month" aria-label={t("Forecast month")} value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-40" />} />
      {error ? <div className="p-5"><ErrorBanner message={error} onRetry={load} /></div>
        : loading || !data ? <LoadingBlock label="Calculating forecast…" /> : (
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
              <div>
                <p className="flex items-center gap-1.5 text-xs text-slate-500"><Sparkles size={13} />{t("Predicted collected")}</p>
                <p className="num mt-1 text-2xl font-bold text-slate-900">{money(data.predicted_collected_usd)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{t("Expected gross")}</p>
                <p className="num mt-1 text-lg font-semibold text-slate-600">{money(data.expected_gross_usd)}</p>
              </div>
              <p className="pb-1 text-xs text-slate-500">
                <span className="num font-semibold text-emerald-700">{pct(data.predicted_collected_usd, data.expected_gross_usd)}%</span> {t("of expected gross")}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {data.entrances.map((e) => {
                const share = pct(e.predicted_collected_usd, e.expected_gross_usd);
                return (
                  <div key={e.key} className="rounded-xl border border-[#e2e8f0] p-4">
                    <p className="text-sm font-bold text-slate-900">{t(`${e.label} Entrance`)}</p>
                    <p className="num mt-2 text-xl font-bold text-slate-900">{money(e.predicted_collected_usd)}</p>
                    <p className="text-[11px] text-slate-500">{share}% · {t("Expected gross")} <span className="num">{money(e.expected_gross_usd)}</span></p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.min(share, 100)}%` }} /></div>
                  </div>
                );
              })}
            </div>

            {shownMae && (
              <p className="text-[11px] text-slate-400">
                {t("Typical error ±{mae} per entrance · trained on {start} to {end}", {
                  mae: money(shownMae),
                  start: (model?.history_start || "").slice(0, 7),
                  end: (model?.history_end || "").slice(0, 7),
                })}{model?.version ? ` · ${model.version}` : ""}{model?.estimator ? ` (${model.estimator})` : ""}
              </p>
            )}
            {usingBaseline && (
              <p className="flex items-start gap-1.5 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">
                <AlertTriangle size={14} className="mt-px shrink-0" />
                {t("The trained model did not beat a simple baseline, so these figures use the average collected over the last 3 months. Model estimate: {model}.", { model: money(data.entrances.reduce((sum, e) => sum + Number(e.model_predicted_usd), 0)) })}
              </p>
            )}
            {worseThanBaseline && (
              <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle size={14} className="mt-px shrink-0" />
                {t("This model is currently less accurate than a simple baseline (±{baseline}). Treat it as a rough guide.", { baseline: money(model!.baseline_cv_mae_usd) })}
              </p>
            )}
          </div>
        )}
    </Card>
  );
}
