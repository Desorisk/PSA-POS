"""Monthly rent-collection forecast per entrance, using the newest trained model in ML/artifacts.

Feature definitions follow psa_monthly_history.csv, the data the first model was trained on:
- billed (expected_gross): sum of rent charges dated in the month, in USD.
- collected: amount paid against those charges (paid_amount), in USD, grouped by charge month.

Months before the current one are "closed": their collected figures are final and are used as
history. From the current month on, figures are forecast one month at a time, and each forecast
becomes the lag history of the next month, so the horizon can run a year or more ahead.
"""
from __future__ import annotations

import calendar
import re
from datetime import date
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.helpers import ENTRANCES, entrance_of, exchange_rate_khr, money, to_usd
from app.models import RentCharge, Stall, StallRental

ARTIFACT_DIR = Path(__file__).resolve().parents[2] / "ML" / "artifacts"
MODEL_PREFIX = "psa_collection_forecaster_v"
ZERO = Decimal("0.00")
MAX_HORIZON = 36


class ForecastUnavailable(RuntimeError):
    """Raised when the model file or the ML packages cannot be loaded."""


# ---------------------------------------------------------------- model files

def model_files() -> list[tuple[int, Path]]:
    """(version number, path) of every model artifact, oldest first."""
    found = []
    for path in ARTIFACT_DIR.glob(f"{MODEL_PREFIX}*.joblib"):
        match = re.fullmatch(rf"{MODEL_PREFIX}(\d+)\.joblib", path.name)
        if match:
            found.append((int(match.group(1)), path))
    return sorted(found)


def latest_model_path() -> Path:
    files = model_files()
    if not files:
        raise ForecastUnavailable(f"No model file found in {ARTIFACT_DIR.name}/")
    return files[-1][1]


@lru_cache(maxsize=4)
def _load(path: str, mtime: float) -> dict[str, Any]:
    try:
        import joblib
    except ImportError as exc:  # packages missing from the image
        raise ForecastUnavailable("ML packages are not installed; rebuild the backend image") from exc
    try:
        bundle = joblib.load(path)
    except Exception as exc:
        raise ForecastUnavailable(f"Could not load model: {exc}") from exc
    if not isinstance(bundle, dict) or "model" not in bundle or "features" not in bundle:
        raise ForecastUnavailable("Model file has an unexpected format")
    return bundle


def load_bundle() -> dict[str, Any]:
    """The newest model bundle; reloaded automatically when a newer file appears."""
    path = latest_model_path()
    return _load(str(path), path.stat().st_mtime)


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


# ---------------------------------------------------------------- months

Month = tuple[int, int]


def month_bounds(year: int, month: int) -> tuple[date, date]:
    return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])


def shift_month(year: int, month: int, delta: int) -> Month:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def month_key(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def current_month(today: date | None = None) -> Month:
    today = today or date.today()
    return today.year, today.month


def months_between(start: Month, end: Month) -> int:
    return (end[0] * 12 + end[1]) - (start[0] * 12 + start[1])


# ---------------------------------------------------------------- data

def monthly_charge_totals(db: Session, start: date, end: date, fx: Decimal) -> dict[tuple[str, str], dict]:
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


def lease_stats(db: Session, month_start: date, month_end: date, fx: Decimal) -> dict[str, dict]:
    """Per entrance: leases active in the month, their mean daily rate, and their projected gross.
    For future months this assumes today's leases continue until their recorded end date."""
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


def feature_rows(totals: dict, leases: dict, year: int, month: int) -> list[dict]:
    """One feature row per entrance for the target month. Missing history is left as None
    so the model's median imputer fills it."""
    _, month_end = month_bounds(year, month)
    prior = [month_key(*shift_month(year, month, -k)) for k in (1, 2, 3)]
    target = month_key(year, month)

    rows = []
    for key, label, *_ in ENTRANCES:
        def collected(mk: str) -> float | None:
            bucket = totals.get((key, mk))
            return float(bucket["collected"]) if bucket else None

        lags = [collected(mk) for mk in prior]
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


def build_features(db: Session, year: int, month: int) -> list[dict]:
    """Feature rows for one month from recorded data only (used for training on closed months)."""
    fx = exchange_rate_khr(db)
    month_start, month_end = month_bounds(year, month)
    totals = monthly_charge_totals(db, month_bounds(*shift_month(year, month, -3))[0], month_end, fx)
    return feature_rows(totals, lease_stats(db, month_start, month_end, fx), year, month)


# ---------------------------------------------------------------- prediction

def _predict(bundle: dict, rows: list[dict]):
    import pandas as pd

    features = bundle["features"]
    frame = pd.DataFrame(rows, columns=features).astype({c: float for c in features if c != "entrance"})
    return bundle["model"].predict(frame)


def _clean(value: float) -> Decimal:
    import math
    return money(max(float(value), 0.0)) if math.isfinite(float(value)) else ZERO


def model_info(bundle: dict) -> dict:
    def metric(name: str) -> str | None:
        value = bundle.get(name)
        return str(money(value)) if value is not None else None

    return {
        "version": bundle.get("model_version"),
        "estimator": bundle.get("selected_estimator"),
        "sample_rows": int(bundle["sample_rows"]) if bundle.get("sample_rows") is not None else None,
        "beats_baseline": bool(bundle["beats_baseline"]) if bundle.get("beats_baseline") is not None else None,
        "recommended_status": bundle.get("recommended_status"),
        "trained_at": bundle.get("trained_at"),
        "history_start": bundle.get("history_start"),
        "history_end": bundle.get("history_end"),
        "cv_mae_usd": metric("cv_mae_usd"),
        "cv_rmse_usd": metric("cv_rmse_usd"),
        "baseline_cv_mae_usd": metric("baseline_cv_mae_usd"),
    }


def forecast_range(db: Session, start: Month, months: int, today: date | None = None) -> dict:
    """Forecast `months` consecutive months from `start`. A target month after the current month
    is reached by forecasting every month in between, feeding each forecast forward as history."""
    if not 1 <= months <= MAX_HORIZON:
        raise ValueError(f"Choose between 1 and {MAX_HORIZON} months")
    bundle = load_bundle()
    method = "baseline" if use_baseline(bundle) else "model"
    now = current_month(today)
    fx = exchange_rate_khr(db)

    # Forecasting starts no later than the current month so that future lags are forecasts,
    # never the partial collections of a month that is still open.
    first = start if months_between(start, now) >= 0 else now
    last = shift_month(*start, months - 1)
    totals = monthly_charge_totals(db, month_bounds(*shift_month(*first, -3))[0], month_bounds(*last)[1], fx)

    results = []
    for step in range(months_between(first, last) + 1):
        year, month = shift_month(*first, step)
        mk = month_key(year, month)
        is_open = months_between((year, month), now) <= 0
        rows = feature_rows(totals, lease_stats(db, *month_bounds(year, month), fx), year, month)
        predictions = _predict(bundle, rows)

        entrances = []
        total = gross_total = ZERO
        for row, (key, *_), value in zip(rows, ENTRANCES, predictions):
            model_value = _clean(value)
            baseline_value = _clean(baseline_prediction(row))
            predicted = baseline_value if method == "baseline" else model_value
            gross = money(row["expected_gross"])
            actual = totals.get((key, mk))
            entrances.append({
                "key": key,
                "label": row["entrance"],
                "predicted_collected_usd": str(predicted),
                "model_predicted_usd": str(model_value),
                "baseline_predicted_usd": str(baseline_value),
                "expected_gross_usd": str(gross),
                "actual_collected_usd": None if is_open or not actual else str(money(actual["collected"])),
                "inputs": row,
            })
            total += predicted
            gross_total += gross
            if is_open:
                # The forecast stands in for this month's collections in later months' lags.
                totals[(key, mk)] = {"billed": gross, "collected": predicted}

        if months_between(start, (year, month)) >= 0:
            closed_actuals = [Decimal(e["actual_collected_usd"]) for e in entrances if e["actual_collected_usd"]]
            results.append({
                "year": year,
                "month": month,
                "is_forecast": is_open,
                "predicted_collected_usd": str(money(total)),
                "expected_gross_usd": str(money(gross_total)),
                "actual_collected_usd": str(money(sum(closed_actuals, ZERO))) if closed_actuals else None,
                "entrances": entrances,
            })

    return {"method": method, "months": results, "model": model_info(bundle)}


def forecast_month(db: Session, year: int, month: int) -> dict:
    """Forecast for a single month, with the same response shape as before."""
    result = forecast_range(db, (year, month), 1)
    only = result["months"][0]
    return {
        "year": only["year"],
        "month": only["month"],
        "predicted_collected_usd": only["predicted_collected_usd"],
        "expected_gross_usd": only["expected_gross_usd"],
        "method": result["method"],
        "entrances": only["entrances"],
        "model": result["model"],
    }
