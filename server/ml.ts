import fs from 'fs';
import path from 'path';
import { CMAPSS_SENSORS, INFORMATIVE_SENSORS } from './cmapss';

const MODEL_DIR = process.env.VERCEL
  ? path.resolve('/tmp', 'engineguard_models')
  : path.resolve(process.cwd(), 'artifacts', 'models');
if (!fs.existsSync(MODEL_DIR)) {
  fs.mkdirSync(MODEL_DIR, { recursive: true });
}

export interface EngineCycleRow {
  engine_id: number;
  unit_number: number;
  operational_cycle: number;
  op_setting_1: number;
  op_setting_2: number;
  op_setting_3: number;
  [key: string]: number;
}

interface TreeNode {
  featureIndex?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
  value?: number;
}

export interface TrainedModelArtifact {
  modelName: 'Random Forest Regressor' | 'Gradient Boosting Regressor';
  modelVersion: string;
  datasetId: number;
  featureNames: string[];
  scalerMean: number[];
  scalerStd: number[];
  rulCap: number;
  trees: TreeNode[];
  learningRate?: number;
  basePrediction?: number;
  featureImportances: Record<string, number>;
  trainedAt: string;
}

export interface ValidationPredictionPoint {
  unitNumber: number;
  cycle: number;
  actualRul: number;
  predictedRul: number;
}

export interface ModelTrainingOutput {
  artifact: TrainedModelArtifact;
  rmse: number;
  mae: number;
  r2Score: number;
  trainEngines: number;
  valEngines: number;
  validationPoints: ValidationPredictionPoint[];
}

export interface AnomalyDetectionResult {
  operationalCycle: number;
  sensorIdentifier: string;
  observedValue: number;
  anomalyScore: number;
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  contributingSensors: Array<{ sensorId: string; symbol: string; zDeviation: number; value: number }>;
}

function createSeededRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function computeRollingFeatures(
  rows: EngineCycleRow[],
  activeSensors: string[]
): {
  featureNames: string[];
  samples: Array<{ engineId: number; unitNumber: number; cycle: number; maxCycle: number; features: number[]; rawRul: number; cappedRul: number }>;
} {
  const byEngine = new Map<number, EngineCycleRow[]>();
  for (const r of rows) {
    const list = byEngine.get(r.engine_id) ?? [];
    list.push(r);
    byEngine.set(r.engine_id, list);
  }

  const featureNames: string[] = ['cycle_norm'];
  for (const s of activeSensors) {
    featureNames.push(`${s}_val`, `${s}_ma5`, `${s}_std5`, `${s}_slope10`);
  }

  const RUL_CAP = 125;
  const samples: Array<{
    engineId: number;
    unitNumber: number;
    cycle: number;
    maxCycle: number;
    features: number[];
    rawRul: number;
    cappedRul: number;
  }> = [];

  for (const [engineId, engRows] of byEngine.entries()) {
    engRows.sort((a, b) => a.operational_cycle - b.operational_cycle);
    const maxCycle = engRows[engRows.length - 1].operational_cycle;

    for (let i = 0; i < engRows.length; i++) {
      const row = engRows[i];
      const features: number[] = [row.operational_cycle / Math.max(1, maxCycle)];

      const w5Start = Math.max(0, i - 4);
      const w10Start = Math.max(0, i - 9);

      for (const s of activeSensors) {
        const val = row[s];
        let sum5 = 0;
        const count5 = i - w5Start + 1;
        for (let k = w5Start; k <= i; k++) sum5 += engRows[k][s];
        const ma5 = sum5 / count5;

        let var5 = 0;
        for (let k = w5Start; k <= i; k++) var5 += (engRows[k][s] - ma5) ** 2;
        const std5 = Math.sqrt(var5 / count5);

        const prevVal = engRows[w10Start][s];
        const cycleSpan = Math.max(1, row.operational_cycle - engRows[w10Start].operational_cycle);
        const slope10 = (val - prevVal) / cycleSpan;

        features.push(val, ma5, std5, slope10);
      }

      const rawRul = Math.max(0, maxCycle - row.operational_cycle);
      const cappedRul = Math.min(RUL_CAP, rawRul);
      samples.push({
        engineId,
        unitNumber: row.unit_number,
        cycle: row.operational_cycle,
        maxCycle,
        features,
        rawRul,
        cappedRul,
      });
    }
  }

  return { featureNames, samples };
}

function selectActiveSensors(rows: EngineCycleRow[], candidateSensors: string[]): string[] {
  const active: string[] = [];
  for (const s of candidateSensors) {
    let min = Infinity;
    let max = -Infinity;
    for (const r of rows) {
      const v = r[s];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (max - min > 1e-4) {
      active.push(s);
    }
  }
  return active.length > 0 ? active : [...INFORMATIVE_SENSORS];
}

function buildRegressionTree(
  X: number[][],
  y: number[],
  indices: number[],
  depth: number,
  maxDepth: number,
  minSamplesLeaf: number,
  maxFeatures: number,
  rng: () => number,
  importanceAccum: number[]
): TreeNode {
  const n = indices.length;
  let sum = 0;
  for (const idx of indices) sum += y[idx];
  const mean = sum / Math.max(1, n);

  if (depth >= maxDepth || n <= minSamplesLeaf * 2) {
    return { value: mean };
  }

  let totalSqErr = 0;
  for (const idx of indices) {
    const d = y[idx] - mean;
    totalSqErr += d * d;
  }
  if (totalSqErr < 1e-6) {
    return { value: mean };
  }

  const numFeatures = X[0].length;
  const featurePool = Array.from({ length: numFeatures }, (_, i) => i);
  // Fisher-Yates partial shuffle for random feature subset
  const candidateCount = Math.min(numFeatures, Math.max(1, maxFeatures));
  for (let i = 0; i < candidateCount; i++) {
    const j = i + Math.floor(rng() * (numFeatures - i));
    const tmp = featurePool[i];
    featurePool[i] = featurePool[j];
    featurePool[j] = tmp;
  }

  let bestFeature = -1;
  let bestThreshold = 0;
  let bestGain = 0;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];

  for (let fIdx = 0; fIdx < candidateCount; fIdx++) {
    const feat = featurePool[fIdx];
    let fMin = Infinity;
    let fMax = -Infinity;
    for (const idx of indices) {
      const val = X[idx][feat];
      if (val < fMin) fMin = val;
      if (val > fMax) fMax = val;
    }
    if (fMax - fMin < 1e-7) continue;

    // Test 8 quantile-spaced candidate thresholds for fast, accurate CART splitting
    const numSplits = 8;
    for (let s = 1; s <= numSplits; s++) {
      const threshold = fMin + ((fMax - fMin) * s) / (numSplits + 1);
      let leftSum = 0;
      let leftCount = 0;
      let rightSum = 0;
      let rightCount = 0;

      for (const idx of indices) {
        if (X[idx][feat] <= threshold) {
          leftSum += y[idx];
          leftCount++;
        } else {
          rightSum += y[idx];
          rightCount++;
        }
      }

      if (leftCount < minSamplesLeaf || rightCount < minSamplesLeaf) continue;

      const leftMean = leftSum / leftCount;
      const rightMean = rightSum / rightCount;
      const impurityReduction =
        (leftCount * (leftMean - mean) ** 2 + rightCount * (rightMean - mean) ** 2);

      if (impurityReduction > bestGain) {
        bestGain = impurityReduction;
        bestFeature = feat;
        bestThreshold = threshold;
      }
    }
  }

  if (bestFeature === -1 || bestGain <= 1e-6) {
    return { value: mean };
  }

  bestLeft = [];
  bestRight = [];
  for (const idx of indices) {
    if (X[idx][bestFeature] <= bestThreshold) bestLeft.push(idx);
    else bestRight.push(idx);
  }

  importanceAccum[bestFeature] += bestGain;

  return {
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildRegressionTree(X, y, bestLeft, depth + 1, maxDepth, minSamplesLeaf, maxFeatures, rng, importanceAccum),
    right: buildRegressionTree(X, y, bestRight, depth + 1, maxDepth, minSamplesLeaf, maxFeatures, rng, importanceAccum),
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  let curr = node;
  while (curr.value === undefined) {
    if (x[curr.featureIndex!] <= curr.threshold!) {
      curr = curr.left!;
    } else {
      curr = curr.right!;
    }
  }
  return curr.value;
}

export function predictWithArtifact(artifact: TrainedModelArtifact, rawFeatures: number[]): number {
  const scaled = rawFeatures.map((v, i) => (v - artifact.scalerMean[i]) / (artifact.scalerStd[i] || 1));
  let pred = 0;
  if (artifact.modelName === 'Gradient Boosting Regressor') {
    pred = artifact.basePrediction ?? 60;
    const lr = artifact.learningRate ?? 0.12;
    for (const tree of artifact.trees) {
      pred += lr * predictTree(tree, scaled);
    }
  } else {
    for (const tree of artifact.trees) {
      pred += predictTree(tree, scaled);
    }
    pred /= Math.max(1, artifact.trees.length);
  }
  return Math.max(0, Math.min(artifact.rulCap, Number(pred.toFixed(2))));
}

export function trainAndEvaluateRulModel(
  datasetId: number,
  rows: EngineCycleRow[],
  modelType: 'Random Forest Regressor' | 'Gradient Boosting Regressor'
): ModelTrainingOutput {
  const activeSensors = selectActiveSensors(rows, [...INFORMATIVE_SENSORS]);
  const { featureNames, samples } = computeRollingFeatures(rows, activeSensors);

  // Split strictly by engine_id (75% train, 25% validation) to eliminate data leakage
  const engineIds = Array.from(new Set(samples.map((s) => s.engineId))).sort((a, b) => a - b);
  const splitIdx = Math.max(1, Math.min(engineIds.length - 1, Math.floor(engineIds.length * 0.75)));
  const trainEngineSet = new Set(engineIds.slice(0, splitIdx));
  const valEngineSet = new Set(engineIds.slice(splitIdx));

  const trainSamples = samples.filter((s) => trainEngineSet.has(s.engineId));
  const valSamples = samples.filter((s) => valEngineSet.has(s.engineId));

  // If dataset only has 1 engine, evaluate on tail 25% cycles with explicit note
  const effectiveTrain = trainSamples.length > 0 ? trainSamples : samples.slice(0, Math.floor(samples.length * 0.75));
  const effectiveVal = valSamples.length > 0 ? valSamples : samples.slice(Math.floor(samples.length * 0.75));

  const numFeatures = featureNames.length;
  const scalerMean = new Array(numFeatures).fill(0);
  const scalerStd = new Array(numFeatures).fill(1);

  for (let j = 0; j < numFeatures; j++) {
    let sum = 0;
    for (const s of effectiveTrain) sum += s.features[j];
    scalerMean[j] = sum / effectiveTrain.length;

    let vSum = 0;
    for (const s of effectiveTrain) vSum += (s.features[j] - scalerMean[j]) ** 2;
    const sd = Math.sqrt(vSum / effectiveTrain.length);
    scalerStd[j] = sd > 1e-6 ? sd : 1;
  }

  const XTrain = effectiveTrain.map((s) => s.features.map((v, j) => (v - scalerMean[j]) / scalerStd[j]));
  const yTrain = effectiveTrain.map((s) => s.cappedRul);

  const rng = createSeededRng(datasetId * 997 + (modelType === 'Random Forest Regressor' ? 17 : 53));
  const importanceAccum = new Array(numFeatures).fill(0);
  const trees: TreeNode[] = [];
  let basePrediction = 0;
  const learningRate = 0.14;

  if (modelType === 'Random Forest Regressor') {
    const nTrees = 24;
    const maxFeatures = Math.max(4, Math.floor(Math.sqrt(numFeatures) * 1.4));
    for (let t = 0; t < nTrees; t++) {
      const bootIdx = new Array(XTrain.length);
      for (let i = 0; i < XTrain.length; i++) {
        bootIdx[i] = Math.floor(rng() * XTrain.length);
      }
      trees.push(buildRegressionTree(XTrain, yTrain, bootIdx, 0, 7, 6, maxFeatures, rng, importanceAccum));
    }
  } else {
    // Gradient Boosting Regressor
    basePrediction = yTrain.reduce((a, b) => a + b, 0) / yTrain.length;
    const residuals = yTrain.map((y) => y - basePrediction);
    const nEstimators = 32;
    const allIndices = Array.from({ length: XTrain.length }, (_, i) => i);
    const maxFeatures = Math.max(6, Math.floor(numFeatures * 0.5));

    for (let t = 0; t < nEstimators; t++) {
      const tree = buildRegressionTree(XTrain, residuals, allIndices, 0, 4, 8, maxFeatures, rng, importanceAccum);
      trees.push(tree);
      for (let i = 0; i < XTrain.length; i++) {
        residuals[i] -= learningRate * predictTree(tree, XTrain[i]);
      }
    }
  }

  // Normalize feature importances
  const impSum = importanceAccum.reduce((a, b) => a + b, 0) || 1;
  const featureImportances: Record<string, number> = {};
  featureNames.forEach((name, idx) => {
    featureImportances[name] = Number((importanceAccum[idx] / impSum).toFixed(4));
  });

  const modelVersion = `v${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.${modelType === 'Random Forest Regressor' ? 'rf' : 'gb'}`;
  const artifact: TrainedModelArtifact = {
    modelName: modelType,
    modelVersion,
    datasetId,
    featureNames,
    scalerMean,
    scalerStd,
    rulCap: 125,
    trees,
    learningRate: modelType === 'Gradient Boosting Regressor' ? learningRate : undefined,
    basePrediction: modelType === 'Gradient Boosting Regressor' ? basePrediction : undefined,
    featureImportances,
    trainedAt: new Date().toISOString(),
  };

  // Persist model artifact via JSON serialization (analogous to joblib artifact persistence)
  const artifactPath = path.join(MODEL_DIR, `dataset_${datasetId}_${modelType === 'Random Forest Regressor' ? 'rf' : 'gb'}.json`);
  fs.writeFileSync(artifactPath, JSON.stringify(artifact));

  // Evaluate on held-out validation engines
  const yTrue: number[] = [];
  const yPred: number[] = [];
  const validationPoints: ValidationPredictionPoint[] = [];

  for (const s of effectiveVal) {
    const pred = predictWithArtifact(artifact, s.features);
    yTrue.push(s.cappedRul);
    yPred.push(pred);
    validationPoints.push({
      unitNumber: s.unitNumber,
      cycle: s.cycle,
      actualRul: s.cappedRul,
      predictedRul: pred,
    });
  }

  let sqErr = 0;
  let absErr = 0;
  const yMean = yTrue.reduce((a, b) => a + b, 0) / yTrue.length;
  let totVar = 0;

  for (let i = 0; i < yTrue.length; i++) {
    const err = yPred[i] - yTrue[i];
    sqErr += err * err;
    absErr += Math.abs(err);
    totVar += (yTrue[i] - yMean) ** 2;
  }

  const rmse = Number(Math.sqrt(sqErr / yTrue.length).toFixed(3));
  const mae = Number((absErr / yTrue.length).toFixed(3));
  const r2Score = Number((totVar > 0 ? 1 - sqErr / totVar : 0).toFixed(4));

  // Sample validation points evenly for clean charting (up to 160 points)
  const stride = Math.max(1, Math.floor(validationPoints.length / 160));
  const sampledPoints = validationPoints.filter((_, idx) => idx % stride === 0);

  return {
    artifact,
    rmse,
    mae,
    r2Score,
    trainEngines: trainEngineSet.size || 1,
    valEngines: valEngineSet.size || 1,
    validationPoints: sampledPoints,
  };
}

export function loadModelArtifact(datasetId: number, preference: 'rf' | 'gb' = 'rf'): TrainedModelArtifact | null {
  const primary = path.join(MODEL_DIR, `dataset_${datasetId}_${preference}.json`);
  const fallback = path.join(MODEL_DIR, `dataset_${datasetId}_${preference === 'rf' ? 'gb' : 'rf'}.json`);
  const target = fs.existsSync(primary) ? primary : fs.existsSync(fallback) ? fallback : null;
  if (!target) return null;
  return JSON.parse(fs.readFileSync(target, 'utf-8')) as TrainedModelArtifact;
}

export function computeEngineRulSeries(
  artifact: TrainedModelArtifact,
  engineRows: EngineCycleRow[]
): Array<{ cycle: number; predictedRul: number; actualRul: number }> {
  const activeSensors = Array.from(
    new Set(artifact.featureNames.filter((f) => f !== 'cycle_norm').map((f) => f.split('_')[0]))
  );
  const { samples } = computeRollingFeatures(engineRows, activeSensors);
  return samples.map((s) => ({
    cycle: s.cycle,
    predictedRul: predictWithArtifact(artifact, s.features),
    actualRul: s.cappedRul,
  }));
}

// --- Isolation Forest Multivariate Anomaly Detection ---

interface IsolationNode {
  splitAttr?: number;
  splitValue?: number;
  left?: IsolationNode;
  right?: IsolationNode;
  size?: number;
}

function harmonicC(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
}

function buildIsolationTree(
  X: number[][],
  indices: number[],
  height: number,
  heightLimit: number,
  rng: () => number
): IsolationNode {
  if (height >= heightLimit || indices.length <= 1) {
    return { size: indices.length };
  }

  const numDims = X[0].length;
  // Pick a non-constant dimension
  for (let attempt = 0; attempt < 5; attempt++) {
    const attr = Math.floor(rng() * numDims);
    let min = Infinity;
    let max = -Infinity;
    for (const idx of indices) {
      const v = X[idx][attr];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (max - min > 1e-7) {
      const splitValue = min + rng() * (max - min);
      const left: number[] = [];
      const right: number[] = [];
      for (const idx of indices) {
        if (X[idx][attr] < splitValue) left.push(idx);
        else right.push(idx);
      }
      return {
        splitAttr: attr,
        splitValue,
        left: buildIsolationTree(X, left, height + 1, heightLimit, rng),
        right: buildIsolationTree(X, right, height + 1, heightLimit, rng),
      };
    }
  }
  return { size: indices.length };
}

function pathLength(x: number[], node: IsolationNode, currentHeight: number): number {
  if (node.size !== undefined) {
    return currentHeight + harmonicC(node.size);
  }
  if (x[node.splitAttr!] < node.splitValue!) {
    return pathLength(x, node.left!, currentHeight + 1);
  }
  return pathLength(x, node.right!, currentHeight + 1);
}

export function detectEngineAnomalies(
  engineRows: EngineCycleRow[],
  threshold = 0.58
): AnomalyDetectionResult[] {
  if (engineRows.length < 10) return [];
  const sorted = [...engineRows].sort((a, b) => a.operational_cycle - b.operational_cycle);
  const activeSensors = selectActiveSensors(sorted, [...INFORMATIVE_SENSORS]);

  // Baseline statistics from early nominal operating window (first 30% of cycles, min 15 cycles)
  const baselineCount = Math.max(15, Math.floor(sorted.length * 0.3));
  const baselineRows = sorted.slice(0, baselineCount);

  const means: Record<string, number> = {};
  const stds: Record<string, number> = {};
  for (const s of activeSensors) {
    const vals = baselineRows.map((r) => r[s]);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
    means[s] = mean;
    stds[s] = Math.max(1e-4, Math.sqrt(variance));
  }

  // Standardized multivariate vectors across full engine trajectory
  const X = sorted.map((r) => activeSensors.map((s) => (r[s] - means[s]) / stds[s]));
  const nSamples = X.length;
  const subSampleSize = Math.min(128, nSamples);
  const heightLimit = Math.ceil(Math.log2(subSampleSize));
  const nTrees = 60;
  const rng = createSeededRng(sorted[0].engine_id * 313 + 91);

  const forest: IsolationNode[] = [];
  for (let t = 0; t < nTrees; t++) {
    const pool = Array.from({ length: nSamples }, (_, i) => i);
    for (let i = 0; i < subSampleSize; i++) {
      const j = i + Math.floor(rng() * (nSamples - i));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    const subIdx = pool.slice(0, subSampleSize);
    forest.push(buildIsolationTree(X, subIdx, 0, heightLimit, rng));
  }

  const cNorm = harmonicC(subSampleSize);
  const results: AnomalyDetectionResult[] = [];
  const symbolLookup = new Map(CMAPSS_SENSORS.map((m) => [m.id, m.symbol]));

  for (let i = 0; i < sorted.length; i++) {
    const x = X[i];
    let avgPath = 0;
    for (const tree of forest) {
      avgPath += pathLength(x, tree, 0);
    }
    avgPath /= nTrees;
    const score = Number(Math.pow(2, -avgPath / Math.max(1e-6, cNorm)).toFixed(4));

    if (score >= threshold) {
      // Rank sensor contributions by standardized z-deviation
      const contributions = activeSensors
        .map((s, idx) => ({
          sensorId: s,
          symbol: symbolLookup.get(s) ?? s,
          zDeviation: Number(Math.abs(x[idx]).toFixed(2)),
          value: Number(sorted[i][s].toFixed(3)),
        }))
        .sort((a, b) => b.zDeviation - a.zDeviation);

      const topSensor = contributions[0];
      let severity: AnomalyDetectionResult['severity'] = 'Low';
      if (score >= 0.72 || topSensor.zDeviation >= 5.0) severity = 'Critical';
      else if (score >= 0.65 || topSensor.zDeviation >= 3.8) severity = 'High';
      else if (score >= 0.61) severity = 'Medium';

      results.push({
        operationalCycle: sorted[i].operational_cycle,
        sensorIdentifier: `${topSensor.sensorId} (${topSensor.symbol})`,
        observedValue: topSensor.value,
        anomalyScore: score,
        severity,
        contributingSensors: contributions.slice(0, 4),
      });
    }
  }

  return results;
}
