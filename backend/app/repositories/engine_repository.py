from typing import List, Optional
from sqlalchemy.orm import Session
from app.models.entities import AnomalyEvent, Dataset, Engine, MaintenanceRecord, ModelEvaluation, Prediction, SensorReading


class EngineRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_datasets(self) -> List[Dataset]:
        return self.db.query(Dataset).order_by(Dataset.id.desc()).all()

    def get_dataset(self, dataset_id: int) -> Optional[Dataset]:
        return self.db.query(Dataset).filter(Dataset.id == dataset_id).first()

    def list_engines(self, dataset_id: Optional[int] = None) -> List[Engine]:
        query = self.db.query(Engine)
        if dataset_id is not None:
            query = query.filter(Engine.dataset_id == dataset_id)
        return query.order_by(Engine.dataset_id.desc(), Engine.unit_number.asc()).all()

    def get_engine(self, engine_id: int) -> Optional[Engine]:
        return self.db.query(Engine).filter(Engine.id == engine_id).first()

    def get_engine_readings(self, engine_id: int) -> List[SensorReading]:
        return (
            self.db.query(SensorReading)
            .filter(SensorReading.engine_id == engine_id)
            .order_by(SensorReading.operational_cycle.asc())
            .all()
        )

    def get_engine_predictions(self, engine_id: int) -> List[Prediction]:
        return self.db.query(Prediction).filter(Prediction.engine_id == engine_id).order_by(Prediction.id.desc()).all()

    def get_engine_anomalies(self, engine_id: int) -> List[AnomalyEvent]:
        return (
            self.db.query(AnomalyEvent)
            .filter(AnomalyEvent.engine_id == engine_id)
            .order_by(AnomalyEvent.operational_cycle.desc())
            .all()
        )

    def get_engine_maintenance(self, engine_id: int) -> List[MaintenanceRecord]:
        return (
            self.db.query(MaintenanceRecord)
            .filter(MaintenanceRecord.engine_id == engine_id)
            .order_by(MaintenanceRecord.id.desc())
            .all()
        )

    def list_evaluations(self) -> List[ModelEvaluation]:
        return self.db.query(ModelEvaluation).order_by(ModelEvaluation.id.desc()).all()
