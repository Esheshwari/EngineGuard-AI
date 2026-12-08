from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import get_db
from app.ml.pipeline import detect_anomalies_isolation_forest, CMAPSS_COLUMNS
from app.repositories.engine_repository import EngineRepository
from app.schemas.schemas import DetectAnomaliesRequest, PredictRulRequest, TrainModelsRequest
from app.services.analysis_service import AnalysisService
import pandas as pd

router = APIRouter(prefix="/api")


@router.get("/health")
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        return {
            "status": "healthy",
            "service": "EngineGuard AI FastAPI",
            "database": "connected",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}")


@router.post("/datasets/upload")
async def upload_dataset(
    file: UploadFile = File(...),
    dataset_type: Optional[str] = Form(default="FD001"),
    db: Session = Depends(get_db),
):
    raw = await file.read()
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(raw) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File exceeds {settings.MAX_UPLOAD_SIZE_MB} MB limit.")
    service = AnalysisService(db)
    try:
        res = service.ingest_dataset(file.filename or "cmapss.txt", dataset_type or "FD001", raw)
        if not res["already_existed"]:
            service.process_dataset(res["dataset_id"])
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/datasets")
def list_datasets(db: Session = Depends(get_db)):
    return EngineRepository(db).list_datasets()


@router.get("/datasets/{dataset_id}")
def get_dataset(dataset_id: int, db: Session = Depends(get_db)):
    ds = EngineRepository(db).get_dataset(dataset_id)
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return ds


@router.post("/datasets/{dataset_id}/process")
def process_dataset(dataset_id: int, db: Session = Depends(get_db)):
    try:
        return AnalysisService(db).process_dataset(dataset_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/engines")
def list_engines(dataset_id: Optional[int] = None, db: Session = Depends(get_db)):
    return EngineRepository(db).list_engines(dataset_id)


@router.get("/engines/{engine_id}")
def get_engine(engine_id: int, db: Session = Depends(get_db)):
    eng = EngineRepository(db).get_engine(engine_id)
    if not eng:
        raise HTTPException(status_code=404, detail="Engine not found")
    return eng


@router.get("/engines/{engine_id}/sensors")
def get_engine_sensors(engine_id: int, db: Session = Depends(get_db)):
    repo = EngineRepository(db)
    eng = repo.get_engine(engine_id)
    if not eng:
        raise HTTPException(status_code=404, detail="Engine not found")
    return {"engine": eng, "readings": repo.get_engine_readings(engine_id)}


@router.get("/engines/{engine_id}/health")
def get_engine_health(engine_id: int, db: Session = Depends(get_db)):
    repo = EngineRepository(db)
    eng = repo.get_engine(engine_id)
    if not eng:
        raise HTTPException(status_code=404, detail="Engine not found")
    return {
        "engine": eng,
        "predictions": repo.get_engine_predictions(engine_id),
        "anomalies": repo.get_engine_anomalies(engine_id),
        "maintenance": repo.get_engine_maintenance(engine_id),
    }


@router.post("/engines/{engine_id}/predict-rul")
def predict_engine_rul(engine_id: int, body: PredictRulRequest, db: Session = Depends(get_db)):
    repo = EngineRepository(db)
    eng = repo.get_engine(engine_id)
    if not eng:
        raise HTTPException(status_code=404, detail="Engine not found")
    AnalysisService(db).process_dataset(eng.dataset_id)
    return repo.get_engine_predictions(engine_id)


@router.post("/engines/{engine_id}/detect-anomalies")
def detect_engine_anomalies(engine_id: int, body: DetectAnomaliesRequest, db: Session = Depends(get_db)):
    repo = EngineRepository(db)
    eng = repo.get_engine(engine_id)
    if not eng:
        raise HTTPException(status_code=404, detail="Engine not found")
    readings = repo.get_engine_readings(engine_id)
    rows = [
        [eng.unit_number, r.operational_cycle, r.op_setting_1, r.op_setting_2, r.op_setting_3]
        + [getattr(r, f"s{i}") for i in range(1, 22)]
        for r in readings
    ]
    df = pd.DataFrame(rows, columns=CMAPSS_COLUMNS)
    events = detect_anomalies_isolation_forest(df)
    return {"engine_id": engine_id, "anomalies": events}


@router.get("/engines/{engine_id}/predictions")
def get_predictions(engine_id: int, db: Session = Depends(get_db)):
    return EngineRepository(db).get_engine_predictions(engine_id)


@router.get("/engines/{engine_id}/anomalies")
def get_anomalies(engine_id: int, db: Session = Depends(get_db)):
    return EngineRepository(db).get_engine_anomalies(engine_id)


@router.get("/models/evaluations")
def list_evaluations(db: Session = Depends(get_db)):
    return EngineRepository(db).list_evaluations()


@router.post("/models/train")
def train_models(body: TrainModelsRequest, db: Session = Depends(get_db)):
    try:
        return AnalysisService(db).process_dataset(body.dataset_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/reports/{engine_id}")
def get_engine_report(engine_id: int, db: Session = Depends(get_db)):
    repo = EngineRepository(db)
    eng = repo.get_engine(engine_id)
    if not eng:
        raise HTTPException(status_code=404, detail="Engine not found")
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "engine": eng,
        "predictions": repo.get_engine_predictions(engine_id),
        "anomalies": repo.get_engine_anomalies(engine_id),
        "maintenance": repo.get_engine_maintenance(engine_id),
        "model_evaluations": repo.list_evaluations(),
    }
