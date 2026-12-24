"""Retrain the collection forecaster on the market's own history.

Training data is rebuilt from the database: one row per entrance per *closed* month (a month
before the current one), with the same features the forecaster uses and the collected amount
as the target. Candidates are scored by expanding-window backtests (train on months before M,
predict M) against the naive baseline, the best one is fitted on all rows, and the result is
saved as the next model version. The forecaster always loads the newest version.

Retraining runs automatically once per calendar month, the first time a forecast is asked for
after a month closes, and can also be started by hand (POST /reports/forecast/retrain).
"""
from __future__ import annotations

import logging
import threading
from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.helpers import ENTRANCES, exchange_rate_khr
from app.ml import forecaster as fc
from app.models import RentCharge

log = logging.getLogger(__name__)

MIN_TRAIN_MONTHS = 2      # months in the first backtest's training window
MIN_BACKTEST_MONTHS = 1   # months that must be predicted out of sample
_lock = threading.Lock()
_skipped_for: fc.Month | None = None  # month in which an automatic retrain found too little data


class NotEnoughData(RuntimeError):
    pass


def _candidates() -> dict[str, Any]:
    from sklearn.linear_model import Lasso, Ridge

    return {
        "Ridge_alpha1": Ridge(alpha=1.0),
        "Ridge_alpha10": Ridge(alpha=10.0),
        "Ridge_alpha100": Ridge(alpha=100.0),
        "Lasso_alpha1": Lasso(alpha=1.0, max_iter=5000),
        "Lasso_alpha10": Lasso(alpha=10.0, max_iter=5000),
    }


def _pipeline(regressor, numeric: list[str]):
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler

    prep = ColumnTransformer([
        ("cat", OneHotEncoder(handle_unknown="ignore"), ["entrance"]),
        ("num", Pipeline([("imputer", SimpleImputer(strategy="median")), ("scaler", StandardScaler())]), numeric),
    ])
    return Pipeline([("prep", prep), ("reg", regressor)])


FEATURES = ["entrance", "month_num", "days_in_month", "active_leases", "avg_daily_rate_usd",
            "expected_gross", "lag_1m_collected", "lag_2m_collected", "rolling_3m_collected",
            "collection_ratio_lag1"]


def training_frame(db: Session, today: date | None = None):
    """Rows for every closed month that has charges and a previous month of collections."""
    import pandas as pd

    first_charge = db.scalar(select(func.min(RentCharge.charge_date)))
    if first_charge is None:
        raise NotEnoughData("No rent charges recorded yet")
    now = fc.current_month(today)
    last_closed = fc.shift_month(*now, -1)
    fx = exchange_rate_khr(db)
    start = (first_charge.year, first_charge.month)
    totals = fc.monthly_charge_totals(db, fc.month_bounds(*start)[0], fc.month_bounds(*last_closed)[1], fx)

    rows = []
    for step in range(fc.months_between(start, last_closed) + 1):
        year, month = fc.shift_month(*start, step)
        mk = fc.month_key(year, month)
        leases = fc.lease_stats(db, *fc.month_bounds(year, month), fx)
        for row, (key, *_) in zip(fc.feature_rows(totals, leases, year, month), ENTRANCES):
            actual = totals.get((key, mk))
            if actual is None or row["lag_1m_collected"] is None:
                continue
            rows.append({**row, "period": mk, "collected": float(actual["collected"])})
    frame = pd.DataFrame(rows)
    if frame.empty:
        raise NotEnoughData("Need at least two closed months of collections")
    return frame


def _backtest(frame, make_model) -> tuple[list[float], list[float], list[float]]:
    """Expanding window: for each month after the first MIN_TRAIN_MONTHS, train on earlier months."""
    periods = sorted(frame["period"].unique())
    actual, predicted, baseline = [], [], []
    for i in range(MIN_TRAIN_MONTHS, len(periods)):
        train = frame[frame["period"].isin(periods[:i])]
        test = frame[frame["period"] == periods[i]]
        model = make_model().fit(train[FEATURES], train["collected"])
        predicted.extend(model.predict(test[FEATURES]))
        actual.extend(test["collected"])
        baseline.extend(fc.baseline_prediction(r) for r in test.to_dict("records"))
    return actual, predicted, baseline


def train(db: Session, today: date | None = None) -> dict:
    """Train, evaluate and save the next model version. Returns the new model's summary."""
    import joblib
    import numpy as np
    import sklearn

    frame = training_frame(db, today)
    periods = sorted(frame["period"].unique())
    if len(periods) < MIN_TRAIN_MONTHS + MIN_BACKTEST_MONTHS:
        raise NotEnoughData(f"Need {MIN_TRAIN_MONTHS + MIN_BACKTEST_MONTHS} closed months with history; "
                            f"have {len(periods)}")
    numeric = [f for f in FEATURES if f != "entrance"]
    frame[numeric] = frame[numeric].astype(float)

    def mae(a, b) -> float:
        return float(np.mean(np.abs(np.asarray(a) - np.asarray(b))))

    scores = {}
    baseline_mae = None
    for name, regressor in _candidates().items():
        from sklearn.base import clone
        actual, predicted, baseline = _backtest(frame, lambda r=regressor: _pipeline(clone(r), numeric))
        scores[name] = (mae(actual, predicted), float(np.sqrt(np.mean((np.asarray(actual) - predicted) ** 2))))
        baseline_mae = mae(actual, baseline)

    best = min(scores, key=lambda n: scores[n][0])
    best_mae, best_rmse = scores[best]
    beats = best_mae < baseline_mae
    from sklearn.base import clone
    model = _pipeline(clone(_candidates()[best]), numeric).fit(frame[FEATURES], frame["collected"])

    files = fc.model_files()
    version = (files[-1][0] + 1) if files else 1
    bundle = {
        "model_version": f"{fc.MODEL_PREFIX}{version}",
        "selected_estimator": best,
        "model": model,
        "features": FEATURES,
        "history_start": f"{periods[0]}-01",
        "history_end": f"{periods[-1]}-01",
        "sample_rows": int(len(frame)),
        "cv_mae_usd": round(best_mae, 2),
        "cv_rmse_usd": round(best_rmse, 2),
        "baseline_cv_mae_usd": round(baseline_mae, 2),
        "beats_baseline": bool(beats),
        "recommended_status": "model" if beats else "baseline_fallback",
        "candidate_cv_mae_usd": {n: round(s[0], 2) for n, s in scores.items()},
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "trained_by": "app",
        "sklearn_version": sklearn.__version__,
    }
    path = fc.ARTIFACT_DIR / f"{fc.MODEL_PREFIX}{version}.joblib"
    tmp = path.with_suffix(".tmp")
    joblib.dump(bundle, tmp)
    tmp.replace(path)
    log.info("Trained %s (%s): MAE %.2f vs baseline %.2f", bundle["model_version"], best, best_mae, baseline_mae)
    return fc.model_info(bundle) | {"candidate_cv_mae_usd": bundle["candidate_cv_mae_usd"]}


def _trained_on(bundle: dict) -> date:
    stamp = bundle.get("trained_at")
    if stamp:
        return datetime.fromisoformat(stamp).date()
    return date.fromtimestamp(fc.latest_model_path().stat().st_mtime)


def needs_retrain(today: date | None = None) -> bool:
    """True when the newest model was trained before the current month began, i.e. at least
    one month has closed since, so there is new history to learn from."""
    today = today or date.today()
    try:
        bundle = fc.load_bundle()
    except fc.ForecastUnavailable:
        return not fc.model_files()  # no model at all: train the first one
    return _trained_on(bundle) < today.replace(day=1)


def retrain_if_due(db: Session, today: date | None = None) -> dict | None:
    """Automatic monthly retrain. Never raises: on failure the current model keeps serving."""
    global _skipped_for
    now = fc.current_month(today)
    if _skipped_for == now or not needs_retrain(today):
        return None
    if not _lock.acquire(blocking=False):
        return None  # another request is already retraining
    try:
        if not needs_retrain(today):
            return None
        return train(db, today)
    except NotEnoughData as exc:
        log.info("Automatic retrain skipped: %s", exc)
        _skipped_for = now
    except Exception:
        log.exception("Automatic retrain failed; keeping the current model")
        _skipped_for = now
    finally:
        _lock.release()
    return None


def retrain_now(db: Session) -> dict:
    with _lock:
        return train(db)
