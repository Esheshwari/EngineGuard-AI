from sqlalchemy import Column, DateTime, Float, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint, func
from sqlalchemy.orm import relationship
from app.core.database import Base


class Dataset(Base):
    __tablename__ = "datasets"

    id = Column(Integer, primary_key=True, autoincrement=True)
    dataset_name = Column(String(255), nullable=False)
    dataset_type = Column(String(32), nullable=False, index=True)
    source_kind = Column(String(32), nullable=False, default="uploaded")
    file_hash = Column(String(64), nullable=False, unique=True)
    num_engines = Column(Integer, nullable=False, default=0)
    num_records = Column(Integer, nullable=False, default=0)
    upload_timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    processing_status = Column(String(32), nullable=False, default="pending")
    validation_summary = Column(JSON, nullable=True)
    error_message = Column(Text, nullable=True)

    engines = relationship("Engine", back_populates="dataset", cascade="all, delete-orphan")


class Engine(Base):
    __tablename__ = "engines"
    __table_args__ = (UniqueConstraint("dataset_id", "unit_number", name="uq_dataset_unit"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    unit_number = Column(Integer, nullable=False)
    engine_code = Column(String(64), nullable=False)
    dataset_id = Column(Integer, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)
    operating_condition = Column(String(255), nullable=False)
    current_status = Column(String(32), nullable=False, default="Nominal")
    max_cycle = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    dataset = relationship("Dataset", back_populates="engines")
    readings = relationship("SensorReading", back_populates="engine", cascade="all, delete-orphan")
    predictions = relationship("Prediction", back_populates="engine", cascade="all, delete-orphan")
    anomalies = relationship("AnomalyEvent", back_populates="engine", cascade="all, delete-orphan")
    maintenance_records = relationship("MaintenanceRecord", back_populates="engine", cascade="all, delete-orphan")


class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (
        UniqueConstraint("engine_id", "operational_cycle", name="uq_engine_cycle"),
        Index("ix_sensor_readings_engine_cycle", "engine_id", "operational_cycle"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    engine_id = Column(Integer, ForeignKey("engines.id", ondelete="CASCADE"), nullable=False)
    operational_cycle = Column(Integer, nullable=False)
    op_setting_1 = Column(Float, nullable=False)
    op_setting_2 = Column(Float, nullable=False)
    op_setting_3 = Column(Float, nullable=False)
    s1 = Column(Float, nullable=False)
    s2 = Column(Float, nullable=False)
    s3 = Column(Float, nullable=False)
    s4 = Column(Float, nullable=False)
    s5 = Column(Float, nullable=False)
    s6 = Column(Float, nullable=False)
    s7 = Column(Float, nullable=False)
    s8 = Column(Float, nullable=False)
    s9 = Column(Float, nullable=False)
    s10 = Column(Float, nullable=False)
    s11 = Column(Float, nullable=False)
    s12 = Column(Float, nullable=False)
    s13 = Column(Float, nullable=False)
    s14 = Column(Float, nullable=False)
    s15 = Column(Float, nullable=False)
    s16 = Column(Float, nullable=False)
    s17 = Column(Float, nullable=False)
    s18 = Column(Float, nullable=False)
    s19 = Column(Float, nullable=False)
    s20 = Column(Float, nullable=False)
    s21 = Column(Float, nullable=False)
    cycle_timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    engine = relationship("Engine", back_populates="readings")


class Prediction(Base):
    __tablename__ = "predictions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    engine_id = Column(Integer, ForeignKey("engines.id", ondelete="CASCADE"), nullable=False, index=True)
    prediction_timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    predicted_rul = Column(Float, nullable=False)
    actual_rul = Column(Float, nullable=True)
    model_name = Column(String(128), nullable=False)
    model_version = Column(String(64), nullable=False)
    prediction_metadata = Column(JSON, nullable=True)

    engine = relationship("Engine", back_populates="predictions")


class AnomalyEvent(Base):
    __tablename__ = "anomaly_events"
    __table_args__ = (Index("ix_anomalies_engine_cycle", "engine_id", "operational_cycle"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    engine_id = Column(Integer, ForeignKey("engines.id", ondelete="CASCADE"), nullable=False)
    operational_cycle = Column(Integer, nullable=False)
    sensor_identifier = Column(String(64), nullable=False)
    observed_value = Column(Float, nullable=False)
    anomaly_score = Column(Float, nullable=False)
    severity = Column(String(32), nullable=False)
    detection_timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    contributing_sensors = Column(JSON, nullable=True)

    engine = relationship("Engine", back_populates="anomalies")


class ModelEvaluation(Base):
    __tablename__ = "model_evaluations"

    id = Column(Integer, primary_key=True, autoincrement=True)
    model_name = Column(String(128), nullable=False)
    model_version = Column(String(64), nullable=False)
    dataset_id = Column(Integer, ForeignKey("datasets.id", ondelete="CASCADE"), nullable=True)
    dataset_version = Column(String(128), nullable=False)
    rmse = Column(Float, nullable=False)
    mae = Column(Float, nullable=False)
    r2_score = Column(Float, nullable=False)
    train_engines = Column(Integer, nullable=False)
    val_engines = Column(Integer, nullable=False)
    evaluation_timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    metrics_metadata = Column(JSON, nullable=True)


class MaintenanceRecord(Base):
    __tablename__ = "maintenance_records"

    id = Column(Integer, primary_key=True, autoincrement=True)
    engine_id = Column(Integer, ForeignKey("engines.id", ondelete="CASCADE"), nullable=False, index=True)
    maintenance_recommendation = Column(Text, nullable=False)
    detected_issue = Column(Text, nullable=False)
    priority = Column(String(32), nullable=False)
    record_timestamp = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    engine = relationship("Engine", back_populates="maintenance_records")
