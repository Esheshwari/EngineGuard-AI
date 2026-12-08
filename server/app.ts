import express, { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import { dbClient, initializeDatabase, IS_POSTGRES, withTransaction } from './db';
import { CMAPSS_SENSORS, generateSampleCmapssBenchmarkText } from './cmapss';
import {
  ensureSampleBenchmarkLoaded,
  getStoredArtifactForDataset,
  ingestDatasetContent,
  processDatasetPipeline,
  runSingleEngineAnomalyDetection,
  runSingleEngineRulPrediction,
} from './pipeline';
import { computeEngineRulSeries, EngineCycleRow, trainAndEvaluateRulModel } from './ml';

const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_SIZE_MB || 50);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!['.txt', '.csv', '.dat', '.tsv'].includes(ext) && !file.mimetype.startsWith('text/')) {
      cb(new Error('Unsupported file format. Upload NASA C-MAPSS .txt or .csv files.'));
      return;
    }
    cb(null, true);
  },
});

export function logInfo(event: string, detail: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level: 'INFO', timestamp: new Date().toISOString(), event, ...detail }));
}

export function logError(event: string, err: unknown) {
  console.error(
    JSON.stringify({
      level: 'ERROR',
      timestamp: new Date().toISOString(),
      event,
      message: err instanceof Error ? err.message : String(err),
    })
  );
}

let readyPromise: Promise<void> | null = null;
async function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await initializeDatabase();
      await ensureSampleBenchmarkLoaded();
    })();
  }
  return readyPromise;
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: `${MAX_UPLOAD_MB}mb` }));

  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', process.env.CORS_ORIGINS || '*');
    res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Ensure DB schema + initial benchmark ready on every API request (serverless-safe)
  app.use('/api', async (_req, _res, next) => {
    try {
      await ensureReady();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/health', async (_req, res, next) => {
    try {
      const ds = await dbClient.get<{ c: string | number }>('SELECT COUNT(*) as c FROM datasets');
      const eng = await dbClient.get<{ c: string | number }>('SELECT COUNT(*) as c FROM engines');
      res.json({
        status: 'healthy',
        service: 'EngineGuard AI API',
        database: IS_POSTGRES ? 'postgresql' : 'sqlite',
        datasetsCount: Number(ds?.c ?? 0),
        enginesCount: Number(eng?.c ?? 0),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      logError('health_check_failed', err);
      next(err);
    }
  });

  app.get('/api/overview', async (req, res, next) => {
    try {
      const datasetId = req.query.dataset_id ? Number(req.query.dataset_id) : null;
      const whereClause = datasetId ? 'WHERE e.dataset_id = ?' : '';
      const params = datasetId ? [datasetId] : [];

      const engines = await dbClient.all<{
        id: number;
        engine_code: string;
        unit_number: number;
        dataset_id: number;
        dataset_name: string;
        dataset_type: string;
        source_kind: 'sample' | 'uploaded';
        current_status: 'Nominal' | 'Advisory' | 'Critical';
        max_cycle: number;
        latest_predicted_rul: number | null;
        anomaly_count: string | number;
        critical_anomaly_count: string | number;
      }>(
        `SELECT e.*, d.dataset_name, d.dataset_type, d.source_kind,
          (SELECT p.predicted_rul FROM predictions p WHERE p.engine_id = e.id ORDER BY p.id DESC LIMIT 1) as latest_predicted_rul,
          (SELECT COUNT(*) FROM anomaly_events a WHERE a.engine_id = e.id) as anomaly_count,
          (SELECT COUNT(*) FROM anomaly_events a WHERE a.engine_id = e.id AND a.severity = 'Critical') as critical_anomaly_count
         FROM engines e
         JOIN datasets d ON e.dataset_id = d.id
         ${whereClause}
         ORDER BY e.id ASC`,
        params
      );

      const normalizedEngines = engines.map((e) => ({
        ...e,
        anomaly_count: Number(e.anomaly_count ?? 0),
        critical_anomaly_count: Number(e.critical_anomaly_count ?? 0),
        latest_predicted_rul: e.latest_predicted_rul !== null ? Number(e.latest_predicted_rul) : null,
      }));

      const totalEngines = normalizedEngines.length;
      const healthyEngines = normalizedEngines.filter((e) => e.current_status === 'Nominal').length;
      const attentionEngines = normalizedEngines.filter((e) => e.current_status !== 'Nominal').length;
      const criticalEngines = normalizedEngines.filter((e) => e.current_status === 'Critical').length;
      const totalAnomalies = normalizedEngines.reduce((acc, e) => acc + e.anomaly_count, 0);
      const criticalAnomalies = normalizedEngines.reduce((acc, e) => acc + e.critical_anomaly_count, 0);

      const withPredictions = normalizedEngines.filter((e) => e.latest_predicted_rul !== null);
      const avgPredictedRul =
        withPredictions.length > 0
          ? Number(
              (withPredictions.reduce((acc, e) => acc + (e.latest_predicted_rul ?? 0), 0) / withPredictions.length).toFixed(1)
            )
          : null;

      const evalRows = await dbClient.all<{
        model_name: string;
        dataset_version: string;
        rmse: number;
        mae: number;
        evaluation_timestamp: string;
      }>('SELECT model_name, dataset_version, rmse, mae, evaluation_timestamp FROM model_evaluations ORDER BY id DESC LIMIT 6');

      const dsRows = await dbClient.all<{
        dataset_name: string;
        dataset_type: string;
        num_engines: number;
        num_records: number;
        processing_status: string;
        upload_timestamp: string;
      }>('SELECT dataset_name, dataset_type, num_engines, num_records, processing_status, upload_timestamp FROM datasets ORDER BY id DESC LIMIT 4');

      const recentActivity = [
        ...evalRows.map((ev) => ({
          kind: 'evaluation',
          summary: `${ev.model_name} evaluated on ${ev.dataset_version}`,
          detail: `RMSE ${Number(ev.rmse).toFixed(2)} · MAE ${Number(ev.mae).toFixed(2)}`,
          timestamp: ev.evaluation_timestamp,
        })),
        ...dsRows.map((ds) => ({
          kind: 'dataset',
          summary: `Dataset ${ds.dataset_name} (${ds.dataset_type})`,
          detail: `${ds.num_engines} engines · ${ds.num_records} cycles · ${ds.processing_status}`,
          timestamp: ds.upload_timestamp,
        })),
      ]
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, 8);

      const recentAnomalies = await dbClient.all(
        `SELECT a.id, a.engine_id, e.engine_code, a.operational_cycle, a.sensor_identifier,
                a.observed_value, a.anomaly_score, a.severity, a.detection_timestamp
         FROM anomaly_events a
         JOIN engines e ON a.engine_id = e.id
         ${datasetId ? 'WHERE e.dataset_id = ?' : ''}
         ORDER BY a.anomaly_score DESC, a.operational_cycle DESC
         LIMIT 10`,
        params
      );

      res.json({
        totalEngines,
        healthyEngines,
        attentionEngines,
        criticalEngines,
        totalAnomalies,
        criticalAnomalies,
        avgPredictedRul,
        predictionsAvailable: withPredictions.length > 0,
        healthDistribution: [
          { name: 'Nominal', count: healthyEngines },
          { name: 'Advisory', count: normalizedEngines.filter((e) => e.current_status === 'Advisory').length },
          { name: 'Critical', count: criticalEngines },
        ],
        recentActivity,
        recentAnomalies,
        enginesSummary: normalizedEngines,
      });
    } catch (err) {
      logError('overview_failed', err);
      next(err);
    }
  });

  app.get('/api/datasets', async (_req, res, next) => {
    try {
      const rows = await dbClient.all<Record<string, unknown>>('SELECT * FROM datasets ORDER BY id DESC');
      res.json(
        rows.map((r) => ({
          ...r,
          validation_summary: r.validation_summary_json ? JSON.parse(String(r.validation_summary_json)) : null,
        }))
      );
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/datasets/sample-download', (_req, res) => {
    const content = generateSampleCmapssBenchmarkText();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="NASA_CMAPSS_FD001_Sample.txt"');
    res.send(content);
  });

  app.post('/api/datasets/load-sample', async (_req, res) => {
    try {
      const sampleText = generateSampleCmapssBenchmarkText();
      const ingested = await ingestDatasetContent({
        datasetName: 'NASA_CMAPSS_FD001_Benchmark_Sample.txt',
        datasetType: 'FD001',
        rawContent: sampleText,
        sourceKind: 'sample',
      });
      const processed = await processDatasetPipeline(ingested.datasetId);
      res.json({ ...ingested, processed });
    } catch (err) {
      logError('load_sample_failed', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load sample benchmark.' });
    }
  });

  app.post('/api/datasets/upload', upload.single('file'), async (req, res) => {
    try {
      let rawContent = '';
      let datasetName = '';
      let datasetType = '';

      if (req.file) {
        rawContent = req.file.buffer.toString('utf-8');
        datasetName = req.body.dataset_name || req.file.originalname;
        datasetType = req.body.dataset_type || '';
      } else if (req.body && typeof req.body.rawContent === 'string') {
        rawContent = req.body.rawContent;
        datasetName = req.body.datasetName || 'uploaded_cmapss_dataset.csv';
        datasetType = req.body.datasetType || '';
      } else {
        res.status(400).json({ error: 'No dataset file provided. Upload a .txt or .csv NASA C-MAPSS file.' });
        return;
      }

      const ingested = await ingestDatasetContent({
        datasetName,
        datasetType,
        rawContent,
        sourceKind: 'uploaded',
      });

      const autoProcess = req.body.auto_process !== 'false' && req.body.autoProcess !== false;
      let processingResult = null;
      if (autoProcess && !ingested.alreadyExisted) {
        processingResult = await processDatasetPipeline(ingested.datasetId);
      }

      logInfo('dataset_uploaded', {
        datasetId: ingested.datasetId,
        datasetName: ingested.datasetName,
        alreadyExisted: ingested.alreadyExisted,
      });

      res.status(ingested.alreadyExisted ? 200 : 201).json({
        ...ingested,
        processingResult,
      });
    } catch (err) {
      logError('dataset_upload_failed', err);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Dataset validation failed.' });
    }
  });

  app.get('/api/datasets/:dataset_id', async (req, res, next) => {
    try {
      const id = Number(req.params.dataset_id);
      const ds = await dbClient.get<Record<string, unknown>>('SELECT * FROM datasets WHERE id = ?', [id]);
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      res.json({
        ...ds,
        validation_summary: ds.validation_summary_json ? JSON.parse(String(ds.validation_summary_json)) : null,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/datasets/:dataset_id/process', async (req, res) => {
    try {
      const id = Number(req.params.dataset_id);
      const result = await processDatasetPipeline(id);
      logInfo('dataset_processed', result);
      res.json(result);
    } catch (err) {
      logError('dataset_process_failed', err);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to process dataset.' });
    }
  });

  app.get('/api/engines', async (req, res, next) => {
    try {
      const datasetId = req.query.dataset_id ? Number(req.query.dataset_id) : null;
      const rows = await dbClient.all<Record<string, unknown>>(
        `SELECT e.*, d.dataset_name, d.dataset_type, d.source_kind,
           (SELECT p.predicted_rul FROM predictions p WHERE p.engine_id = e.id ORDER BY p.id DESC LIMIT 1) as latest_predicted_rul,
           (SELECT p.model_name FROM predictions p WHERE p.engine_id = e.id ORDER BY p.id DESC LIMIT 1) as latest_model_name,
           (SELECT COUNT(*) FROM anomaly_events a WHERE a.engine_id = e.id) as anomaly_count,
           (SELECT COUNT(*) FROM anomaly_events a WHERE a.engine_id = e.id AND a.severity = 'Critical') as critical_anomaly_count
         FROM engines e
         JOIN datasets d ON e.dataset_id = d.id
         ${datasetId ? 'WHERE e.dataset_id = ?' : ''}
         ORDER BY e.dataset_id DESC, e.unit_number ASC`,
        datasetId ? [datasetId] : []
      );
      res.json(
        rows.map((r) => ({
          ...r,
          anomaly_count: Number(r.anomaly_count ?? 0),
          critical_anomaly_count: Number(r.critical_anomaly_count ?? 0),
          latest_predicted_rul: r.latest_predicted_rul !== null ? Number(r.latest_predicted_rul) : null,
        }))
      );
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/engines/:engine_id', async (req, res, next) => {
    try {
      const engineId = Number(req.params.engine_id);
      const engine = await dbClient.get(
        `SELECT e.*, d.dataset_name, d.dataset_type, d.source_kind
         FROM engines e JOIN datasets d ON e.dataset_id = d.id WHERE e.id = ?`,
        [engineId]
      );
      if (!engine) {
        res.status(404).json({ error: 'Engine not found.' });
        return;
      }
      res.json(engine);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/engines/:engine_id/sensors', async (req, res, next) => {
    try {
      const engineId = Number(req.params.engine_id);
      const engine = await dbClient.get('SELECT id, engine_code, max_cycle FROM engines WHERE id = ?', [engineId]);
      if (!engine) {
        res.status(404).json({ error: 'Engine not found.' });
        return;
      }
      const readings = await dbClient.all(
        'SELECT * FROM sensor_readings WHERE engine_id = ? ORDER BY operational_cycle ASC',
        [engineId]
      );
      res.json({ engine, sensorCatalog: CMAPSS_SENSORS, readings });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/engines/:engine_id/health', async (req, res, next) => {
    try {
      const engineId = Number(req.params.engine_id);
      const engine = await dbClient.get<{
        id: number;
        dataset_id: number;
        engine_code: string;
        max_cycle: number;
        current_status: string;
      }>(
        `SELECT e.*, d.dataset_name, d.dataset_type, d.source_kind
         FROM engines e JOIN datasets d ON e.dataset_id = d.id WHERE e.id = ?`,
        [engineId]
      );

      if (!engine) {
        res.status(404).json({ error: 'Engine not found.' });
        return;
      }

      const latestPrediction = await dbClient.get(
        'SELECT * FROM predictions WHERE engine_id = ? ORDER BY id DESC LIMIT 1',
        [engineId]
      );
      const anomalies = await dbClient.all<Record<string, unknown>>(
        'SELECT * FROM anomaly_events WHERE engine_id = ? ORDER BY operational_cycle ASC',
        [engineId]
      );
      const maintenance = await dbClient.all(
        'SELECT * FROM maintenance_records WHERE engine_id = ? ORDER BY id DESC LIMIT 3',
        [engineId]
      );

      const engRows = await dbClient.all<EngineCycleRow>(
        `SELECT sr.*, e.unit_number FROM sensor_readings sr
         JOIN engines e ON sr.engine_id = e.id WHERE sr.engine_id = ? ORDER BY sr.operational_cycle ASC`,
        [engineId]
      );

      const artifact = await getStoredArtifactForDataset(engine.dataset_id);
      const rulProgression = artifact ? computeEngineRulSeries(artifact, engRows) : [];

      const keyChannels = ['s2', 's3', 's4', 's7', 's9', 's11', 's12', 's15', 's17', 's20', 's21'];
      const earlyRows = engRows.slice(0, Math.min(20, engRows.length));
      const lateRows = engRows.slice(Math.max(0, engRows.length - 20));
      const sensorDrifts = keyChannels.map((sid) => {
        const meta = CMAPSS_SENSORS.find((m) => m.id === sid)!;
        const earlyMean = earlyRows.reduce((a, r) => a + Number(r[sid]), 0) / Math.max(1, earlyRows.length);
        const lateMean = lateRows.reduce((a, r) => a + Number(r[sid]), 0) / Math.max(1, lateRows.length);
        const delta = lateMean - earlyMean;
        const pctChange = earlyMean !== 0 ? (delta / Math.abs(earlyMean)) * 100 : 0;
        return {
          sensorId: sid,
          symbol: meta.symbol,
          description: meta.description,
          unit: meta.unit,
          earlyBaseline: Number(earlyMean.toFixed(3)),
          recentMean: Number(lateMean.toFixed(3)),
          delta: Number(delta.toFixed(3)),
          pctChange: Number(pctChange.toFixed(3)),
        };
      });

      res.json({
        engine,
        latestPrediction: latestPrediction ?? null,
        rulProgression,
        anomaliesCount: anomalies.length,
        anomalies: anomalies.map((a) => ({
          ...a,
          contributing_sensors: a.contributing_sensors_json ? JSON.parse(String(a.contributing_sensors_json)) : [],
        })),
        maintenance,
        sensorDrifts,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/engines/:engine_id/predict-rul', async (req, res) => {
    try {
      const engineId = Number(req.params.engine_id);
      const pref = req.body?.model === 'gb' ? 'gb' : 'rf';
      const result = await runSingleEngineRulPrediction(engineId, pref);
      res.json(result);
    } catch (err) {
      logError('predict_rul_failed', err);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Prediction failed.' });
    }
  });

  app.post('/api/engines/:engine_id/detect-anomalies', async (req, res) => {
    try {
      const engineId = Number(req.params.engine_id);
      const threshold = typeof req.body?.threshold === 'number' ? req.body.threshold : 0.60;
      const result = await runSingleEngineAnomalyDetection(engineId, threshold);
      res.json(result);
    } catch (err) {
      logError('detect_anomalies_failed', err);
      res.status(400).json({ error: err instanceof Error ? err.message : 'Anomaly detection failed.' });
    }
  });

  app.get('/api/engines/:engine_id/predictions', async (req, res, next) => {
    try {
      const engineId = Number(req.params.engine_id);
      const rows = await dbClient.all<Record<string, unknown>>(
        'SELECT * FROM predictions WHERE engine_id = ? ORDER BY id DESC',
        [engineId]
      );
      res.json(
        rows.map((r) => ({
          ...r,
          metadata: r.metadata_json ? JSON.parse(String(r.metadata_json)) : null,
        }))
      );
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/engines/:engine_id/anomalies', async (req, res, next) => {
    try {
      const engineId = Number(req.params.engine_id);
      const rows = await dbClient.all<Record<string, unknown>>(
        'SELECT * FROM anomaly_events WHERE engine_id = ? ORDER BY operational_cycle DESC',
        [engineId]
      );
      res.json(
        rows.map((r) => ({
          ...r,
          contributing_sensors: r.contributing_sensors_json ? JSON.parse(String(r.contributing_sensors_json)) : [],
        }))
      );
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/models/evaluations', async (req, res, next) => {
    try {
      const datasetId = req.query.dataset_id ? Number(req.query.dataset_id) : null;
      const rows = await dbClient.all<Record<string, unknown>>(
        `SELECT * FROM model_evaluations ${datasetId ? 'WHERE dataset_id = ?' : ''} ORDER BY id DESC`,
        datasetId ? [datasetId] : []
      );
      res.json(
        rows.map((r) => ({
          ...r,
          metrics: r.metrics_json ? JSON.parse(String(r.metrics_json)) : null,
        }))
      );
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/models/train', async (req, res) => {
    try {
      const datasetId = Number(req.body?.dataset_id);
      if (!datasetId) {
        res.status(400).json({ error: 'dataset_id is required.' });
        return;
      }

      const dataset = await dbClient.get<{ id: number; dataset_name: string; dataset_type: string }>(
        'SELECT id, dataset_name, dataset_type FROM datasets WHERE id = ?',
        [datasetId]
      );
      if (!dataset) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }

      const rows = await dbClient.all<EngineCycleRow>(
        `SELECT sr.*, e.unit_number FROM sensor_readings sr
         JOIN engines e ON sr.engine_id = e.id
         WHERE e.dataset_id = ?
         ORDER BY e.unit_number ASC, sr.operational_cycle ASC`,
        [datasetId]
      );

      const rf = trainAndEvaluateRulModel(datasetId, rows, 'Random Forest Regressor');
      const gb = trainAndEvaluateRulModel(datasetId, rows, 'Gradient Boosting Regressor');
      const now = new Date().toISOString();

      await withTransaction(async (tx) => {
        await tx.run('DELETE FROM model_evaluations WHERE dataset_id = ?', [datasetId]);
        for (const out of [rf, gb]) {
          await tx.run(
            `INSERT INTO model_evaluations (
              model_name, model_version, dataset_id, dataset_version, rmse, mae, r2_score,
              train_engines, val_engines, evaluation_timestamp, metrics_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              out.artifact.modelName,
              out.artifact.modelVersion,
              datasetId,
              `${dataset.dataset_type} (${dataset.dataset_name})`,
              out.rmse,
              out.mae,
              out.r2Score,
              out.trainEngines,
              out.valEngines,
              now,
              JSON.stringify({
                rulCap: out.artifact.rulCap,
                featureCount: out.artifact.featureNames.length,
                featureImportances: out.artifact.featureImportances,
                validationPoints: out.validationPoints,
              }),
            ]
          );
        }

        for (const [key, art] of [
          ['rf', rf.artifact],
          ['gb', gb.artifact],
        ] as const) {
          const existing = await tx.get<{ id: number }>(
            'SELECT id FROM model_artifacts WHERE dataset_id = ? AND model_key = ?',
            [datasetId, key]
          );
          if (existing) {
            await tx.run('UPDATE model_artifacts SET artifact_json = ?, updated_at = ? WHERE id = ?', [
              JSON.stringify(art),
              now,
              existing.id,
            ]);
          } else {
            await tx.run(
              'INSERT INTO model_artifacts (dataset_id, model_key, artifact_json, updated_at) VALUES (?, ?, ?, ?)',
              [datasetId, key, JSON.stringify(art), now]
            );
          }
        }
      });

      res.json({
        datasetId,
        evaluations: [
          { modelName: rf.artifact.modelName, rmse: rf.rmse, mae: rf.mae, r2Score: rf.r2Score },
          { modelName: gb.artifact.modelName, rmse: gb.rmse, mae: gb.mae, r2Score: gb.r2Score },
        ],
      });
    } catch (err) {
      logError('model_train_failed', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Model training failed.' });
    }
  });

  app.get('/api/reports/:engine_id', async (req, res, next) => {
    try {
      const engineId = Number(req.params.engine_id);
      const engine = await dbClient.get<Record<string, unknown>>(
        `SELECT e.*, d.dataset_name, d.dataset_type, d.source_kind
         FROM engines e JOIN datasets d ON e.dataset_id = d.id WHERE e.id = ?`,
        [engineId]
      );

      if (!engine) {
        res.status(404).json({ error: 'Engine not found.' });
        return;
      }

      const predictions = await dbClient.all(
        'SELECT * FROM predictions WHERE engine_id = ? ORDER BY id DESC LIMIT 12',
        [engineId]
      );
      const anomalies = await dbClient.all<Record<string, unknown>>(
        'SELECT * FROM anomaly_events WHERE engine_id = ? ORDER BY operational_cycle DESC',
        [engineId]
      );
      const maintenance = await dbClient.all(
        'SELECT * FROM maintenance_records WHERE engine_id = ? ORDER BY id DESC',
        [engineId]
      );
      const modelEvaluations = await dbClient.all(
        'SELECT model_name, model_version, dataset_version, rmse, mae, r2_score, evaluation_timestamp FROM model_evaluations WHERE dataset_id = ? ORDER BY id DESC',
        [engine.dataset_id]
      );
      const readings = await dbClient.all<Record<string, number>>(
        'SELECT * FROM sensor_readings WHERE engine_id = ? ORDER BY operational_cycle ASC',
        [engineId]
      );

      if (req.query.format === 'csv') {
        const headers = [
          'engine_code', 'operational_cycle', 'op_setting_1', 'op_setting_2', 'op_setting_3',
          ...CMAPSS_SENSORS.map((s) => `${s.id}_${s.symbol}`),
        ];
        const csvRows = [
          headers.join(','),
          ...readings.map((r) =>
            [
              engine.engine_code,
              r.operational_cycle,
              r.op_setting_1,
              r.op_setting_2,
              r.op_setting_3,
              ...CMAPSS_SENSORS.map((s) => r[s.id]),
            ].join(',')
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${engine.engine_code}_telemetry_report.csv"`);
        res.send(csvRows.join('\n'));
        return;
      }

      res.json({
        generatedAt: new Date().toISOString(),
        engine,
        predictions,
        anomalies: anomalies.map((a) => ({
          ...a,
          contributing_sensors: a.contributing_sensors_json ? JSON.parse(String(a.contributing_sensors_json)) : [],
        })),
        maintenance,
        modelEvaluations,
        readingsCount: readings.length,
      });
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logError('api_unhandled_error', err);
    res.status(400).json({ error: err.message || 'API request error.' });
  });

  return app;
}
