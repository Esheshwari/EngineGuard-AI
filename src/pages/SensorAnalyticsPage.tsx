import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import { DatasetRecord, EngineRecord, SensorMeta, SensorReadingRow } from '../types';

interface SensorAnalyticsPageProps {
  datasets: DatasetRecord[];
  selectedDatasetId: number | null;
  engines: EngineRecord[];
  selectedEngineId: number | null;
  onSelectEngine: (id: number) => void;
}

export const SensorAnalyticsPage: React.FC<SensorAnalyticsPageProps> = ({
  datasets,
  selectedDatasetId,
  engines,
  selectedEngineId,
  onSelectEngine,
}) => {
  const [readings, setReadings] = useState<SensorReadingRow[]>([]);
  const [catalog, setCatalog] = useState<SensorMeta[]>([]);
  const [primarySensor, setPrimarySensor] = useState('s4');
  const [secondarySensor, setSecondarySensor] = useState('s11');
  const [loading, setLoading] = useState(false);

  const activeDataset = useMemo(() => {
    if (selectedDatasetId) return datasets.find((d) => d.id === selectedDatasetId) || datasets[0];
    const currentEngine = engines.find((e) => e.id === selectedEngineId);
    if (currentEngine) return datasets.find((d) => d.id === currentEngine.dataset_id) || datasets[0];
    return datasets[0];
  }, [datasets, selectedDatasetId, engines, selectedEngineId]);

  useEffect(() => {
    if (!selectedEngineId) return;
    let cancelled = false;
    setLoading(true);
    api
      .getEngineSensors(selectedEngineId)
      .then((res) => {
        if (!cancelled) {
          setReadings(res.readings);
          setCatalog(res.sensorCatalog);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedEngineId]);

  // Compute moving average overlay (window = 7) and normalized multi-sensor comparison
  const enrichedSeries = useMemo(() => {
    if (readings.length === 0) return [];
    const pVals = readings.map((r) => Number(r[primarySensor]));
    const sVals = readings.map((r) => Number(r[secondarySensor]));

    const pMean = pVals.reduce((a, b) => a + b, 0) / pVals.length;
    const pStd = Math.sqrt(pVals.reduce((a, b) => a + (b - pMean) ** 2, 0) / pVals.length) || 1;
    const sMean = sVals.reduce((a, b) => a + b, 0) / sVals.length;
    const sStd = Math.sqrt(sVals.reduce((a, b) => a + (b - sMean) ** 2, 0) / sVals.length) || 1;

    return readings.map((r, idx) => {
      const start = Math.max(0, idx - 6);
      const slice = pVals.slice(start, idx + 1);
      const ma7 = slice.reduce((a, b) => a + b, 0) / slice.length;
      return {
        cycle: r.operational_cycle,
        raw: Number(pVals[idx].toFixed(3)),
        ma7: Number(ma7.toFixed(3)),
        zPrimary: Number(((pVals[idx] - pMean) / pStd).toFixed(3)),
        zSecondary: Number(((sVals[idx] - sMean) / sStd).toFixed(3)),
        op1: Number(r.op_setting_1),
        op2: Number(r.op_setting_2),
      };
    });
  }, [readings, primarySensor, secondarySensor]);

  // Histogram distribution for primary sensor across selected engine
  const distributionBins = useMemo(() => {
    if (readings.length === 0) return [];
    const vals = readings.map((r) => Number(r[primarySensor]));
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    if (max - min < 1e-6) return [{ range: min.toFixed(2), count: vals.length }];
    const numBins = 12;
    const width = (max - min) / numBins;
    const bins = Array.from({ length: numBins }, (_, i) => ({
      range: (min + i * width).toFixed(2),
      count: 0,
    }));
    for (const v of vals) {
      const idx = Math.min(numBins - 1, Math.floor((v - min) / width));
      bins[idx].count++;
    }
    return bins;
  }, [readings, primarySensor]);

  const validation = activeDataset?.validation_summary;
  const corr = validation?.correlationMatrix;

  const pMeta = catalog.find((c) => c.id === primarySensor);
  const sMeta = catalog.find((c) => c.id === secondarySensor);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {activeDataset ? `${activeDataset.dataset_name} · ${activeDataset.dataset_type}` : 'Telemetry Analytics'}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">Sensor Analytics & Signal Quality</h1>
          <p className="mt-1 text-sm text-slate-600">
            Analyze individual sensor time-series with 7-cycle moving averages, standardized multi-sensor comparisons, correlation heatmaps, and dataset outlier audits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedEngineId ?? ''}
            onChange={(e) => onSelectEngine(Number(e.target.value))}
            className="h-9 px-3 font-mono text-xs bg-white border border-slate-300 rounded-md"
          >
            {engines.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {eng.engine_code}
              </option>
            ))}
          </select>

          <select
            value={primarySensor}
            onChange={(e) => setPrimarySensor(e.target.value)}
            className="h-9 px-3 font-mono text-xs bg-white border border-slate-300 rounded-md"
          >
            {catalog.map((s) => (
              <option key={s.id} value={s.id}>
                Primary: {s.id} · {s.symbol}
              </option>
            ))}
          </select>

          <select
            value={secondarySensor}
            onChange={(e) => setSecondarySensor(e.target.value)}
            className="h-9 px-3 font-mono text-xs bg-white border border-slate-300 rounded-md"
          >
            {catalog.map((s) => (
              <option key={s.id} value={s.id}>
                Compare: {s.id} · {s.symbol}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Data Quality Audit Bar */}
      {validation && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Valid Records</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">{validation.validRecords.toLocaleString()}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Missing-Value Rows</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">{validation.missingValueRows}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Duplicates Removed</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">{validation.duplicateRowsRemoved}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Active Channels</p>
            <p className="mt-1 font-mono text-xl font-semibold text-blue-700 tabular-nums">{validation.informativeSensors.length} / 21</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Constant Channels</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-700 tabular-nums">{validation.constantSensors.length}</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs text-slate-500">Operating Regimes</p>
            <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">{validation.operatingConditionsDetected}</p>
          </div>
        </div>
      )}

      {/* Charts Row 1: Individual Time-Series + Standardized Multi-Sensor Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            {pMeta ? `${pMeta.id.toUpperCase()} · ${pMeta.symbol} Raw vs 7-Cycle Moving Average` : 'Individual Sensor Trace'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Separates cycle-to-cycle measurement noise from underlying thermal/pressure drift
          </p>
          <div className="h-64">
            {loading ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">Loading...</div>
            ) : (
              <ResponsiveContainer width="100%" height={256}>
                <LineChart data={enrichedSeries} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="cycle" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: '#475569' }} width={58} />
                  <Tooltip contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="raw" name="Raw Signal" stroke="#94A3B8" strokeWidth={1.25} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="ma7" name="7-Cycle Moving Avg" stroke="#0A192F" strokeWidth={2.25} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Normalized Multi-Sensor Comparison (Z-Score)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Standardized trajectories comparing {pMeta?.symbol || primarySensor} against {sMeta?.symbol || secondarySensor} on unified σ scale
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height={256}>
              <LineChart data={enrichedSeries} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="cycle" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} width={46} />
                <Tooltip contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="zPrimary" name={`${primarySensor} (${pMeta?.symbol}) σ`} stroke="#1D4ED8" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="zSecondary" name={`${secondarySensor} (${sMeta?.symbol}) σ`} stroke="#D97706" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2: Distribution Histogram + Operating Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Sensor Value Distribution — {primarySensor.toUpperCase()} ({pMeta?.symbol})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Frequency histogram across selected engine operational cycles</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={distributionBins} margin={{ top: 5, right: 12, left: -12, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="range" tick={{ fontSize: 10, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }} />
                <Bar dataKey="count" name="Cycle Count" fill="#1D4ED8" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">Operating Settings Envelope (Op1 & Op2)</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Tracks flight-regime / ambient operating setting variation across engine cycles</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={enrichedSeries} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="cycle" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} width={54} />
                <Tooltip contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="op1" name="Op Setting 1" stroke="#0A192F" strokeWidth={1.75} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="op2" name="Op Setting 2" stroke="#0284C7" strokeWidth={1.75} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Correlation Heatmap */}
      {corr && corr.sensors.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Active Sensor Pearson Correlation Matrix</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Identifies coupled thermodynamic channels across {activeDataset?.dataset_name} (Blue = positive correlation, Amber = inverse correlation)
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono text-slate-500">
              <span>-1.0 Inverse</span>
              <span>0.0 Uncorrelated</span>
              <span>+1.0 Coupled</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="border-collapse text-[11px] font-mono">
              <thead>
                <tr>
                  <th className="p-1.5 text-left text-slate-500">Channel</th>
                  {corr.sensors.map((s) => (
                    <th key={s} className="p-1.5 text-center text-slate-700 font-semibold min-w-[54px]">
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {corr.sensors.map((rowSensor, i) => (
                  <tr key={rowSensor}>
                    <td className="p-1.5 font-semibold text-slate-700 whitespace-nowrap">{rowSensor}</td>
                    {corr.matrix[i].map((val, j) => {
                      const abs = Math.abs(val);
                      const bg =
                        val >= 0
                          ? `rgba(29, 78, 216, ${Math.min(0.85, abs * 0.78)})`
                          : `rgba(217, 119, 6, ${Math.min(0.85, abs * 0.78)})`;
                      const textColor = abs > 0.52 ? 'text-white' : 'text-slate-900';
                      return (
                        <td
                          key={`${i}-${j}`}
                          style={{ backgroundColor: bg }}
                          className={`p-1.5 text-center border border-white tabular-nums ${textColor}`}
                        >
                          {val.toFixed(2)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full 21-Sensor Statistical Audit Table */}
      {validation && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">21-Channel Distribution & IQR Outlier Summary</h2>
            <p className="text-xs text-slate-500 mt-0.5">Dataset-wide descriptive statistics and 1.5×IQR outlier counts across all 21 NASA C-MAPSS sensor channels</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Channel</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Mean</th>
                  <th className="py-2.5 px-4 text-right">Std Dev</th>
                  <th className="py-2.5 px-4 text-right">Min / Max</th>
                  <th className="py-2.5 px-4 text-right">IQR Outliers</th>
                  <th className="py-2.5 px-4">Signal State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {validation.sensorStats.map((st) => (
                  <tr key={st.sensorId} className="hover:bg-slate-50">
                    <td className="py-2 px-4 font-mono font-semibold text-slate-900">{st.sensorId} · {st.symbol}</td>
                    <td className="py-2 px-4 text-slate-600">{st.description} ({st.unit})</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{st.mean.toFixed(3)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{st.std.toFixed(4)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">{st.min.toFixed(2)} / {st.max.toFixed(2)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">{st.outlierCount}</td>
                    <td className="py-2 px-4 text-xs">
                      {st.isConstant ? (
                        <span className="text-slate-400">Zero-variance (Excluded)</span>
                      ) : (
                        <span className="text-blue-700 font-medium">Informative Feature</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
