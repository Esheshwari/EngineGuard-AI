# Deployment & Operations Guide

## 1. Environment Variables
Configure `.env` from `.env.example` (never commit secrets):
- `DATABASE_URL`: PostgreSQL connection string with SSL enabled (`postgresql://user:password@host:5432/engineguard_ai?sslmode=require`)
- `CORS_ORIGINS`: Comma-separated allowed frontend origins
- `MAX_UPLOAD_SIZE_MB`: Maximum upload payload size (default `50`)

## 2. PostgreSQL Initialization & Alembic Migrations
```bash
cd backend
pip install -r requirements.txt
export DATABASE_URL="postgresql://user:password@host:5432/engineguard_ai?sslmode=require"
alembic upgrade head
```

## 3. Running FastAPI Backend Locally & Testing
```bash
cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8080 --reload
pytest tests/
```

## 4. Google Cloud Run Deployment (Backend & Web)
Build and deploy the FastAPI backend container:
```bash
cd backend
gcloud builds submit --tag gcr.io/<PROJECT_ID>/engineguard-api
gcloud run deploy engineguard-api \
  --image gcr.io/<PROJECT_ID>/engineguard-api \
  --platform managed \
  --region europe-west2 \
  --set-secrets DATABASE_URL=engineguard-db-url:latest \
  --allow-unauthenticated
```

Build and deploy the full-stack web service from the repository root:
```bash
gcloud builds submit --tag gcr.io/<PROJECT_ID>/engineguard-web
gcloud run deploy engineguard-web \
  --image gcr.io/<PROJECT_ID>/engineguard-web \
  --platform managed \
  --region europe-west2 \
  --allow-unauthenticated
```

## 5. Vercel Deployment (Full-Stack Serverless + PostgreSQL)
1. Push this repository to GitHub (excluding `.env` and local `data/`).
2. In Vercel, click **Add New → Project** and import the GitHub repository.
3. Vercel automatically detects `vercel.json` (`npm run build` → `dist/`, and `/api/*` → `/api/index.ts`).
4. In **Project Settings → Environment Variables**, add `DATABASE_URL` pointing to your hosted PostgreSQL connection string (`postgresql://...?sslmode=require`).
5. Deploy. On first request, the API automatically creates all 8 PostgreSQL tables (`datasets`, `engines`, `sensor_readings`, `predictions`, `anomaly_events`, `model_evaluations`, `maintenance_records`, `model_artifacts`) and stores all uploaded datasets and trained model trees in PostgreSQL.

## 6. MATLAB Execution
Open MATLAB in the `matlab/` directory and execute:
```matlab
addpath(pwd);
generate_engine_report('train_FD001.txt', 1, './matlab_reports');
```
