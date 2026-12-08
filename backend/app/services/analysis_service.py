import os
from typing import Any, Dict
import joblib
import numpy as np
import pandas as pd
from sqlalchemy.orm import Session
from app.core.config import settings
from app.ml.pipeline import (
    CMAPSS_COLUMNS,
    detect_anomalies_isolation_forest,
    engineer_rolling_features,
    parse_cmapss_dataframe,
    train_rul_models,
)
from app.models.entities import AnomalyEvent, Dataset, Engine, MaintenanceRecord, ModelEvaluation, Prediction, SensorReading
from app.repositories.engine_repository import EngineRepository


class AnalysisService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = EngineRepository(db)

    def ingest_dataset(self, filename: str, dataset_type: str, raw_bytes: bytes) -> Dict[str, Any]:
        df, file_hash, validation = parse_cmapss_dataframe(raw_bytes)
        existing = self.db.query(Dataset).filter(Dataset.file_hash == file_hash).first()
        if existing:
            return {"dataset_id": existing.id, "already_existed": True, "validation": existing.validation_summary}

        ds = Dataset(
            dataset_name=filename,
            dataset_type=dataset_type or "FD001",
            source_kind="uploaded",
            file_hash=file_hash,
            num_engines=validation["engineCount"],
            num_records=validation["validRecords"],
            processing_status="pending",
            validation_summary=validation,
        )
        self.db.add(ds)
        self.db.flush()

        for unit_num, group in df.groupby("unit_number"):
            max_cycle = int(group["operational_cycle"].max())
            eng = Engine(
                unit_number=int(unit_num),
                engine_code=f"{ds.dataset_type}-U{int(unit_num):03d}",
                dataset_id=ds.id,
                operating_condition=f"{ds.dataset_type} Operating Envelope",
                current_status="Nominal",
                max_cycle=max_cycle,
            )
            self.db.add(eng)
            self.db.flush()

            readings_objs = [
                SensorReading(
                    engine_id=eng.id,
                    operational_cycle=int(row["operational_cycle"]),
                    op_setting_1=float(row["op_setting_1"]),
                    op_setting_2=float(row["op_setting_2"]),
                    op_setting_3=float(row["op_setting_3"]),
                    **{f"s{i}": float(row[f"s{i}"]) for i in range(1, 22)},
                )
                for _, row in group.iterrows()
            ]
            self.db.bulk_save_objects(readings_objs)

        self.db.commit()
        return {"dataset_id": ds.id, "already_existed": False, "validation": validation}

    def process_dataset(self, dataset_id: int) -> Dict[str, Any]:
        ds = self.repo.get_dataset(dataset_id)
        if not ds:
            raise ValueError(f"Dataset {dataset_id} not found")

        ds.processing_status = "processing"
        self.db.commit()

        engines = self.repo.list_engines(dataset_id)
        rows = []
        for eng in engines:
            for r in self.repo.get_engine_readings(eng.id):
                rows.append(
                    [eng.unit_number, r.operational_cycle, r.op_setting_1, r.op_setting_2, r.op_setting_3]
                    + [getattr(r, f"s{i}") for i in range(1, 22)]
                )
        df = pd.DataFrame(rows, columns=CMAPSS_COLUMNS)
        evals = train_rul_models(dataset_id, df, settings.MODEL_ARTIFACT_DIR)

        self.db.query(ModelEvaluation).filter(ModelEvaluation.dataset_id == dataset_id).delete()
        for ev in evals:
            self.db.add(
                ModelEvaluation(
                    dataset_id=dataset_id,
                    dataset_version=f"{ds.dataset_type} ({ds.dataset_name})",
                    **ev,
                )
            )

        best_tag = "rf" if evals[0]["rmse"] <= evals[1]["rmse"] else "gb"
        bundle = joblib.load(os.path.join(settings.MODEL_ARTIFACT_DIR, f"dataset_{dataset_id}_{best_tag}.joblib"))

        for eng in engines:
            eng_df = df[df["unit_number"] == eng.unit_number].copy()
            feat_df, _ = engineer_rolling_features(eng_df, bundle["active_sensors"])
            X_scaled = bundle["scaler"].transform(feat_df[bundle["features"]])
            preds = np.clip(bundle["model"].predict(X_scaled), 0, 125)
            latest_rul = float(preds[-1])

            self.db.query(Prediction).filter(Prediction.engine_id == eng.id).delete()
            self.db.add(
                Prediction(
                    engine_id=eng.id,
                    predicted_rul=round(latest_rul, 2),
                    actual_rul=float(feat_df["rul"].iloc[-1]),
                    model_name="Random Forest Regressor" if best_tag == "rf" else "Gradient Boosting Regressor",
                    model_version=f"v1.0.{best_tag}",
                    prediction_metadata={"cycle": int(eng_df["operational_cycle"].max())},
                )
            )

            anomalies = detect_anomalies_isolation_forest(eng_df)
            self.db.query(AnomalyEvent).filter(AnomalyEvent.engine_id == eng.id).delete()
            for a in anomalies:
                self.db.add(AnomalyEvent(engine_id=eng.id, **a))

            eng.current_status = "Critical" if latest_rul <= 25 else "Advisory" if latest_rul <= 60 else "Nominal"
            self.db.query(MaintenanceRecord).filter(MaintenanceRecord.engine_id == eng.id).delete()
            self.db.add(
                MaintenanceRecord(
                    engine_id=eng.id,
                    detected_issue=f"Estimated RUL: {latest_rul:.1f} cycles; {len(anomalies)} anomalies flagged.",
                    maintenance_recommendation="Schedule borescope inspection." if eng.current_status != "Nominal" else "Continue routine monitoring.",
                    priority="Immediate" if eng.current_status == "Critical" else "Scheduled" if eng.current_status == "Advisory" else "Routine",
                )
            )

        ds.processing_status = "processed"
        self.db.commit()
        return {"dataset_id": dataset_id, "status": "processed", "evaluations": evals}
