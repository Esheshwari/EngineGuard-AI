import {
  AnomalyEventRecord,
  DatasetRecord,
  EngineHealthDetail,
  EngineRecord,
  ModelEvaluationRecord,
  OverviewResponse,
  PredictionRecord,
  SensorMeta,
  SensorReadingRow,
} from '../types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getOverview(datasetId?: number | null) {
    const query = datasetId ? `?dataset_id=${datasetId}` : '';
    return requestJson<OverviewResponse>(`/api/overview${query}`);
  },
  getDatasets() {
    return requestJson<DatasetRecord[]>('/api/datasets');
  },
  async uploadDataset(file: File, datasetType?: string) {
    const form = new FormData();
    form.append('file', file);
    form.append('dataset_name', file.name);
    if (datasetType) form.append('dataset_type', datasetType);
    form.append('auto_process', 'true');
    const res = await fetch('/api/datasets/upload', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Dataset upload failed');
    return data;
  },
  processDataset(datasetId: number) {
    return requestJson<{
      datasetId: number;
      status: string;
      modelsTrained: number;
      predictionsGenerated: number;
      anomaliesDetected: number;
    }>(`/api/datasets/${datasetId}/process`, { method: 'POST' });
  },
  getEngines(datasetId?: number | null) {
    const query = datasetId ? `?dataset_id=${datasetId}` : '';
    return requestJson<EngineRecord[]>(`/api/engines${query}`);
  },
  getEngineSensors(engineId: number) {
    return requestJson<{
      engine: { id: number; engine_code: string; max_cycle: number };
      sensorCatalog: SensorMeta[];
      readings: SensorReadingRow[];
    }>(`/api/engines/${engineId}/sensors`);
  },
  getEngineHealth(engineId: number) {
    return requestJson<EngineHealthDetail>(`/api/engines/${engineId}/health`);
  },
  predictEngineRul(engineId: number, model: 'rf' | 'gb') {
    return requestJson<{
      engineId: number;
      engineCode: string;
      modelName: string;
      modelVersion: string;
      latestPrediction: { cycle: number; predictedRul: number; actualRul: number };
      trajectory: Array<{ cycle: number; predictedRul: number; actualRul: number }>;
    }>(`/api/engines/${engineId}/predict-rul`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    });
  },
  detectEngineAnomalies(engineId: number, threshold: number) {
    return requestJson<{
      engineId: number;
      engineCode: string;
      threshold: number;
      anomaliesDetected: number;
      anomalies: AnomalyEventRecord[];
    }>(`/api/engines/${engineId}/detect-anomalies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threshold }),
    });
  },
  getEnginePredictions(engineId: number) {
    return requestJson<PredictionRecord[]>(`/api/engines/${engineId}/predictions`);
  },
  getEngineAnomalies(engineId: number) {
    return requestJson<AnomalyEventRecord[]>(`/api/engines/${engineId}/anomalies`);
  },
  getModelEvaluations(datasetId?: number | null) {
    const query = datasetId ? `?dataset_id=${datasetId}` : '';
    return requestJson<ModelEvaluationRecord[]>(`/api/models/evaluations${query}`);
  },
  trainModels(datasetId: number) {
    return requestJson<{
      datasetId: number;
      evaluations: Array<{ modelName: string; rmse: number; mae: number; r2Score: number }>;
    }>('/api/models/train', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataset_id: datasetId }),
    });
  },
  getReport(engineId: number) {
    return requestJson<{
      generatedAt: string;
      engine: EngineRecord;
      predictions: PredictionRecord[];
      anomalies: AnomalyEventRecord[];
      maintenance: Array<{
        id: number;
        maintenance_recommendation: string;
        detected_issue: string;
        priority: string;
        record_timestamp: string;
      }>;
      modelEvaluations: Array<{
        model_name: string;
        model_version: string;
        dataset_version: string;
        rmse: number;
        mae: number;
        r2_score: number;
        evaluation_timestamp: string;
      }>;
      readingsCount: number;
    }>(`/api/reports/${engineId}`);
  },
};
