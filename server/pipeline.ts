import { bulkInsertReadings, dbClient, DbSession, withTransaction } from './db';
import {
  DatasetSubset,
  describeOperatingCondition,
  detectDatasetType,
  generateSampleCmapssBenchmarkText,
  parseCmapssContent,
  ValidationSummary,
} from './cmapss';
import {
  computeEngineRulSeries,
  detectEngineAnomalies,
  EngineCycleRow,
  loadModelArtifact,
  TrainedModelArtifact,
  trainAndEvaluateRulModel,
} from './ml';

export interface IngestResult {
  datasetId: number;
  alreadyExisted: boolean;
  datasetName: string;
  datasetType: DatasetSubset;
  sourceKind: 'sample' | 'uploaded';
  numEngines: number;
  numRecords: number;
  validation: ValidationSummary;
}

async function saveArtifactToDb(tx: DbSession, datasetId: number, modelKey: 'rf' | 'gb', artifact: TrainedModelArtifact): Promise<void> {
  const now = new Date().toISOString();
  const payload = JSON.stringify(artifact);
  const existing = await tx.get<{ id: number }>(
    'SELECT id FROM model_artifacts WHERE dataset_id = ? AND model_key = ?',
    [datasetId, modelKey]
  );
  if (existing) {
    await tx.run('UPDATE model_artifacts SET artifact_json = ?, updated_at = ? WHERE id = ?', [payload, now, existing.id]);
  } else {
    await tx.run(
      'INSERT INTO model_artifacts (dataset_id, model_key, artifact_json, updated_at) VALUES (?, ?, ?, ?)',
      [datasetId, modelKey, payload, now]
    );
  }
}

async function loadArtifactFromDbOrDisk(datasetId: number, preference: 'rf' | 'gb'): Promise<TrainedModelArtifact | null> {
  const row = await dbClient.get<{ artifact_json: string }>(
    'SELECT artifact_json FROM model_artifacts WHERE dataset_id = ? AND model_key = ?',
    [datasetId, preference]
  );
  if (row) return JSON.parse(row.artifact_json) as TrainedModelArtifact;

  const fallbackRow = await dbClient.get<{ artifact_json: string }>(
    'SELECT artifact_json FROM model_artifacts WHERE dataset_id = ? ORDER BY id DESC LIMIT 1',
    [datasetId]
  );
  if (fallbackRow) return JSON.parse(fallbackRow.artifact_json) as TrainedModelArtifact;

  return loadModelArtifact(datasetId, preference);
}

export async function ingestDatasetContent(params: {
  datasetName: string;
  datasetType?: string;
  rawContent: string;
  sourceKind: 'sample' | 'uploaded';
}): Promise<IngestResult> {
  const parsed = parseCmapssContent(params.rawContent);
  const existing = await dbClient.get<{
    id: number;
    dataset_name: string;
    dataset_type: DatasetSubset;
    source_kind: 'sample' | 'uploaded';
    num_engines: number;
    num_records: number;
    validation_summary_json: string;
  }>(
    'SELECT id, dataset_name, dataset_type, source_kind, num_engines, num_records, validation_summary_json FROM datasets WHERE file_hash = ?',
    [parsed.fileHash]
  );

  if (existing) {
    return {
      datasetId: existing.id,
      alreadyExisted: true,
      datasetName: existing.dataset_name,
      datasetType: existing.dataset_type,
      sourceKind: existing.source_kind,
      numEngines: existing.num_engines,
      numRecords: existing.num_records,
      validation: JSON.parse(existing.validation_summary_json) as ValidationSummary,
    };
  }

  const subset = detectDatasetType(params.datasetName, params.datasetType);
  const opCond = describeOperatingCondition(subset, parsed.readings);
  const now = new Date().toISOString();

  const datasetId = await withTransaction(async (tx) => {
    const dsRes = await tx.run(
      `INSERT INTO datasets (
        dataset_name, dataset_type, source_kind, file_hash, num_engines, num_records,
        upload_timestamp, processing_status, validation_summary_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.datasetName,
        subset,
        params.sourceKind,
        parsed.fileHash,
        parsed.validation.engineCount,
        parsed.validation.validRecords,
        now,
        'pending',
        JSON.stringify(parsed.validation),
      ]
    );

    const dsId = Number(dsRes.lastInsertRowid);
    const byUnit = new Map<number, typeof parsed.readings>();
    for (const r of parsed.readings) {
      const arr = byUnit.get(r.unitNumber) ?? [];
      arr.push(r);
      byUnit.set(r.unitNumber, arr);
    }

    const bulkRows: Array<{
      engineId: number;
      operationalCycle: number;
      opSetting1: number;
      opSetting2: number;
      opSetting3: number;
      sensors: number[];
      cycleTimestamp: string;
    }> = [];

    for (const [unitNumber, unitReadings] of byUnit.entries()) {
      const maxCycle = unitReadings[unitReadings.length - 1].operationalCycle;
      const prefix = subset === 'CUSTOM' ? 'ENG' : subset;
      const engineCode = `${prefix}-U${String(unitNumber).padStart(3, '0')}`;
      const engRes = await tx.run(
        `INSERT INTO engines (unit_number, engine_code, dataset_id, operating_condition, current_status, max_cycle, created_at)
         VALUES (?, ?, ?, ?, 'Nominal', ?, ?)`,
        [unitNumber, engineCode, dsId, opCond, maxCycle, now]
      );
      const engineId = Number(engRes.lastInsertRowid);

      for (const r of unitReadings) {
        const s = r.sensors;
        const cycleIso = new Date(Date.now() - (maxCycle - r.operationalCycle) * 3600_000).toISOString();
        bulkRows.push({
          engineId,
          operationalCycle: r.operationalCycle,
          opSetting1: r.opSetting1,
          opSetting2: r.opSetting2,
          opSetting3: r.opSetting3,
          sensors: [
            s.s1, s.s2, s.s3, s.s4, s.s5, s.s6, s.s7, s.s8, s.s9, s.s10,
            s.s11, s.s12, s.s13, s.s14, s.s15, s.s16, s.s17, s.s18, s.s19, s.s20, s.s21,
          ],
          cycleTimestamp: cycleIso,
        });
      }
    }

    await bulkInsertReadings(tx, bulkRows);
    return dsId;
  });

  return {
    datasetId,
    alreadyExisted: false,
    datasetName: params.datasetName,
    datasetType: subset,
    sourceKind: params.sourceKind,
    numEngines: parsed.validation.engineCount,
    numRecords: parsed.validation.validRecords,
    validation: parsed.validation,
  };
}

export async function processDatasetPipeline(datasetId: number): Promise<{
  datasetId: number;
  status: string;
  modelsTrained: number;
  predictionsGenerated: number;
  anomaliesDetected: number;
  maintenanceRecordsCreated: number;
}> {
  const dataset = await dbClient.get<{ id: number; dataset_name: string; dataset_type: string }>(
    'SELECT id, dataset_name, dataset_type FROM datasets WHERE id = ?',
    [datasetId]
  );

  if (!dataset) {
    throw new Error(`Dataset ${datasetId} not found.`);
  }

  await dbClient.run("UPDATE datasets SET processing_status = 'processing', error_message = NULL WHERE id = ?", [datasetId]);

  try {
    const rows = await dbClient.all<EngineCycleRow>(
      `SELECT sr.*, e.unit_number
       FROM sensor_readings sr
       JOIN engines e ON sr.engine_id = e.id
       WHERE e.dataset_id = ?
       ORDER BY e.unit_number ASC, sr.operational_cycle ASC`,
      [datasetId]
    );

    if (rows.length === 0) {
      throw new Error('Dataset contains no sensor readings.');
    }

    const rfResult = trainAndEvaluateRulModel(datasetId, rows, 'Random Forest Regressor');
    const gbResult = trainAndEvaluateRulModel(datasetId, rows, 'Gradient Boosting Regressor');
    const now = new Date().toISOString();

    await withTransaction(async (tx) => {
      await tx.run('DELETE FROM model_evaluations WHERE dataset_id = ?', [datasetId]);

      for (const res of [rfResult, gbResult]) {
        await tx.run(
          `INSERT INTO model_evaluations (
            model_name, model_version, dataset_id, dataset_version, rmse, mae, r2_score,
            train_engines, val_engines, evaluation_timestamp, metrics_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            res.artifact.modelName,
            res.artifact.modelVersion,
            datasetId,
            `${dataset.dataset_type} (${dataset.dataset_name})`,
            res.rmse,
            res.mae,
            res.r2Score,
            res.trainEngines,
            res.valEngines,
            now,
            JSON.stringify({
              rulCap: res.artifact.rulCap,
              featureCount: res.artifact.featureNames.length,
              featureImportances: res.artifact.featureImportances,
              validationPoints: res.validationPoints,
            }),
          ]
        );
      }

      await saveArtifactToDb(tx, datasetId, 'rf', rfResult.artifact);
      await saveArtifactToDb(tx, datasetId, 'gb', gbResult.artifact);
    });

    const bestOutput = rfResult.rmse <= gbResult.rmse ? rfResult : gbResult;
    const bestArtifact = bestOutput.artifact;

    const engines = await dbClient.all<{ id: number; unit_number: number; engine_code: string; max_cycle: number }>(
      'SELECT id, unit_number, engine_code, max_cycle FROM engines WHERE dataset_id = ? ORDER BY unit_number ASC',
      [datasetId]
    );

    let predictionsGenerated = 0;
    let anomaliesDetected = 0;
    let maintenanceRecordsCreated = 0;

    await withTransaction(async (tx) => {
      for (const eng of engines) {
        const engRows = rows.filter((r) => r.engine_id === eng.id);
        await tx.run('DELETE FROM predictions WHERE engine_id = ?', [eng.id]);
        await tx.run('DELETE FROM anomaly_events WHERE engine_id = ?', [eng.id]);
        await tx.run('DELETE FROM maintenance_records WHERE engine_id = ?', [eng.id]);

        const rulSeries = computeEngineRulSeries(bestArtifact, engRows);
        const latestPoint = rulSeries[rulSeries.length - 1];
        const checkpoints = rulSeries.filter((_, idx) => idx % 20 === 0 || idx === rulSeries.length - 1);

        for (const pt of checkpoints) {
          await tx.run(
            `INSERT INTO predictions (engine_id, prediction_timestamp, predicted_rul, actual_rul, model_name, model_version, metadata_json)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              eng.id,
              now,
              pt.predictedRul,
              pt.actualRul,
              bestArtifact.modelName,
              bestArtifact.modelVersion,
              JSON.stringify({ cycle: pt.cycle, maxCycle: eng.max_cycle, rulCap: bestArtifact.rulCap }),
            ]
          );
          predictionsGenerated++;
        }

        const anomalies = detectEngineAnomalies(engRows, 0.60);
        let criticalCount = 0;
        let highCount = 0;
        for (const a of anomalies) {
          if (a.severity === 'Critical') criticalCount++;
          if (a.severity === 'High') highCount++;
          await tx.run(
            `INSERT INTO anomaly_events (
              engine_id, operational_cycle, sensor_identifier, observed_value,
              anomaly_score, severity, detection_timestamp, contributing_sensors_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              eng.id,
              a.operationalCycle,
              a.sensorIdentifier,
              a.observedValue,
              a.anomalyScore,
              a.severity,
              now,
              JSON.stringify(a.contributingSensors),
            ]
          );
          anomaliesDetected++;
        }

        const predictedRul = latestPoint ? latestPoint.predictedRul : 0;
        let status: 'Nominal' | 'Advisory' | 'Critical' = 'Nominal';
        let priority: 'Routine' | 'Scheduled' | 'Urgent' | 'Immediate' = 'Routine';
        let detectedIssue = 'All monitored gas-path temperatures, pressures, and rotor speeds remain within nominal operating margins.';
        let recommendation = 'Continue standard scheduled flight-line telemetry monitoring.';

        if (predictedRul <= 25 || criticalCount >= 3) {
          status = 'Critical';
          priority = 'Immediate';
          detectedIssue =
            predictedRul <= 25
              ? `Estimated RUL dropped to ${predictedRul.toFixed(1)} cycles with sustained HPC/LPT thermal drift and ${anomalies.length} multivariate anomaly events.`
              : `Elevated multivariate sensor anomalies (${criticalCount} Critical events) detected in primary gas-path channels.`;
          recommendation = 'Schedule immediate borescope inspection of HPC/HPT blades, verify bleed valve actuation, and plan shop visit.';
        } else if (predictedRul <= 60 || highCount >= 2 || anomalies.length >= 4) {
          status = 'Advisory';
          priority = anomalies.length >= 4 && predictedRul > 60 ? 'Scheduled' : 'Urgent';
          detectedIssue =
            predictedRul <= 60
              ? `Progressive efficiency degradation trend detected (Estimated RUL: ${predictedRul.toFixed(1)} cycles).`
              : `Transient sensor excursions (${anomalies.length} events) observed without severe RUL collapse (Estimated RUL: ${predictedRul.toFixed(1)} cycles).`;
          recommendation = 'Increase trend-monitoring cadence, cross-check EGT margin and fuel flow ratio (phi), and prepare maintenance slot.';
        }

        await tx.run('UPDATE engines SET current_status = ? WHERE id = ?', [status, eng.id]);
        await tx.run(
          `INSERT INTO maintenance_records (engine_id, maintenance_recommendation, detected_issue, priority, record_timestamp)
           VALUES (?, ?, ?, ?, ?)`,
          [eng.id, recommendation, detectedIssue, priority, now]
        );
        maintenanceRecordsCreated++;
      }

      await tx.run("UPDATE datasets SET processing_status = 'processed', error_message = NULL WHERE id = ?", [datasetId]);
    });

    return {
      datasetId,
      status: 'processed',
      modelsTrained: 2,
      predictionsGenerated,
      anomaliesDetected,
      maintenanceRecordsCreated,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await dbClient.run("UPDATE datasets SET processing_status = 'failed', error_message = ? WHERE id = ?", [msg, datasetId]);
    throw err;
  }
}

export async function runSingleEngineRulPrediction(engineId: number, modelPreference: 'rf' | 'gb' = 'rf') {
  const engine = await dbClient.get<{
    id: number;
    dataset_id: number;
    unit_number: number;
    engine_code: string;
    max_cycle: number;
  }>('SELECT id, dataset_id, unit_number, engine_code, max_cycle FROM engines WHERE id = ?', [engineId]);

  if (!engine) throw new Error(`Engine ${engineId} not found.`);

  let artifact = await loadArtifactFromDbOrDisk(engine.dataset_id, modelPreference);
  if (!artifact) {
    const allRows = await dbClient.all<EngineCycleRow>(
      `SELECT sr.*, e.unit_number FROM sensor_readings sr
       JOIN engines e ON sr.engine_id = e.id
       WHERE e.dataset_id = ?
       ORDER BY e.unit_number ASC, sr.operational_cycle ASC`,
      [engine.dataset_id]
    );
    const modelName = modelPreference === 'gb' ? 'Gradient Boosting Regressor' : 'Random Forest Regressor';
    const out = trainAndEvaluateRulModel(engine.dataset_id, allRows, modelName);
    artifact = out.artifact;
    await withTransaction((tx) => saveArtifactToDb(tx, engine.dataset_id, modelPreference, artifact!));
  }

  const engRows = await dbClient.all<EngineCycleRow>(
    `SELECT sr.*, e.unit_number FROM sensor_readings sr
     JOIN engines e ON sr.engine_id = e.id
     WHERE sr.engine_id = ?
     ORDER BY sr.operational_cycle ASC`,
    [engineId]
  );

  const series = computeEngineRulSeries(artifact, engRows);
  const latest = series[series.length - 1];
  const now = new Date().toISOString();

  await dbClient.run(
    `INSERT INTO predictions (engine_id, prediction_timestamp, predicted_rul, actual_rul, model_name, model_version, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      engineId,
      now,
      latest.predictedRul,
      latest.actualRul,
      artifact.modelName,
      artifact.modelVersion,
      JSON.stringify({ cycle: latest.cycle, maxCycle: engine.max_cycle, rulCap: artifact.rulCap, onDemand: true }),
    ]
  );

  return {
    engineId,
    engineCode: engine.engine_code,
    modelName: artifact.modelName,
    modelVersion: artifact.modelVersion,
    latestPrediction: latest,
    trajectory: series,
  };
}

export async function runSingleEngineAnomalyDetection(engineId: number, threshold = 0.60) {
  const engine = await dbClient.get<{ id: number; engine_code: string }>(
    'SELECT id, engine_code FROM engines WHERE id = ?',
    [engineId]
  );
  if (!engine) throw new Error(`Engine ${engineId} not found.`);

  const engRows = await dbClient.all<EngineCycleRow>(
    `SELECT sr.*, e.unit_number FROM sensor_readings sr
     JOIN engines e ON sr.engine_id = e.id
     WHERE sr.engine_id = ?
     ORDER BY sr.operational_cycle ASC`,
    [engineId]
  );

  const results = detectEngineAnomalies(engRows, threshold);
  const now = new Date().toISOString();

  await withTransaction(async (tx) => {
    await tx.run('DELETE FROM anomaly_events WHERE engine_id = ?', [engineId]);
    for (const a of results) {
      await tx.run(
        `INSERT INTO anomaly_events (
          engine_id, operational_cycle, sensor_identifier, observed_value,
          anomaly_score, severity, detection_timestamp, contributing_sensors_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          engineId,
          a.operationalCycle,
          a.sensorIdentifier,
          a.observedValue,
          a.anomalyScore,
          a.severity,
          now,
          JSON.stringify(a.contributingSensors),
        ]
      );
    }
  });

  return {
    engineId,
    engineCode: engine.engine_code,
    threshold,
    anomaliesDetected: results.length,
    anomalies: results,
  };
}

export async function getStoredArtifactForDataset(datasetId: number): Promise<TrainedModelArtifact | null> {
  return (await loadArtifactFromDbOrDisk(datasetId, 'rf')) || (await loadArtifactFromDbOrDisk(datasetId, 'gb'));
}

let sampleSeedPromise: Promise<void> | null = null;
export async function ensureSampleBenchmarkLoaded(): Promise<void> {
  if (sampleSeedPromise) return sampleSeedPromise;
  sampleSeedPromise = (async () => {
    const row = await dbClient.get<{ c: string | number }>('SELECT COUNT(*) as c FROM datasets');
    const count = Number(row?.c ?? 0);
    if (count > 0) return;

    const sampleText = generateSampleCmapssBenchmarkText();
    const ingested = await ingestDatasetContent({
      datasetName: 'NASA_CMAPSS_FD001_Benchmark_Sample.txt',
      datasetType: 'FD001',
      rawContent: sampleText,
      sourceKind: 'sample',
    });
    await processDatasetPipeline(ingested.datasetId);
  })();
  return sampleSeedPromise;
}
