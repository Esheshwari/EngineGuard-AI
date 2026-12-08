import hashlib
import os
from typing import Any, Dict, List, Tuple
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor, IsolationForest, RandomForestRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.preprocessing import StandardScaler

CMAPSS_COLUMNS = [
    "unit_number",
    "operational_cycle",
    "op_setting_1",
    "op_setting_2",
    "op_setting_3",
    *[f"s{i}" for i in range(1, 22)],
]

INFORMATIVE_SENSORS = ["s2", "s3", "s4", "s7", "s8", "s9", "s11", "s12", "s13", "s14", "s15", "s17", "s20", "s21"]


def parse_cmapss_dataframe(raw_bytes: bytes) -> Tuple[pd.DataFrame, str, Dict[str, Any]]:
    file_hash = hashlib.sha256(raw_bytes).hexdigest()
    text = raw_bytes.decode("utf-8", errors="replace")
    rows: List[List[float]] = []
    missing_rows = 0
    malformed_rows = 0

    for idx, line in enumerate(text.splitlines()):
        stripped = line.strip()
        if not stripped:
            continue
        if idx == 0 and any(ch.isalpha() for ch in stripped):
            continue
        parts = [p.strip() for p in (stripped.split(",") if "," in stripped else stripped.split())]
        if len(parts) < 26:
            malformed_rows += 1
            continue
        try:
            vals = [float(x) for x in parts[:26]]
        except ValueError:
            missing_rows += 1
            continue
        if any(not np.isfinite(v) for v in vals):
            missing_rows += 1
            continue
        rows.append(vals)

    if not rows:
        raise ValueError("No valid 26-column NASA C-MAPSS rows found.")

    df = pd.DataFrame(rows, columns=CMAPSS_COLUMNS)
    df["unit_number"] = df["unit_number"].astype(int)
    df["operational_cycle"] = df["operational_cycle"].astype(int)

    before_dedup = len(df)
    df = df.drop_duplicates(subset=["unit_number", "operational_cycle"]).sort_values(
        ["unit_number", "operational_cycle"]
    )
    duplicate_rows = before_dedup - len(df)

    sensor_cols = [f"s{i}" for i in range(1, 22)]
    stds = df[sensor_cols].std()
    informative = [c for c in sensor_cols if stds[c] > 1e-6]
    constant = [c for c in sensor_cols if stds[c] <= 1e-6]

    summary = {
        "validRecords": int(len(df)),
        "missingValueRows": int(missing_rows),
        "duplicateRowsRemoved": int(duplicate_rows),
        "malformedRows": int(malformed_rows),
        "engineCount": int(df["unit_number"].nunique()),
        "informativeSensors": informative,
        "constantSensors": constant,
    }
    return df.reset_index(drop=True), file_hash, summary


def engineer_rolling_features(df: pd.DataFrame, active_sensors: List[str]) -> Tuple[pd.DataFrame, List[str]]:
    df = df.sort_values(["unit_number", "operational_cycle"]).copy()
    max_cycles = df.groupby("unit_number")["operational_cycle"].transform("max")
    df["rul"] = np.clip(max_cycles - df["operational_cycle"], 0, 125)
    df["cycle_norm"] = df["operational_cycle"] / np.maximum(1, max_cycles)

    feature_cols = ["cycle_norm"]
    for s in active_sensors:
        grp = df.groupby("unit_number")[s]
        df[f"{s}_ma5"] = grp.transform(lambda x: x.rolling(5, min_periods=1).mean())
        df[f"{s}_std5"] = grp.transform(lambda x: x.rolling(5, min_periods=1).std().fillna(0.0))
        df[f"{s}_slope10"] = grp.transform(lambda x: (x - x.shift(9).fillna(x.iloc[0])) / 9.0)
        feature_cols.extend([s, f"{s}_ma5", f"{s}_std5", f"{s}_slope10"])

    return df, feature_cols


def train_rul_models(dataset_id: int, df: pd.DataFrame, artifact_dir: str) -> List[Dict[str, Any]]:
    os.makedirs(artifact_dir, exist_ok=True)
    active_sensors = [s for s in INFORMATIVE_SENSORS if df[s].std() > 1e-6]
    feat_df, feature_cols = engineer_rolling_features(df, active_sensors)

    engine_ids = sorted(feat_df["unit_number"].unique())
    split_idx = max(1, min(len(engine_ids) - 1, int(len(engine_ids) * 0.75)))
    train_units = set(engine_ids[:split_idx])
    val_units = set(engine_ids[split_idx:])

    train_df = feat_df[feat_df["unit_number"].isin(train_units)]
    val_df = feat_df[feat_df["unit_number"].isin(val_units)]
    if val_df.empty:
        val_df = feat_df.iloc[int(len(feat_df) * 0.75) :]

    scaler = StandardScaler()
    X_train = scaler.fit_transform(train_df[feature_cols])
    y_train = train_df["rul"].values
    X_val = scaler.transform(val_df[feature_cols])
    y_val = val_df["rul"].values

    models = [
        ("Random Forest Regressor", "rf", RandomForestRegressor(n_estimators=120, max_depth=12, random_state=42, n_jobs=-1)),
        ("Gradient Boosting Regressor", "gb", GradientBoostingRegressor(n_estimators=120, max_depth=4, learning_rate=0.08, random_state=42)),
    ]

    results = []
    for name, tag, estimator in models:
        estimator.fit(X_train, y_train)
        preds = np.clip(estimator.predict(X_val), 0, 125)
        rmse = float(np.sqrt(mean_squared_error(y_val, preds)))
        mae = float(mean_absolute_error(y_val, preds))
        r2 = float(r2_score(y_val, preds))

        artifact_path = os.path.join(artifact_dir, f"dataset_{dataset_id}_{tag}.joblib")
        joblib.dump({"model": estimator, "scaler": scaler, "features": feature_cols, "active_sensors": active_sensors}, artifact_path)

        results.append(
            {
                "model_name": name,
                "model_version": f"v1.0.{tag}",
                "rmse": round(rmse, 4),
                "mae": round(mae, 4),
                "r2_score": round(r2, 4),
                "train_engines": len(train_units),
                "val_engines": max(1, len(val_units)),
            }
        )
    return results


def detect_anomalies_isolation_forest(engine_df: pd.DataFrame, contamination: float = 0.05) -> List[Dict[str, Any]]:
    active_sensors = [s for s in INFORMATIVE_SENSORS if engine_df[s].std() > 1e-6]
    if len(engine_df) < 12 or not active_sensors:
        return []

    engine_df = engine_df.sort_values("operational_cycle").reset_index(drop=True)
    baseline = engine_df.iloc[: max(15, int(len(engine_df) * 0.3))]
    means = baseline[active_sensors].mean()
    stds = baseline[active_sensors].std().replace(0, 1e-4)

    X_z = ((engine_df[active_sensors] - means) / stds).values
    iso = IsolationForest(n_estimators=100, contamination=contamination, random_state=42)
    iso.fit(X_z)

    # Convert decision_function into [0, 1] anomaly score where higher is more anomalous
    raw_scores = -iso.decision_function(X_z)
    norm_scores = 1.0 / (1.0 + np.exp(-3.0 * raw_scores))

    events = []
    for idx, row in engine_df.iterrows():
        score = float(norm_scores[idx])
        if score >= 0.60:
            z_devs = np.abs(X_z[idx])
            top_idx = int(np.argmax(z_devs))
            top_sensor = active_sensors[top_idx]
            severity = "Critical" if score >= 0.72 else "High" if score >= 0.65 else "Medium"
            events.append(
                {
                    "operational_cycle": int(row["operational_cycle"]),
                    "sensor_identifier": top_sensor,
                    "observed_value": float(row[top_sensor]),
                    "anomaly_score": round(score, 4),
                    "severity": severity,
                }
            )
    return events
