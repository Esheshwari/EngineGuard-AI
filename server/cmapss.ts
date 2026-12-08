import crypto from 'crypto';

export interface SensorMeta {
  id: string;
  symbol: string;
  description: string;
  unit: string;
  subsystem: 'Fan / LPC' | 'Core / HPC' | 'Combustor / HPT' | 'LPT / Exhaust' | 'Fuel / Bleed';
}

export const CMAPSS_SENSORS: SensorMeta[] = [
  { id: 's1', symbol: 'T2', description: 'Total temperature at fan inlet', unit: '°R', subsystem: 'Fan / LPC' },
  { id: 's2', symbol: 'T24', description: 'Total temperature at LPC outlet', unit: '°R', subsystem: 'Fan / LPC' },
  { id: 's3', symbol: 'T30', description: 'Total temperature at HPC outlet', unit: '°R', subsystem: 'Core / HPC' },
  { id: 's4', symbol: 'T50', description: 'Total temperature at LPT outlet', unit: '°R', subsystem: 'LPT / Exhaust' },
  { id: 's5', symbol: 'P2', description: 'Pressure at fan inlet', unit: 'psia', subsystem: 'Fan / LPC' },
  { id: 's6', symbol: 'P15', description: 'Total pressure in bypass-duct', unit: 'psia', subsystem: 'Fan / LPC' },
  { id: 's7', symbol: 'P30', description: 'Total pressure at HPC outlet', unit: 'psia', subsystem: 'Core / HPC' },
  { id: 's8', symbol: 'Nf', description: 'Physical fan speed', unit: 'rpm', subsystem: 'Fan / LPC' },
  { id: 's9', symbol: 'Nc', description: 'Physical core speed', unit: 'rpm', subsystem: 'Core / HPC' },
  { id: 's10', symbol: 'epr', description: 'Engine pressure ratio (P50/P2)', unit: 'ratio', subsystem: 'LPT / Exhaust' },
  { id: 's11', symbol: 'Ps30', description: 'Static pressure at HPC outlet', unit: 'psia', subsystem: 'Core / HPC' },
  { id: 's12', symbol: 'phi', description: 'Ratio of fuel flow to Ps30', unit: 'pps/psi', subsystem: 'Fuel / Bleed' },
  { id: 's13', symbol: 'NRf', description: 'Corrected fan speed', unit: 'rpm', subsystem: 'Fan / LPC' },
  { id: 's14', symbol: 'NRc', description: 'Corrected core speed', unit: 'rpm', subsystem: 'Core / HPC' },
  { id: 's15', symbol: 'BPR', description: 'Bypass ratio', unit: 'ratio', subsystem: 'Fan / LPC' },
  { id: 's16', symbol: 'farB', description: 'Burner fuel-air ratio', unit: 'ratio', subsystem: 'Combustor / HPT' },
  { id: 's17', symbol: 'htBleed', description: 'Bleed enthalpy', unit: 'BTU/lbm', subsystem: 'Fuel / Bleed' },
  { id: 's18', symbol: 'Nf_dmd', description: 'Demanded fan speed', unit: 'rpm', subsystem: 'Fan / LPC' },
  { id: 's19', symbol: 'PCNfR_dmd', description: 'Demanded corrected fan speed', unit: '%', subsystem: 'Fan / LPC' },
  { id: 's20', symbol: 'W31', description: 'HPT coolant bleed', unit: 'lbm/s', subsystem: 'Combustor / HPT' },
  { id: 's21', symbol: 'W32', description: 'LPT coolant bleed', unit: 'lbm/s', subsystem: 'LPT / Exhaust' },
];

export const INFORMATIVE_SENSORS = [
  's2', 's3', 's4', 's7', 's8', 's9', 's11', 's12', 's13', 's14', 's15', 's17', 's20', 's21',
] as const;

export type DatasetSubset = 'FD001' | 'FD002' | 'FD003' | 'FD004' | 'CUSTOM';

export interface ParsedReading {
  unitNumber: number;
  operationalCycle: number;
  opSetting1: number;
  opSetting2: number;
  opSetting3: number;
  sensors: Record<string, number>;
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

export interface ParseResult {
  readings: ParsedReading[];
  validation: ValidationSummary;
  fileHash: string;
}

export function detectDatasetType(filename: string, explicitType?: string): DatasetSubset {
  if (explicitType && ['FD001', 'FD002', 'FD003', 'FD004', 'CUSTOM'].includes(explicitType.toUpperCase())) {
    return explicitType.toUpperCase() as DatasetSubset;
  }
  const upper = filename.toUpperCase();
  if (upper.includes('FD001')) return 'FD001';
  if (upper.includes('FD002')) return 'FD002';
  if (upper.includes('FD003')) return 'FD003';
  if (upper.includes('FD004')) return 'FD004';
  return 'CUSTOM';
}

export function describeOperatingCondition(subset: DatasetSubset, readings: ParsedReading[]): string {
  const uniqueOps = new Set(
    readings.map((r) => `${Math.round(r.opSetting1)}_${r.opSetting2.toFixed(1)}_${Math.round(r.opSetting3)}`)
  );
  if (subset === 'FD001') return 'Sea-Level Static (1 Op Condition, HPC Degradation)';
  if (subset === 'FD002') return `Multi-Regime Flight Envelope (${Math.min(6, uniqueOps.size)} Op Conditions, HPC Degradation)`;
  if (subset === 'FD003') return 'Sea-Level Static (1 Op Condition, HPC + Fan Degradation)';
  if (subset === 'FD004') return `Multi-Regime Flight Envelope (${Math.min(6, uniqueOps.size)} Op Conditions, HPC + Fan Degradation)`;
  return uniqueOps.size > 2
    ? `Variable Operating Envelope (${uniqueOps.size} regimes detected)`
    : 'Single Operating Regime';
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function parseCmapssContent(rawText: string): ParseResult {
  const fileHash = crypto.createHash('sha256').update(rawText).digest('hex');
  const lines = rawText.split(/\r?\n/);

  let totalLines = 0;
  let missingValueRows = 0;
  let duplicateRowsRemoved = 0;
  let malformedRows = 0;

  const seenKeys = new Set<string>();
  const readings: ParsedReading[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    totalLines++;

    // Skip CSV header row if present
    if (i === 0 && /[a-zA-Z]/.test(trimmed)) {
      const tokens = trimmed.split(/[,\s;]+/).filter(Boolean);
      if (tokens.some((t) => Number.isNaN(Number(t)))) {
        totalLines--;
        continue;
      }
    }

    const parts = trimmed.includes(',')
      ? trimmed.split(',').map((p) => p.trim())
      : trimmed.split(/\s+/);

    if (parts.length < 26) {
      malformedRows++;
      continue;
    }

    const nums = parts.slice(0, 26).map((v) => (v === '' || v.toLowerCase() === 'nan' || v.toLowerCase() === 'null' ? NaN : Number(v)));
    if (nums.some((n) => !Number.isFinite(n))) {
      missingValueRows++;
      continue;
    }

    const unitNumber = Math.round(nums[0]);
    const operationalCycle = Math.round(nums[1]);
    if (unitNumber <= 0 || operationalCycle <= 0) {
      malformedRows++;
      continue;
    }

    const dedupKey = `${unitNumber}:${operationalCycle}`;
    if (seenKeys.has(dedupKey)) {
      duplicateRowsRemoved++;
      continue;
    }
    seenKeys.add(dedupKey);

    const sensors: Record<string, number> = {};
    for (let s = 1; s <= 21; s++) {
      sensors[`s${s}`] = nums[4 + s];
    }

    readings.push({
      unitNumber,
      operationalCycle,
      opSetting1: nums[2],
      opSetting2: nums[3],
      opSetting3: nums[4],
      sensors,
    });
  }

  if (readings.length === 0) {
    throw new Error(
      'No valid NASA C-MAPSS rows detected. Expected 26 numeric columns: unit_id, cycle, op1, op2, op3, and 21 sensor channels (s1–s21).'
    );
  }

  readings.sort((a, b) => (a.unitNumber !== b.unitNumber ? a.unitNumber - b.unitNumber : a.operationalCycle - b.operationalCycle));

  const engineSet = new Set(readings.map((r) => r.unitNumber));
  const cycles = readings.map((r) => r.operationalCycle);
  const minCycleObserved = Math.min(...cycles);
  const maxCycleObserved = Math.max(...cycles);

  const uniqueOpRegimes = new Set(
    readings.map((r) => `${Math.round(r.opSetting1)}_${r.opSetting2.toFixed(2)}_${Math.round(r.opSetting3)}`)
  );

  // Compute sensor statistics & outliers
  const sensorStats: SensorStatSummary[] = [];
  const informativeSensors: string[] = [];
  const constantSensors: string[] = [];

  for (const meta of CMAPSS_SENSORS) {
    const vals = readings.map((r) => r.sensors[meta.id]);
    const sorted = [...vals].sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const mean = vals.reduce((acc, v) => acc + v, 0) / vals.length;
    const variance = vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance);
    const q25 = quantile(sorted, 0.25);
    const median = quantile(sorted, 0.5);
    const q75 = quantile(sorted, 0.75);
    const iqr = q75 - q25;
    const lowerFence = q25 - 1.5 * iqr;
    const upperFence = q75 + 1.5 * iqr;
    const isConstant = std < 1e-6;
    const outlierCount = isConstant
      ? 0
      : vals.filter((v) => v < lowerFence || v > upperFence).length;

    if (isConstant) {
      constantSensors.push(meta.id);
    } else {
      informativeSensors.push(meta.id);
    }

    sensorStats.push({
      sensorId: meta.id,
      symbol: meta.symbol,
      description: meta.description,
      unit: meta.unit,
      min: Number(min.toFixed(4)),
      max: Number(max.toFixed(4)),
      mean: Number(mean.toFixed(4)),
      std: Number(std.toFixed(4)),
      q25: Number(q25.toFixed(4)),
      median: Number(median.toFixed(4)),
      q75: Number(q75.toFixed(4)),
      iqr: Number(iqr.toFixed(4)),
      outlierCount,
      isConstant,
    });
  }

  // Correlation matrix across top informative sensors (up to 12 for crisp visualization)
  const corrSensors = informativeSensors.slice(0, 12);
  const means: Record<string, number> = {};
  const stds: Record<string, number> = {};
  for (const sid of corrSensors) {
    const st = sensorStats.find((s) => s.sensorId === sid)!;
    means[sid] = st.mean;
    stds[sid] = st.std || 1;
  }

  const matrix: number[][] = corrSensors.map(() => new Array(corrSensors.length).fill(0));
  for (let i = 0; i < corrSensors.length; i++) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < corrSensors.length; j++) {
      const sA = corrSensors[i];
      const sB = corrSensors[j];
      let sum = 0;
      for (const r of readings) {
        sum += ((r.sensors[sA] - means[sA]) / stds[sA]) * ((r.sensors[sB] - means[sB]) / stds[sB]);
      }
      const corr = Number((sum / readings.length).toFixed(3));
      matrix[i][j] = corr;
      matrix[j][i] = corr;
    }
  }

  return {
    readings,
    fileHash,
    validation: {
      totalLines,
      validRecords: readings.length,
      missingValueRows,
      duplicateRowsRemoved,
      malformedRows,
      engineCount: engineSet.size,
      minCycleObserved,
      maxCycleObserved,
      informativeSensors,
      constantSensors,
      sensorStats,
      correlationMatrix: { sensors: corrSensors, matrix },
      operatingConditionsDetected: uniqueOpRegimes.size,
    },
  };
}

// Deterministic pseudo-random generator for reproducible NASA C-MAPSS FD001-style benchmark trajectories
function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function generateSampleCmapssBenchmarkText(): string {
  const rand = createRng(42071);
  const normal = () => {
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  // 16 engines with varied run-to-failure lifespans (155 to 275 cycles)
  const engineLifespans = [192, 245, 178, 214, 263, 164, 231, 205, 187, 252, 169, 224, 198, 238, 174, 219];
  const lines: string[] = [];

  for (let idx = 0; idx < engineLifespans.length; idx++) {
    const unit = idx + 1;
    const maxCycle = engineLifespans[idx];
    const faultOnset = Math.floor(maxCycle * (0.48 + rand() * 0.16));
    const severityFactor = 0.85 + rand() * 0.35;

    // Select 2 engines to exhibit mid-life sensor transient anomalies prior to end-of-life wear
    const hasTransientSpike = unit === 3 || unit === 11;
    const spikeCycle = Math.floor(maxCycle * 0.58);

    for (let t = 1; t <= maxCycle; t++) {
      const progress = t <= faultOnset ? 0 : Math.pow((t - faultOnset) / (maxCycle - faultOnset), 1.55) * severityFactor;
      const spike = hasTransientSpike && Math.abs(t - spikeCycle) <= 1 ? 1.0 : 0.0;

      const op1 = Number((normal() * 0.0022).toFixed(4));
      const op2 = Number((normal() * 0.0003).toFixed(4));
      const op3 = 100.0;

      // Realistic NASA C-MAPSS FD001 physical baselines and wear directions
      const s1 = 518.67;
      const s2 = 641.82 + 1.85 * progress + normal() * 0.28 + spike * 2.4;
      const s3 = 1582.5 + 21.4 * progress + normal() * 2.9 + spike * 16.5;
      const s4 = 1398.2 + 27.5 * progress + normal() * 3.4 + spike * 22.0;
      const s5 = 14.62;
      const s6 = 21.61;
      const s7 = 554.35 - 3.1 * progress + normal() * 0.42 - spike * 2.8;
      const s8 = 2388.02 + 0.38 * progress + normal() * 0.04;
      const s9 = 9046.2 + 42.0 * progress + normal() * 4.5 + spike * 34.0;
      const s10 = 1.3;
      const s11 = 47.18 + 1.28 * progress + normal() * 0.14 + spike * 0.95;
      const s12 = 522.18 - 2.65 * progress + normal() * 0.38 - spike * 2.1;
      const s13 = 2388.03 + 0.36 * progress + normal() * 0.04;
      const s14 = 8129.4 + 34.0 * progress + normal() * 4.1;
      const s15 = 8.405 + 0.115 * progress + normal() * 0.018 + spike * 0.085;
      const s16 = 0.03;
      const s17 = 391.2 + 5.8 * progress + normal() * 0.85 + spike * 4.5;
      const s18 = 2388;
      const s19 = 100.0;
      const s20 = 39.04 - 0.82 * progress + normal() * 0.09 - spike * 0.65;
      const s21 = 23.42 - 0.51 * progress + normal() * 0.055 - spike * 0.38;

      const row = [
        unit,
        t,
        op1,
        op2,
        op3,
        s1.toFixed(2),
        s2.toFixed(2),
        s3.toFixed(2),
        s4.toFixed(2),
        s5.toFixed(2),
        s6.toFixed(2),
        s7.toFixed(2),
        s8.toFixed(2),
        s9.toFixed(2),
        s10.toFixed(2),
        s11.toFixed(2),
        s12.toFixed(2),
        s13.toFixed(2),
        s14.toFixed(2),
        s15.toFixed(4),
        s16.toFixed(2),
        s17.toFixed(0),
        s18.toFixed(0),
        s19.toFixed(2),
        s20.toFixed(2),
        s21.toFixed(4),
      ];
      lines.push(row.join(' '));
    }
  }

  return lines.join('\n');
}
