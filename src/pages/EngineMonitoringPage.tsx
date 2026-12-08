import React, { useEffect, useState } from 'react';
import {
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
import { EngineHealthDetail, EngineRecord, SensorMeta, SensorReadingRow } from '../types';
import { StatusIndicator } from '../components/StatusIndicator';

interface EngineMonitoringPageProps {
  engines: EngineRecord[];
  selectedEngineId: number | null;
  onSelectEngine: (id: number) => void;
}

const KEY_TELEMETRY_CHANNELS = [
  { id: 's3', label: 's3 · T30 (HPC Outlet Temp °R)', color: '#0A192F' },
  { id: 's4', label: 's4 · T50 (LPT Outlet Temp °R)', color: '#2563EB' },
  { id: 's11', label: 's11 · Ps30 (HPC Static Pressure psia)', color: '#0284C7' },
  { id: 's15', label: 's15 · BPR (Bypass Ratio)', color: '#D97706' },
];

export const EngineMonitoringPage: React.FC<EngineMonitoringPageProps> = ({
  engines,
  selectedEngineId,
  onSelectEngine,
}) => {
  const [health, setHealth] = useState<EngineHealthDetail | null>(null);
  const [readings, setReadings] = useState<SensorReadingRow[]>([]);
  const [catalog, setCatalog] = useState<SensorMeta[]>([]);
  const [activeChannel, setActiveChannel] = useState<string>('s4');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedEngineId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([api.getEngineHealth(selectedEngineId), api.getEngineSensors(selectedEngineId)])
      .then(([healthData, sensorData]) => {
        if (cancelled) return;
        setHealth(healthData);
        setReadings(sensorData.readings);
        setCatalog(sensorData.sensorCatalog);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load engine telemetry.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedEngineId]);

  if (!selectedEngineId || engines.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <h2 className="font-display text-lg font-semibold text-slate-900">No engine selected</h2>
        <p className="text-sm text-slate-600 mt-1">Upload and process a dataset to inspect engine telemetry.</p>
      </div>
    );
  }

  const activeMeta = catalog.find((c) => c.id === activeChannel);
  const latestReading = readings[readings.length - 1];

  return (
    <div className="space-y-6">
      {/* Header & Unit Selector */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {health?.engine.source_kind === 'sample' ? 'Sample Benchmark' : 'Uploaded Dataset'} · {health?.engine.dataset_type} · {health?.engine.operating_condition}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">
            Engine Unit Monitoring — {health?.engine.engine_code || '...'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Cycle-by-cycle thermodynamic gas-path telemetry, baseline-to-current sensor drift, and unit operational health state.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-slate-600 flex items-center gap-2">
            <span>Select Engine ID</span>
            <select
              value={selectedEngineId}
              onChange={(e) => onSelectEngine(Number(e.target.value))}
              className="h-9 px-3 font-mono text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {engines.map((eng) => (
                <option key={eng.id} value={eng.id}>
                  {eng.engine_code} · Cycle {eng.max_cycle}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-md px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* Unit Summary Strip */}
      {health && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs font-medium text-slate-500">Current Unit Status</p>
            <div className="mt-2">
              <StatusIndicator status={health.engine.current_status} />
            </div>
            <p className="mt-2 text-xs text-slate-500">Unit #{health.engine.unit_number} in {health.engine.dataset_name}</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs font-medium text-slate-500">Operational Cycles Recorded</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">{health.engine.max_cycle}</p>
            <p className="mt-1 text-xs text-slate-500">Flight-to-flight cycles ingested</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs font-medium text-slate-500">Latest Predicted RUL</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-[#0A192F] tabular-nums">
              {health.latestPrediction ? `${health.latestPrediction.predicted_rul.toFixed(1)} cycles` : 'Unavailable'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {health.latestPrediction ? health.latestPrediction.model_name : 'Run RUL prediction'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs font-medium text-slate-500">Detected Anomaly Events</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">{health.anomaliesCount}</p>
            <p className="mt-1 text-xs text-slate-500">Multivariate Isolation Forest flags</p>
          </div>
        </div>
      )}

      {/* Primary Gas-Path Trajectory Chart */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Operational Cycle Sensor Trajectory {activeMeta ? `— ${activeMeta.symbol} (${activeMeta.description})` : ''}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspecting how physical measurements evolve from initial nominal cycles to end-of-trajectory wear
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-md">
            {KEY_TELEMETRY_CHANNELS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveChannel(ch.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  activeChannel === ch.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ch.id.toUpperCase()}
              </button>
            ))}
            <select
              value={activeChannel}
              onChange={(e) => setActiveChannel(e.target.value)}
              className="h-7 px-2 text-xs bg-white border border-slate-300 rounded font-mono text-slate-800"
              aria-label="Choose any sensor channel"
            >
              {catalog.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.symbol}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="h-72">
          {loading ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">Loading sensor trace...</div>
          ) : (
            <ResponsiveContainer width="100%" height={288}>
              <LineChart data={readings} margin={{ top: 10, right: 20, left: 4, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="operational_cycle"
                  tick={{ fill: '#475569', fontSize: 11 }}
                  label={{ value: 'Operational Cycle', position: 'insideBottom', offset: -2, fill: '#64748B', fontSize: 11 }}
                />
                <YAxis
                  domain={['auto', 'auto']}
                  tick={{ fill: '#475569', fontSize: 11 }}
                  width={64}
                />
                <Tooltip
                  contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }}
                  formatter={(val: unknown) => [Number(val).toFixed(3), activeMeta ? `${activeMeta.symbol} (${activeMeta.unit})` : activeChannel]}
                  labelFormatter={(cycle) => `Cycle ${cycle}`}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line
                  type="monotone"
                  dataKey={activeChannel}
                  name={activeMeta ? `${activeMeta.id.toUpperCase()} · ${activeMeta.symbol} (${activeMeta.unit})` : activeChannel}
                  stroke="#1D4ED8"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Sensor Drift Summary & Latest Cycle Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">Early-Baseline vs Recent-Cycle Drift</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compares first 20 nominal cycles against final 20 operational cycles to isolate gradual physical degradation
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Sensor</th>
                  <th className="py-2.5 px-4">Parameter</th>
                  <th className="py-2.5 px-4 text-right">Early Mean</th>
                  <th className="py-2.5 px-4 text-right">Recent Mean</th>
                  <th className="py-2.5 px-4 text-right">Shift (Δ)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {health?.sensorDrifts.map((d) => (
                  <tr key={d.sensorId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                      {d.sensorId} · {d.symbol}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{d.description} ({d.unit})</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">{d.earlyBaseline}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">{d.recentMean}</td>
                    <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${Math.abs(d.pctChange) >= 0.4 ? 'text-amber-700' : 'text-slate-600'}`}>
                      {d.delta > 0 ? '+' : ''}{d.delta} ({d.pctChange > 0 ? '+' : ''}{d.pctChange}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">Latest Cycle Operating Snapshot</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Cycle {latestReading?.operational_cycle ?? '—'} operating settings & primary gas-path readings
          </p>

          {latestReading ? (
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2 flex justify-between">
                <span className="text-slate-600">Op Setting 1 (Altitude/TRA)</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">{Number(latestReading.op_setting_1).toFixed(4)}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-slate-600">Op Setting 2 (Mach)</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">{Number(latestReading.op_setting_2).toFixed(4)}</span>
              </div>
              <div className="py-2 flex justify-between">
                <span className="text-slate-600">Op Setting 3 (Throttle)</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">{Number(latestReading.op_setting_3).toFixed(2)}</span>
              </div>
              {['s2', 's3', 's4', 's7', 's9', 's11', 's12', 's15', 's17', 's20', 's21'].map((sid) => {
                const m = catalog.find((c) => c.id === sid);
                return (
                  <div key={sid} className="py-2 flex justify-between">
                    <span className="text-slate-600">{sid} · {m?.symbol}</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {Number(latestReading[sid]).toFixed(2)} {m?.unit}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No readings loaded.</p>
          )}
        </div>
      </div>
    </div>
  );
};
