# API Documentation

All endpoints are served under `/api` with interactive OpenAPI/Swagger documentation available at `/docs` when running the FastAPI service.

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service and database health verification |
| `POST` | `/api/datasets/upload` | Upload NASA C-MAPSS `.txt` or `.csv` dataset with validation & deduplication |
| `GET` | `/api/datasets` | List ingested datasets and validation metadata |
| `GET` | `/api/datasets/{dataset_id}` | Retrieve dataset metadata and statistical summary |
| `POST` | `/api/datasets/{dataset_id}/process` | Execute feature engineering, model training, RUL inference, and anomaly scan |
| `GET` | `/api/engines` | List engines (optional `?dataset_id=` filter) |
| `GET` | `/api/engines/{engine_id}` | Retrieve unit metadata and operational status |
| `GET` | `/api/engines/{engine_id}/sensors` | Retrieve cycle-by-cycle sensor readings and channel metadata |
| `GET` | `/api/engines/{engine_id}/health` | Retrieve health state, sensor drifts, RUL curve, and maintenance records |
| `POST` | `/api/engines/{engine_id}/predict-rul` | Run RUL inference using saved model artifact |
| `POST` | `/api/engines/{engine_id}/detect-anomalies` | Run Isolation Forest anomaly detection with configurable threshold |
| `GET` | `/api/engines/{engine_id}/predictions` | Retrieve stored RUL prediction history |
| `GET` | `/api/engines/{engine_id}/anomalies` | Retrieve stored anomaly events |
| `GET` | `/api/models/evaluations` | List model RMSE, MAE, R², and validation plots |
| `POST` | `/api/models/train` | Train and benchmark Random Forest vs Gradient Boosting on a dataset |
| `GET` | `/api/reports/{engine_id}` | Retrieve engineering report JSON or CSV (`?format=csv`) |
