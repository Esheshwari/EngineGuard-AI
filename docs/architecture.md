# Architecture Overview

EngineGuard AI follows a layered, modular architecture separating presentation, REST orchestration, persistence, and predictive analytics:

1. **Frontend (`src/`)**: React 19, TypeScript, Tailwind CSS, and Recharts rendering multi-view propulsion condition dashboards (Fleet Overview, Engine Monitoring, Sensor Analytics, Predictive Maintenance, Anomaly Detection, Model Performance, Datasets, Reports).
2. **Backend API (`backend/` & `server.ts`)**: RESTful service layer with Pydantic/schema validation, structured JSON logging, file upload limits, SHA-256 dataset deduplication, and repository/service isolation.
3. **Database Layer**: Normalized 7-table relational schema (`datasets`, `engines`, `sensor_readings`, `predictions`, `anomaly_events`, `model_evaluations`, `maintenance_records`) managed with SQLAlchemy ORM, connection pooling, SSL (`DATABASE_URL`), and Alembic migrations.
4. **Machine Learning Pipeline**:
   - Leakage-free train/validation split strictly by `unit_number` / `engine_id`.
   - Rolling window feature engineering (`ma5`, `std5`, `slope10`) over active C-MAPSS gas-path sensors.
   - Random Forest and Gradient Boosting regression for Remaining Useful Life estimation evaluated with RMSE, MAE, and R².
   - Isolation Forest multivariate anomaly scoring with standardized Z-deviation channel attribution.
5. **Engineering Analysis (`matlab/`)**: Independent MATLAB scripts for signal smoothing, statistical validation, anomaly profiling, and RUL analysis using identical C-MAPSS column conventions.
