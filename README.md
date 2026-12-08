# EngineGuard AI

- Developing an engine condition monitoring and predictive maintenance platform using NASA C-MAPSS turbofan degradation data to analyze sensor behaviour and identify potential equipment failures.
- Implementing time-series preprocessing, feature engineering, anomaly detection, and Remaining Useful Life (RUL) prediction using Python and Scikit-learn.
- Building MATLAB scripts for sensor analysis, degradation trends, and automated analytical reporting, with PostgreSQL for storing sensor readings, predictions, and anomaly events.

  
## Technology Stack

### Frontend
- **React 19**
- **TypeScript**
- **Tailwind CSS**
- **Recharts**
- **jsPDF**
- **Lucide React**
- **Vite**

### Backend
- **Python 3.11**
- **FastAPI**
- **Pydantic**
- **SQLAlchemy ORM**
- **Alembic**
- **Uvicorn**
- **Node.js / Express** (integrated runtime server)

### Database
- **PostgreSQL** (`DATABASE_URL` with connection pooling and SSL)
- **SQLite** (embedded local persistence fallback)

### Machine Learning & Data Science
- **Pandas**
- **NumPy**
- **Scikit-learn** (Random Forest, Gradient Boosting, Isolation Forest, StandardScaler)
- **SciPy**
- **Matplotlib**
- **Joblib**

### Engineering & Signal Analysis
- **MATLAB** (`matlab/` analysis scripts)

### Testing, Containerization & Cloud Deployment
- **Pytest** & **HTTPX**
- **Docker**
- **Google Cloud Run**

## Repository Layout

```text
engineguard-ai/
├── src/                # React + TypeScript + Tailwind frontend
├── server/             # Integrated TypeScript API & ML runtime
├── backend/            # Python FastAPI + SQLAlchemy + Alembic + Scikit-learn
├── matlab/             # Standalone MATLAB engineering analysis scripts
├── docs/               # Architecture, API, and deployment documentation
├── Dockerfile          # Web runtime container
└── .env.example        # Environment configuration template
```
