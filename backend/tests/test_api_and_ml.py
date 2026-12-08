import numpy as np
import pandas as pd
from app.ml.pipeline import CMAPSS_COLUMNS, detect_anomalies_isolation_forest, parse_cmapss_dataframe, train_rul_models


def _build_synthetic_cmapss(num_engines: int = 6, cycles: int = 80) -> bytes:
    rng = np.random.default_rng(7)
    lines = []
    for u in range(1, num_engines + 1):
        for t in range(1, cycles + 1):
            deg = (t / cycles) ** 1.5
            sensors = [
                518.67, 642.0 + 1.5 * deg + rng.normal(0, 0.1), 1585.0 + 18 * deg + rng.normal(0, 1.5),
                1400.0 + 24 * deg + rng.normal(0, 2.0), 14.62, 21.61, 554.0 - 2.5 * deg,
                2388.0 + 0.3 * deg, 9050.0 + 30 * deg, 1.3, 47.2 + 1.1 * deg, 522.0 - 2.0 * deg,
                2388.0 + 0.3 * deg, 8130.0 + 25 * deg, 8.4 + 0.1 * deg, 0.03, 391 + 4 * deg,
                2388, 100.0, 39.0 - 0.7 * deg, 23.4 - 0.4 * deg,
            ]
            row = [str(u), str(t), "0.001", "0.0002", "100.0"] + [f"{v:.3f}" for v in sensors]
            lines.append(" ".join(row))
    return "\n".join(lines).encode("utf-8")


def test_parse_cmapss_validation():
    raw = _build_synthetic_cmapss(4, 50)
    df, file_hash, summary = parse_cmapss_dataframe(raw)
    assert len(file_hash) == 64
    assert summary["engineCount"] == 4
    assert summary["validRecords"] == 200
    assert list(df.columns) == CMAPSS_COLUMNS


def test_train_rul_models_split_no_leakage(tmp_path):
    raw = _build_synthetic_cmapss(8, 60)
    df, _, _ = parse_cmapss_dataframe(raw)
    results = train_rul_models(1, df, str(tmp_path))
    assert len(results) == 2
    for res in results:
        assert res["rmse"] >= 0
        assert res["mae"] >= 0
        assert res["train_engines"] + res["val_engines"] == 8


def test_isolation_forest_anomaly_detection():
    raw = _build_synthetic_cmapss(1, 70)
    df, _, _ = parse_cmapss_dataframe(raw)
    df.loc[df["operational_cycle"] == 45, "s4"] += 60.0
    events = detect_anomalies_isolation_forest(df, contamination=0.08)
    assert isinstance(events, list)
