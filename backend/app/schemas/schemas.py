from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class PredictRulRequest(BaseModel):
    model: str = Field(default="rf", pattern="^(rf|gb)$")


class DetectAnomaliesRequest(BaseModel):
    threshold: float = Field(default=0.60, ge=0.45, le=0.95)


class TrainModelsRequest(BaseModel):
    dataset_id: int = Field(gt=0)


class HealthResponse(BaseModel):
    status: str
    service: str
    database: str
    timestamp: datetime


class DatasetSummary(BaseModel):
    id: int
    dataset_name: str
    dataset_type: str
    source_kind: str
    num_engines: int
    num_records: int
    upload_timestamp: datetime
    processing_status: str
    validation_summary: Optional[Dict[str, Any]] = None
    error_message: Optional[str] = None

    class Config:
        from_attributes = True


class ModelEvaluationOut(BaseModel):
    id: int
    model_name: str
    model_version: str
    dataset_id: Optional[int]
    dataset_version: str
    rmse: float
    mae: float
    r2_score: float
    train_engines: int
    val_engines: int
    evaluation_timestamp: datetime
    metrics_metadata: Optional[Dict[str, Any]] = None

    class Config:
        from_attributes = True
