"""Monthly rent-collection forecast per entrance, using the trained model in ML/artifacts.

Feature definitions follow psa_monthly_history.csv, the data the model was trained on:
- billed (expected_gross): sum of rent charges dated in the month, in USD.
- collected: amount paid against those charges (paid_amount), in USD, grouped by charge month.
"""
from __future__ import annotations

import calendar
from datetime import date
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.helpers import ENTRANCES, entrance_of, exchange_rate_khr, money, to_usd
from app.models import RentCharge, Stall, StallRental

MODEL_PATH = Path(__file__).resolve().parents[2] / "ML" / "artifacts" / "psa_collection_forecaster_v1.joblib"
ZERO = Decimal("0.00")


class ForecastUnavailable(RuntimeError):
    """Raised when the model file or the ML packages cannot be loaded."""


@lru_cache(maxsize=1)
def load_bundle() -> dict[str, Any]:
    try:
        import joblib
    except ImportError as exc:  # packages missing from the image
        raise ForecastUnavailable("ML packages are not installed; rebuild the backend image") from exc
    if not MODEL_PATH.exists():
        raise ForecastUnavailable(f"Model file not found: {MODEL_PATH.name}")
    try:
        bundle = joblib.load(MODEL_PATH)
    except Exception as exc:
        raise ForecastUnavailable(f"Could not load model: {exc}") from exc
    if not isinstance(bundle, dict) or "model" not in bundle or "features" not in bundle:
        raise ForecastUnavailable("Model file has an unexpected format")
    return bundle


def month_bounds(year: int, month: int) -> tuple[date, date]:
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def _monthly_charge_totals(db: Session, start: date, end: date, fx: Decimal) -> dict[tuple[str, str], dict]:
    """{(entrance_key, 'YYYY-MM'): {'billed': Decimal, 'collected': Decimal}} for charges in [start, end]."""
    rows = db.execute(
        select(RentCharge.charge_date, RentCharge.amount, RentCharge.paid_amount,
               RentCharge.currency, Stall.stall_code)
        .join(StallRental, RentCharge.rental_id == StallRental.id)
        .join(Stall, StallRental.stall_id == Stall.id)
        .where(RentCharge.charge_date >= start, RentCharge.charge_date <= end)
    ).all()
    totals: dict[tuple[str, str], dict] = {}
    for charge_date, amount, paid, currency, code in rows:
        key = entrance_of(code)
        if key is None:
            continue
        bucket = totals.setdefault((key, charge_date.strftime("%Y-%m")), {"billed": ZERO, "collected": ZERO})
        bucket["billed"] += to_usd(amount, currency, fx)
        bucket["collected"] += to_usd(paid, currency, fx)
    return totals


def _lease_stats(db: Session, month_start: date, month_end: date, fx: Decimal) -> dict[str, dict]:
    """Per entrance: leases active in the month, their mean daily rate, and their projected gross."""
    rows = db.execute(
        select(StallRental, Stall.stall_code)
        .join(Stall, StallRental.stall_id == Stall.id)
        .where(StallRental.start_date <= month_end,
               StallRental.end_date.is_(None) | (StallRental.end_date >= month_start))
    ).all()
    stats = {key: {"leases": 0, "rate_sum": ZERO, "projected": ZERO} for key, *_ in ENTRANCES}
    for lease, code in rows:
        key = entrance_of(code)
        # Same rule as the dashboard: open-ended leases that are no longer active do not count.
        if key is None or (lease.status != "active" and lease.end_date is None):
            continue
        first = max(lease.start_date, month_start)
        last = min(lease.end_date, month_end) if lease.end_date else month_end
        days = (last - first).days + 1
        if days <= 0:
            continue
        rate = to_usd(lease.daily_rate, lease.currency, fx)
        stats[key]["leases"] += 1
        stats[key]["rate_sum"] += rate
        stats[key]["projected"] += rate * days
    return stats


def build_features(db: Session, year: int, month: int) -> list[dict]:
    """One feature row per entrance for the target month. Missing history is left as None
    so the model's median imputer fills it."""
    fx = exchange_rate_khr(db)
    month_start, month_end = month_bounds(year, month)
    history_start = month_bounds(*_shift_month(year, month, -3))[0]
    totals = _monthly_charge_totals(db, history_start, month_end, fx)
    leases = _lease_stats(db, month_start, month_end, fx)
    prior = [f"{y:04d}-{m:02d}" for y, m in (_shift_month(year, month, -k) for k in (1, 2, 3))]
    target = f"{year:04d}-{month:02d}"

    rows = []
    for key, label, *_ in ENTRANCES:
        def collected(month_key: str) -> float | None:
            bucket = totals.get((key, month_key))
            return float(bucket["collected"]) if bucket else None

        lags = [collected(m) for m in prior]
        known = [v for v in lags if v is not None]
        lag1_bucket = totals.get((key, prior[0]))
        ratio = (float(lag1_bucket["collected"] / lag1_bucket["billed"])
                 if lag1_bucket and lag1_bucket["billed"] > 0 else None)
        # Billed charges are generated ahead for the whole month; fall back to the lease projection
        # when the target month has no charges yet.
        target_bucket = totals.get((key, target))
        expected_gross = target_bucket["billed"] if target_bucket and target_bucket["billed"] > 0 \
            else leases[key]["projected"]
        n = leases[key]["leases"]
        rows.append({
            "entrance": label,
            "month_num": month,
            "days_in_month": month_end.day,
            "active_leases": n,
            "avg_daily_rate_usd": float(leases[key]["rate_sum"] / n) if n else None,
            "expected_gross": float(money(expected_gross)),
            "lag_1m_collected": lags[0],
            "lag_2m_collected": lags[1],
            "rolling_3m_collected": sum(known) / len(known) if known else None,
            "collection_ratio_lag1": ratio,
        })
    return rows


def use_baseline(bundle: dict[str, Any]) -> bool:
    """The training run records whether the model beat the naive baseline in cross-validation.
    When it did not, it recommends 'baseline_fallback' and the baseline figure is served."""
    status = bundle.get("recommended_status")
    if status is not None:
        return status == "baseline_fallback"
    beats = bundle.get("beats_baseline")
    return beats is not None and not bool(beats)


def baseline_prediction(row: dict) -> float:
    """Naive forecast: average collected over the last 3 months, else last month, else expected gross."""
    for name in ("rolling_3m_collected", "lag_1m_collected", "expected_gross"):
        value = row.get(name)
        if value is not None:
            return float(value)
    return 0.0


def forecast_month(db: Session, year: int, month: int) -> dict:
    bundle = load_bundle()
    import numpy as np
    import pandas as pd

    rows = build_features(db, year, month)
    features = bundle["features"]
    frame = pd.DataFrame(rows, columns=features).astype({c: float for c in features if c != "entrance"})
    predictions = bundle["model"].predict(frame)
    method = "baseline" if use_baseline(bundle) else "model"

    def clean(value: float) -> Decimal:
        return money(max(float(value), 0.0)) if np.isfinite(value) else ZERO

    entrances = []
    total = ZERO
    for row, (key, *_), value in zip(rows, ENTRANCES, predictions):
        model_value = clean(value)
        baseline_value = clean(baseline_prediction(row))
        predicted = baseline_value if method == "baseline" else model_value
        total += predicted
        entrances.append({
            "key": key,
            "label": row["entrance"],
            "predicted_collected_usd": str(predicted),
            "model_predicted_usd": str(model_value),
            "baseline_predicted_usd": str(baseline_value),
            "expected_gross_usd": str(money(row["expected_gross"])),
            "inputs": row,
        })

    def metric(name: str) -> str | None:
        value = bundle.get(name)
        return str(money(value)) if value is not None else None

    return {
        "year": year,
        "month": month,
        "predicted_collected_usd": str(money(total)),
        "expected_gross_usd": str(money(sum((Decimal(e["expected_gross_usd"]) for e in entrances), ZERO))),
        "method": method,
        "entrances": entrances,
        "model": {
            "version": bundle.get("model_version"),
            "estimator": bundle.get("selected_estimator"),
            "sample_rows": int(bundle["sample_rows"]) if bundle.get("sample_rows") is not None else None,
            "beats_baseline": bool(bundle["beats_baseline"]) if bundle.get("beats_baseline") is not None else None,
            "recommended_status": bundle.get("recommended_status"),
            "history_start": bundle.get("history_start"),
            "history_end": bundle.get("history_end"),
            "cv_mae_usd": metric("cv_mae_usd"),
            "cv_rmse_usd": metric("cv_rmse_usd"),
            "baseline_cv_mae_usd": metric("baseline_cv_mae_usd"),
        },
    }
