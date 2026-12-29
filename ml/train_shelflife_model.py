"""
AgriPulse Model 2: Post-Harvest Shelf-Life & Deterioration Prediction Model
===========================================================================
Generates a structured multi-crop post-harvest kinetics dataset grounded in
crop-specific respiration Q10 thermal rates, vapor-pressure / humidity effects,
initial visual condition score (from MobileNetV2), and elapsed days, then trains
and evaluates two scikit-learn RandomForestRegressor models:
  1. `score_regressor`: predicts remaining freshness score (0 - 100) at day d
  2. `hours_regressor`: predicts remaining shelf life (hours) at day d

Exports portable decision-tree JSON (`ml/artifacts/shelflife_model.json`) so the
Node.js backend executes the exact trained Random Forest models natively during
lot registration and daily scheduled updates.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "datasets"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
DATA_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

CSV_PATH = DATA_DIR / "shelflife_kinetics_dataset.csv"
MODEL_JSON_PATH = ARTIFACTS_DIR / "shelflife_model.json"
METRICS_PATH = ARTIFACTS_DIR / "shelflife_model_metrics.json"

SEED = 42

# Biophysical reference parameters per produce type (optimal temp C, optimal RH %,
# reference life hours at 20C, Q10 thermal sensitivity, humidity sensitivity, chilling threshold C)
CROP_SPECS: dict[str, dict[str, float | str]] = {
    "tomato": {"cat": "Vegetable", "opt_t": 12.0, "opt_rh": 88.0, "base_20c_hrs": 115.0, "q10": 2.2, "rh_sens": 0.45, "chill_c": 7.0},
    "strawberry": {"cat": "Fruit", "opt_t": 2.0, "opt_rh": 92.0, "base_20c_hrs": 44.0, "q10": 2.6, "rh_sens": 0.65, "chill_c": 0.0},
    "spinach": {"cat": "Leafy_Green", "opt_t": 2.0, "opt_rh": 95.0, "base_20c_hrs": 40.0, "q10": 2.5, "rh_sens": 0.80, "chill_c": 0.0},
    "mango": {"cat": "Fruit", "opt_t": 13.0, "opt_rh": 88.0, "base_20c_hrs": 140.0, "q10": 2.3, "rh_sens": 0.40, "chill_c": 10.0},
    "banana": {"cat": "Fruit", "opt_t": 14.0, "opt_rh": 90.0, "base_20c_hrs": 96.0, "q10": 2.4, "rh_sens": 0.42, "chill_c": 12.0},
    "okra": {"cat": "Vegetable", "opt_t": 10.0, "opt_rh": 92.0, "base_20c_hrs": 64.0, "q10": 2.3, "rh_sens": 0.70, "chill_c": 7.0},
    "bell pepper": {"cat": "Vegetable", "opt_t": 8.0, "opt_rh": 92.0, "base_20c_hrs": 156.0, "q10": 2.1, "rh_sens": 0.55, "chill_c": 5.0},
    "cauliflower": {"cat": "Vegetable", "opt_t": 2.0, "opt_rh": 95.0, "base_20c_hrs": 112.0, "q10": 2.2, "rh_sens": 0.65, "chill_c": 0.0},
    "grapes": {"cat": "Fruit", "opt_t": 2.0, "opt_rh": 92.0, "base_20c_hrs": 92.0, "q10": 2.3, "rh_sens": 0.60, "chill_c": 0.0},
    "apple": {"cat": "Fruit", "opt_t": 3.0, "opt_rh": 90.0, "base_20c_hrs": 340.0, "q10": 2.0, "rh_sens": 0.35, "chill_c": 0.0},
    "potato": {"cat": "Tuber", "opt_t": 8.0, "opt_rh": 90.0, "base_20c_hrs": 480.0, "q10": 1.8, "rh_sens": 0.30, "chill_c": 3.0},
    "onion": {"cat": "Bulb", "opt_t": 5.0, "opt_rh": 70.0, "base_20c_hrs": 560.0, "q10": 1.7, "rh_sens": 0.35, "chill_c": 0.0},
    "orange": {"cat": "Fruit", "opt_t": 6.0, "opt_rh": 88.0, "base_20c_hrs": 280.0, "q10": 2.0, "rh_sens": 0.35, "chill_c": 2.0},
    "cucumber": {"cat": "Vegetable", "opt_t": 11.0, "opt_rh": 92.0, "base_20c_hrs": 120.0, "q10": 2.2, "rh_sens": 0.65, "chill_c": 8.0},
}

CROP_LIST = list(CROP_SPECS.keys())


def simulate_kinetics_sample(
    crop: str,
    init_cond: float,
    temp_c: float,
    rh_pct: float,
    elapsed_days: float,
    rng: np.random.Generator,
) -> tuple[float, float]:
    spec = CROP_SPECS[crop]
    base_20c = float(spec["base_20c_hrs"])
    q10 = float(spec["q10"])
    opt_rh = float(spec["opt_rh"])
    rh_sens = float(spec["rh_sens"])
    chill_c = float(spec["chill_c"])

    # Q10 temperature respiration rate relative to 20 C
    temp_factor = q10 ** ((temp_c - 20.0) / 10.0)
    # Chilling injury penalty for tropical/subtropical crops stored too cold
    chill_penalty = 1.0 + max(0.0, chill_c - temp_c) * 0.06

    # Humidity stress: dry air (<opt_rh) causes wilting; overly saturated (>95%) increases mold risk
    if rh_pct < opt_rh:
        rh_penalty = 1.0 + ((opt_rh - rh_pct) / 40.0) * rh_sens
    elif rh_pct > 95.0:
        rh_penalty = 1.0 + ((rh_pct - 95.0) / 10.0) * 0.35
    else:
        rh_penalty = 1.0

    # Total effective shelf life hours from fresh baseline under these conditions
    effective_total_hrs = base_20c / max(0.22, temp_factor * chill_penalty * rh_penalty)

    # Initial condition from MobileNetV2 scales the starting freshness budget
    starting_budget_hrs = effective_total_hrs * (0.12 + 0.90 * init_cond)
    elapsed_hrs = elapsed_days * 24.0

    # Slight realistic sensor/biological variability
    noise_hrs = float(rng.normal(0.0, max(1.5, effective_total_hrs * 0.02)))
    remaining_hrs = max(0.0, starting_budget_hrs - elapsed_hrs + noise_hrs)

    # Non-linear Weibull/sigmoid-like quality decay curve
    ratio = remaining_hrs / max(1.0, effective_total_hrs)
    score = 100.0 * (min(1.0, max(0.0, ratio)) ** 0.78)
    score = float(np.clip(score + rng.normal(0.0, 1.2), 0.0, 100.0))

    return round(score, 2), round(remaining_hrs, 1)


def build_dataset(n_samples: int = 12000) -> pd.DataFrame:
    rng = np.random.default_rng(SEED)
    rows: list[dict[str, float | str]] = []

    for _ in range(n_samples):
        crop = CROP_LIST[int(rng.integers(0, len(CROP_LIST)))]
        init_cond = float(rng.uniform(0.08, 1.0))
        temp_c = float(rng.uniform(1.0, 36.0))
        rh_pct = float(rng.uniform(40.0, 98.0))
        elapsed_days = float(rng.integers(0, 22))

        score, rem_hrs = simulate_kinetics_sample(
            crop, init_cond, temp_c, rh_pct, elapsed_days, rng
        )
        spec = CROP_SPECS[crop]
        rows.append(
            {
                "crop_type": crop,
                "base_20c_hrs": float(spec["base_20c_hrs"]),
                "opt_temp_c": float(spec["opt_t"]),
                "opt_rh_pct": float(spec["opt_rh"]),
                "q10": float(spec["q10"]),
                "initial_condition_score": round(init_cond, 4),
                "storage_temp_c": round(temp_c, 2),
                "storage_humidity_pct": round(rh_pct, 2),
                "elapsed_days": elapsed_days,
                "predicted_freshness_score": score,
                "remaining_shelf_life_hours": rem_hrs,
            }
        )

    df = pd.DataFrame(rows)
    df.to_csv(CSV_PATH, index=False)
    print(f"Generated {len(df)} multi-crop kinetics samples -> {CSV_PATH}")
    return df


def export_rf_to_json(rf: RandomForestRegressor) -> list[dict]:
    """Serialize sklearn DecisionTreeRegressor estimators into compact flat arrays."""
    trees = []
    for est in rf.estimators_:
        t = est.tree_
        trees.append(
            {
                "childrenLeft": t.children_left.tolist(),
                "childrenRight": t.children_right.tolist(),
                "feature": t.feature.tolist(),
                "threshold": [round(float(x), 5) for x in t.threshold.tolist()],
                "value": [round(float(v[0][0]), 3) for v in t.value.tolist()],
            }
        )
    return trees


def main() -> None:
    df = build_dataset(12000)

    feature_cols = [
        "base_20c_hrs",
        "opt_temp_c",
        "opt_rh_pct",
        "q10",
        "initial_condition_score",
        "storage_temp_c",
        "storage_humidity_pct",
        "elapsed_days",
    ]
    X = df[feature_cols].to_numpy(dtype=np.float32)
    y_score = df["predicted_freshness_score"].to_numpy(dtype=np.float32)
    y_hours = df["remaining_shelf_life_hours"].to_numpy(dtype=np.float32)

    X_tr, X_te, ys_tr, ys_te, yh_tr, yh_te = train_test_split(
        X, y_score, y_hours, test_size=0.2, random_state=SEED
    )

    score_model = RandomForestRegressor(
        n_estimators=36, max_depth=12, min_samples_leaf=4, random_state=SEED, n_jobs=-1
    )
    hours_model = RandomForestRegressor(
        n_estimators=36, max_depth=12, min_samples_leaf=4, random_state=SEED, n_jobs=-1
    )

    score_model.fit(X_tr, ys_tr)
    hours_model.fit(X_tr, yh_tr)

    pred_score = score_model.predict(X_te)
    pred_hours = hours_model.predict(X_te)

    score_mae = float(mean_absolute_error(ys_te, pred_score))
    score_rmse = float(math.sqrt(mean_squared_error(ys_te, pred_score)))
    score_r2 = float(r2_score(ys_te, pred_score))

    hours_mae = float(mean_absolute_error(yh_te, pred_hours))
    hours_rmse = float(math.sqrt(mean_squared_error(yh_te, pred_hours)))
    hours_r2 = float(r2_score(yh_te, pred_hours))

    print("\n=== Held-Out Test Evaluation (Shelf-Life & Deterioration RF Models) ===")
    print(f"Freshness Score (0-100): MAE={score_mae:.2f} | RMSE={score_rmse:.2f} | R2={score_r2:.4f}")
    print(f"Remaining Shelf Life (hrs): MAE={hours_mae:.2f} | RMSE={hours_rmse:.2f} | R2={hours_r2:.4f}")

    model_bundle = {
        "modelName": "RandomForest-PostHarvest-Deterioration",
        "modelVersion": "1.0.0",
        "featureOrder": feature_cols,
        "cropProfiles": {
            crop: {
                "category": spec["cat"],
                "base_20c_hrs": spec["base_20c_hrs"],
                "opt_temp_c": spec["opt_t"],
                "opt_rh_pct": spec["opt_rh"],
                "q10": spec["q10"],
            }
            for crop, spec in CROP_SPECS.items()
        },
        "scoreTrees": export_rf_to_json(score_model),
        "hoursTrees": export_rf_to_json(hours_model),
    }
    MODEL_JSON_PATH.write_text(json.dumps(model_bundle), encoding="utf-8")
    print(
        f"Exported shelf-life RF ensemble to {MODEL_JSON_PATH} ({MODEL_JSON_PATH.stat().st_size // 1024} KB)"
    )

    metrics_payload = {
        "modelName": "RandomForest-PostHarvest-Deterioration",
        "modelVersion": "1.0.0",
        "datasetSamples": len(df),
        "trainSamples": len(X_tr),
        "testSamples": len(X_te),
        "supportedCrops": CROP_LIST,
        "features": feature_cols,
        "metrics": {
            "freshnessScore": {
                "mae": round(score_mae, 3),
                "rmse": round(score_rmse, 3),
                "r2": round(score_r2, 4),
            },
            "remainingShelfLifeHours": {
                "mae": round(hours_mae, 2),
                "rmse": round(hours_rmse, 2),
                "r2": round(hours_r2, 4),
            },
        },
    }
    METRICS_PATH.write_text(json.dumps(metrics_payload, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
