import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play } from 'lucide-react';
import { api } from '../services/api';
import { AnomalyEventRecord, EngineRecord } from '../types';
import { StatusIndicator } from '../components/StatusIndicator';

interface AnomalyDetectionPageProps {
  engines: EngineRecord[];
  selectedEngineId: number | null;
  onSelectEngine: (id: number) => void;
  onRefreshAll: () => void;
}

const SEVERITY_COLORS: Record<string, string> = {
  Low: '#64748B',
  Medium: '#D97706',
  High: '#EA580C',
  Critical: '#B91C1C',
};

export const AnomalyDetectionPage: React.FC<AnomalyDetectionPageProps> = ({
  engines,
  selectedEngineId,
  onSelectEngine,
  onRefreshAll,
}) => {
  const [anomalies, setAnomalies] = useState<AnomalyEventRecord[]>([]);
  const [threshold, setThreshold] = useState(0.60);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAnomalies = async (engId: number) => {
    setLoading(true);
    try {
      const list = await api.getEngineAnomalies(engId);
      setAnomalies(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!selectedEngineId) return;
    loadAnomalies(selectedEngineId).catch(() => {});
  }, [selectedEngineId]);

  const handleRunDetection = async () => {
    if (!selectedEngineId) return;
    setRunning(true);
    setStatusMsg(null);
    try {
      const res = await api.detectEngineAnomalies(selectedEngineId, threshold);
      setStatusMsg(
        `Isolation Forest scan complete on ${res.engineCode} (threshold ${res.threshold.toFixed(2)}): ${res.anomaliesDetected} abnormal operational cycles detected.`
      );
      await loadAnomalies(selectedEngineId);
      onRefreshAll();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Anomaly detection failed.');
    } finally {
      setRunning(false);
    }
  };

  const chartData = [...anomalies]
    .sort((a, b) => a.operational_cycle - b.operational_cycle)
    .map((a) => ({
      cycle: a.operational_cycle,
      score: a.anomaly_score,
      severity: a.severity,
      sensor: a.sensor_identifier,
    }));

  const currentEngine = engines.find((e) => e.id === selectedEngineId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Unsupervised Multivariate Scoring · {currentEngine?.engine_code || 'Select Engine'}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">Isolation Forest Anomaly Detection</h1>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            Identifies abnormal multivariate sensor combinations relative to each engine's early nominal baseline and attributes excursions to top contributing sensor channels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <select
            value={selectedEngineId ?? ''}
            onChange={(e) => onSelectEngine(Number(e.target.value))}
            className="h-9 px-3 font-mono text-xs bg-white border border-slate-300 rounded-md"
          >
            {engines.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {eng.engine_code} ({eng.anomaly_count} events)
              </option>
            ))}
          </select>

          <label className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-300 rounded-md px-3 h-9">
            <span className="whitespace-nowrap">Score Threshold</span>
            <input
              type="number"
              min={0.5}
              max={0.85}
              step={0.02}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="w-14 font-mono text-xs text-slate-900 focus:outline-none"
            />
          </label>

          <button
            type="button"
            disabled={running || !selectedEngineId}
            onClick={handleRunDetection}
            className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-medium text-white bg-[#0A192F] rounded-md hover:bg-[#13294B] disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? 'Scanning...' : 'Run Isolation Forest'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="bg-white border border-slate-300 rounded-md px-4 py-2.5 text-xs font-medium text-slate-800">
          {statusMsg}
        </div>
      )}

      {/* Anomaly Score Timeline */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Anomaly Score by Operational Cycle</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Isolation Forest normalized path-length score s(x, n) across flagged cycles (scores closer to 1.0 indicate shorter isolation paths)
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">{anomalies.length} events flagged</span>
        </div>

        <div className="h-64">
          {loading ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">Loading anomaly events...</div>
          ) : chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={256}>
              <BarChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="cycle" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis domain={[0.45, 0.9]} tick={{ fontSize: 11, fill: '#475569' }} width={44} />
                <Tooltip
                  contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }}
                  formatter={(v: unknown) => [Number(v).toFixed(4), 'Anomaly Score']}
                  labelFormatter={(c) => `Operational Cycle ${c}`}
                />
                <ReferenceLine y={threshold} stroke="#B91C1C" strokeDasharray="4 4" />
                <Bar dataKey="score" name="Anomaly Score" radius={[3, 3, 0, 0]} maxBarSize={24}>
                  {chartData.map((entry, idx) => (
                    <Cell key={idx} fill={SEVERITY_COLORS[entry.severity] || '#1D4ED8'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              No operational cycles exceeded the {threshold.toFixed(2)} anomaly score threshold for this unit.
            </div>
          )}
        </div>
      </div>

      {/* Historical Anomaly Event Register */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">Anomaly Event Log & Channel Attribution</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Lists primary sensor excursion, observed physical value, Isolation Forest score, and top standardized Z-deviation contributors
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Cycle</th>
                <th className="py-2.5 px-4">Primary Sensor</th>
                <th className="py-2.5 px-4 text-right">Observed Value</th>
                <th className="py-2.5 px-4 text-right">Anomaly Score</th>
                <th className="py-2.5 px-4">Severity</th>
                <th className="py-2.5 px-4">Top Contributing Channels (|Z| vs Baseline)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {anomalies.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono font-semibold tabular-nums text-slate-900">{a.operational_cycle}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-800">{a.sensor_identifier}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">{a.observed_value.toFixed(3)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">{a.anomaly_score.toFixed(4)}</td>
                  <td className="py-2.5 px-4">
                    <StatusIndicator status={a.severity} />
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-600">
                    {a.contributing_sensors.map((c) => `${c.sensorId}(${c.symbol}): ${c.zDeviation}σ`).join(' · ')}
                  </td>
                </tr>
              ))}
              {anomalies.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No anomaly events recorded at current threshold.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
