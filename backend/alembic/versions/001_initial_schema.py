"""Initial EngineGuard AI PostgreSQL schema

Revision ID: 001_initial_schema
Revises:
Create Date: 2026-12-08
"""
from alembic import op
import sqlalchemy as sa

revision = "001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "datasets",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("dataset_name", sa.String(255), nullable=False),
        sa.Column("dataset_type", sa.String(32), nullable=False),
        sa.Column("source_kind", sa.String(32), nullable=False, server_default="uploaded"),
        sa.Column("file_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("num_engines", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("num_records", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("upload_timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("processing_status", sa.String(32), nullable=False, server_default="pending"),
        sa.Column("validation_summary", sa.JSON(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
    )
    op.create_index("ix_datasets_type", "datasets", ["dataset_type"])

    op.create_table(
        "engines",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("unit_number", sa.Integer(), nullable=False),
        sa.Column("engine_code", sa.String(64), nullable=False),
        sa.Column("dataset_id", sa.Integer(), sa.ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("operating_condition", sa.String(255), nullable=False),
        sa.Column("current_status", sa.String(32), nullable=False, server_default="Nominal"),
        sa.Column("max_cycle", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("dataset_id", "unit_number", name="uq_dataset_unit"),
    )
    op.create_index("ix_engines_dataset", "engines", ["dataset_id"])

    op.create_table(
        "sensor_readings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("engine_id", sa.Integer(), sa.ForeignKey("engines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("operational_cycle", sa.Integer(), nullable=False),
        sa.Column("op_setting_1", sa.Float(), nullable=False),
        sa.Column("op_setting_2", sa.Float(), nullable=False),
        sa.Column("op_setting_3", sa.Float(), nullable=False),
        *[sa.Column(f"s{i}", sa.Float(), nullable=False) for i in range(1, 22)],
        sa.Column("cycle_timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("engine_id", "operational_cycle", name="uq_engine_cycle"),
    )
    op.create_index("ix_sensor_readings_engine_cycle", "sensor_readings", ["engine_id", "operational_cycle"])

    op.create_table(
        "predictions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("engine_id", sa.Integer(), sa.ForeignKey("engines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("prediction_timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("predicted_rul", sa.Float(), nullable=False),
        sa.Column("actual_rul", sa.Float(), nullable=True),
        sa.Column("model_name", sa.String(128), nullable=False),
        sa.Column("model_version", sa.String(64), nullable=False),
        sa.Column("prediction_metadata", sa.JSON(), nullable=True),
    )
    op.create_index("ix_predictions_engine", "predictions", ["engine_id"])

    op.create_table(
        "anomaly_events",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("engine_id", sa.Integer(), sa.ForeignKey("engines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("operational_cycle", sa.Integer(), nullable=False),
        sa.Column("sensor_identifier", sa.String(64), nullable=False),
        sa.Column("observed_value", sa.Float(), nullable=False),
        sa.Column("anomaly_score", sa.Float(), nullable=False),
        sa.Column("severity", sa.String(32), nullable=False),
        sa.Column("detection_timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("contributing_sensors", sa.JSON(), nullable=True),
    )
    op.create_index("ix_anomalies_engine_cycle", "anomaly_events", ["engine_id", "operational_cycle"])

    op.create_table(
        "model_evaluations",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("model_name", sa.String(128), nullable=False),
        sa.Column("model_version", sa.String(64), nullable=False),
        sa.Column("dataset_id", sa.Integer(), sa.ForeignKey("datasets.id", ondelete="CASCADE"), nullable=True),
        sa.Column("dataset_version", sa.String(128), nullable=False),
        sa.Column("rmse", sa.Float(), nullable=False),
        sa.Column("mae", sa.Float(), nullable=False),
        sa.Column("r2_score", sa.Float(), nullable=False),
        sa.Column("train_engines", sa.Integer(), nullable=False),
        sa.Column("val_engines", sa.Integer(), nullable=False),
        sa.Column("evaluation_timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("metrics_metadata", sa.JSON(), nullable=True),
    )

    op.create_table(
        "maintenance_records",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("engine_id", sa.Integer(), sa.ForeignKey("engines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("maintenance_recommendation", sa.Text(), nullable=False),
        sa.Column("detected_issue", sa.Text(), nullable=False),
        sa.Column("priority", sa.String(32), nullable=False),
        sa.Column("record_timestamp", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_maintenance_engine", "maintenance_records", ["engine_id"])


def downgrade() -> None:
    op.drop_table("maintenance_records")
    op.drop_table("model_evaluations")
    op.drop_table("anomaly_events")
    op.drop_table("predictions")
    op.drop_table("sensor_readings")
    op.drop_table("engines")
    op.drop_table("datasets")
