export type PageKey =
  | 'overview'
  | 'monitoring'
  | 'sensors'
  | 'predictive'
  | 'anomalies'
  | 'models'
  | 'datasets'
  | 'reports';

export interface SensorMeta {
  id: string;
  symbol: string;
  description: string;
  unit: string;
  subsystem: string;
}

export interface SensorStatSummary {
  sensorId: string;
  symbol: string;
  description: string;
  unit: string;
  min: number;
  max: number;
  mean: number;
  std: number;
  q25: number;
  median: number;
  q75: number;
  iqr: number;
  outlierCount: number;
  isConstant: boolean;
}

export interface ValidationSummary {
  totalLines: number;
  validRecords: number;
  missingValueRows: number;
  duplicateRowsRemoved: number;
  malformedRows: number;
  engineCount: number;
  minCycleObserved: number;
  maxCycleObserved: number;
  informativeSensors: string[];
  constantSensors: string[];
  sensorStats: SensorStatSummary[];
  correlationMatrix: { sensors: string[]; matrix: number[][] };
  operatingConditionsDetected: number;
}

export interface DatasetRecord {
  id: number;
  dataset_name: string;
  dataset_type: 'FD001' | 'FD002' | 'FD003' | 'FD004' | 'CUSTOM';
  source_kind: 'sample' | 'uploaded';
  file_hash: string;
  num_engines: number;
  num_records: number;
  upload_timestamp: string;
  processing_status: 'pending' | 'processing' | 'processed' | 'failed';
  validation_summary: ValidationSummary | null;
  error_message: string | null;
}

export interface EngineRecord {
  id: number;
  unit_number: number;
  engine_code: string;
  dataset_id: number;
  dataset_name: string;
  dataset_type: string;
  source_kind: 'sample' | 'uploaded';
  operating_condition: string;
  current_status: 'Nominal' | 'Advisory' | 'Critical';
  max_cycle: number;
  created_at: string;
  latest_predicted_rul: number | null;
  latest_model_name?: string | null;
  anomaly_count: number;
  critical_anomaly_count: number;
}

export interface SensorReadingRow {
  id: number;
  engine_id: number;
  operational_cycle: number;
  op_setting_1: number;
  op_setting_2: number;
  op_setting_3: number;
  [key: string]: number | string;
}

export interface AnomalyContribution {
  sensorId: string;
  symbol: string;
  zDeviation: number;
  value: number;
}

export interface AnomalyEventRecord {
  id: number;
  engine_id: number;
  engine_code?: string;
  operational_cycle: number;
  sensor_identifier: string;
  observed_value: number;
  anomaly_score: number;
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  detection_timestamp: string;
  contributing_sensors: AnomalyContribution[];
}

export interface PredictionRecord {
  id: number;
  engine_id: number;
  prediction_timestamp: string;
  predicted_rul: number;
  actual_rul: number | null;
  model_name: string;
  model_version: string;
  metadata: { cycle?: number; maxCycle?: number; rulCap?: number; onDemand?: boolean } | null;
}

export interface MaintenanceRecord {
  id: number;
  engine_id: number;
  maintenance_recommendation: string;
  detected_issue: string;
  priority: 'Routine' | 'Scheduled' | 'Urgent' | 'Immediate';
  record_timestamp: string;
}

export interface EngineHealthDetail {
  engine: EngineRecord;
  latestPrediction: PredictionRecord | null;
  rulProgression: Array<{ cycle: number; predictedRul: number; actualRul: number }>;
  anomaliesCount: number;
  anomalies: AnomalyEventRecord[];
  maintenance: MaintenanceRecord[];
  sensorDrifts: Array<{
    sensorId: string;
    symbol: string;
    description: string;
    unit: string;
    earlyBaseline: number;
    recentMean: number;
    delta: number;
    pctChange: number;
  }>;
}

export interface ModelEvaluationRecord {
  id: number;
  model_name: string;
  model_version: string;
  dataset_id: number;
  dataset_version: string;
  rmse: number;
  mae: number;
  r2_score: number;
  train_engines: number;
  val_engines: number;
  evaluation_timestamp: string;
  metrics: {
    rulCap: number;
    featureCount: number;
    featureImportances: Record<string, number>;
    validationPoints: Array<{ unitNumber: number; cycle: number; actualRul: number; predictedRul: number }>;
  } | null;
}

export interface OverviewResponse {
  totalEngines: number;
  healthyEngines: number;
  attentionEngines: number;
  criticalEngines: number;
  totalAnomalies: number;
  criticalAnomalies: number;
  avgPredictedRul: number | null;
  predictionsAvailable: boolean;
  healthDistribution: Array<{ name: string; count: number }>;
  recentActivity: Array<{ kind: string; summary: string; detail: string; timestamp: string }>;
  recentAnomalies: AnomalyEventRecord[];
  enginesSummary: EngineRecord[];
}
