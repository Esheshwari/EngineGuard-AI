import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Info, Play } from 'lucide-react';
import { api } from '../services/api';
import { EngineHealthDetail, EngineRecord, PredictionRecord } from '../types';
import { StatusIndicator } from '../components/StatusIndicator';

interface PredictiveMaintenancePageProps {
  engines: EngineRecord[];
  selectedEngineId: number | null;
  onSelectEngine: (id: number) => void;
  onRefreshAll: () => void;
}

export const PredictiveMaintenancePage: React.FC<PredictiveMaintenancePageProps> = ({
  engines,
  selectedEngineId,
  onSelectEngine,
  onRefreshAll,
}) => {
  const [health, setHealth] = useState<EngineHealthDetail | null>(null);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [modelPref, setModelPref] = useState<'rf' | 'gb'>('rf');
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadData = async (engId: number) => {
    const [h, preds] = await Promise.all([api.getEngineHealth(engId), api.getEnginePredictions(engId)]);
    setHealth(h);
    setPredictions(preds);
  };

  useEffect(() => {
    if (!selectedEngineId) return;
    loadData(selectedEngineId).catch(() => {});
  }, [selectedEngineId]);

  const handlePredict = async () => {
    if (!selectedEngineId) return;
    setRunning(true);
    setMessage(null);
    try {
      const res = await api.predictEngineRul(selectedEngineId, modelPref);
      setMessage(
        `${res.modelName} (${res.modelVersion}) executed: Estimated ${res.latestPrediction.predictedRul.toFixed(1)} cycles remaining at Cycle ${res.latestPrediction.cycle}.`
      );
      await loadData(selectedEngineId);
      onRefreshAll();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Prediction execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const latestPred = health?.latestPrediction;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Prognostics & Maintenance Scheduling · {health?.engine.engine_code || 'Select Unit'}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">Predictive Maintenance & RUL Estimation</h1>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            Tracks Remaining Useful Life degradation curves derived from rolling sensor statistics and generates maintenance advisories distinct from isolated sensor anomalies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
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
            value={modelPref}
            onChange={(e) => setModelPref(e.target.value as 'rf' | 'gb')}
            className="h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
          >
            <option value="rf">Random Forest Regressor</option>
            <option value="gb">Gradient Boosting Regressor</option>
          </select>

          <button
            type="button"
            disabled={running || !selectedEngineId}
            onClick={handlePredict}
            className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-medium text-white bg-[#0A192F] rounded-md hover:bg-[#13294B] disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? 'Running Inference...' : 'Run RUL Prediction'}
          </button>
        </div>
      </div>

      {/* Engineering Disclaimer Banner (No border-l-4 cliché, clean full hairline border) */}
      <div className="bg-blue-50/60 border border-blue-200 rounded-lg px-4 py-3 flex items-start gap-3">
        <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <p className="text-xs text-slate-700 leading-relaxed">
          <strong className="font-semibold text-slate-900">Engineering Interpretation Notice:</strong> Predicted RUL values are statistical estimates inferred from historical run-to-failure sensor trajectories (piecewise capped at 125 cycles) and do not constitute confirmed mechanical failures. Transient anomaly spikes are evaluated separately from sustained RUL wear trends.
        </p>
      </div>

      {message && (
        <div className="bg-white border border-slate-300 rounded-md px-4 py-2.5 text-xs font-medium text-slate-800">
          {message}
        </div>
      )}

      {/* Key Prognostic KPIs */}
      {health && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs text-slate-500">Predicted Remaining Useful Life</p>
            <p className="mt-2 font-mono text-3xl font-semibold text-[#0A192F] tabular-nums">
              {latestPred ? `${latestPred.predicted_rul.toFixed(1)}` : '—'}
              <span className="text-xs font-normal text-slate-500 ml-1.5">cycles</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {latestPred ? `${latestPred.model_name} (${latestPred.model_version})` : 'Run model inference'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs text-slate-500">Observed Flight Cycles</p>
            <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">{health.engine.max_cycle}</p>
            <p className="mt-1 text-xs text-slate-500">Current operational age</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs text-slate-500">Condition Assessment</p>
            <div className="mt-2.5">
              <StatusIndicator status={health.engine.current_status} />
            </div>
            <p className="mt-2 text-xs text-slate-500">Distinguishes wear vs transient spikes</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs text-slate-500">Isolated Anomaly Events</p>
            <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">{health.anomaliesCount}</p>
            <p className="mt-1 text-xs text-slate-500">Multivariate sensor excursions</p>
          </div>
        </div>
      )}

      {/* RUL Degradation Progression Chart */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Remaining Useful Life Degradation Progression
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Model-predicted RUL trajectory vs piecewise run-to-failure benchmark label across operational cycles
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">Advisory Threshold: 40 cycles · Critical: 25 cycles</span>
        </div>

        <div className="h-72">
          {health && health.rulProgression.length > 0 ? (
            <ResponsiveContainer width="100%" height={288}>
              <LineChart data={health.rulProgression} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="cycle"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  label={{ value: 'Operational Cycle', position: 'insideBottom', offset: -2, fill: '#64748B', fontSize: 11 }}
                />
                <YAxis domain={[0, 130]} tick={{ fontSize: 11, fill: '#475569' }} width={46} />
                <Tooltip contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine y={25} stroke="#B91C1C" strokeDasharray="4 4" label={{ value: 'Critical (25)', fill: '#B91C1C', fontSize: 10 }} />
                <Line type="monotone" dataKey="actualRul" name="Piecewise Ground-Truth RUL" stroke="#94A3B8" strokeWidth={1.75} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="predictedRul" name="Model Predicted RUL" stroke="#1D4ED8" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              Run RUL inference or process the dataset to view degradation progression.
            </div>
          )}
        </div>
      </div>

      {/* Maintenance Recommendations & Prediction Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">Engineering Maintenance Recommendations</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Actionable shop advisories derived from RUL margin and anomaly persistence</p>

          {health && health.maintenance.length > 0 ? (
            <div className="space-y-4">
              {health.maintenance.map((m) => (
                <div key={m.id} className="border border-slate-200 rounded-md p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <StatusIndicator status={m.priority} />
                    <span className="text-xs font-mono text-slate-400">{new Date(m.record_timestamp).toLocaleString()}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-900">{m.detected_issue}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    <span className="font-medium text-slate-800">Recommended Action:</span> {m.maintenance_recommendation}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-6 text-center">No maintenance recommendations recorded for this unit.</p>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">Engine Prediction History</h2>
            <p className="text-xs text-slate-500 mt-0.5">Persisted RUL inference checkpoints stored in database</p>
          </div>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Cycle</th>
                  <th className="py-2.5 px-4">Model</th>
                  <th className="py-2.5 px-4 text-right">Predicted RUL</th>
                  <th className="py-2.5 px-4 text-right">Actual RUL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {predictions.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2 px-4 font-mono tabular-nums">{p.metadata?.cycle ?? 'Latest'}</td>
                    <td className="py-2 px-4 text-slate-700">{p.model_name} · {p.model_version}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">{p.predicted_rul.toFixed(1)}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">{p.actual_rul !== null ? p.actual_rul.toFixed(1) : '—'}</td>
                  </tr>
                ))}
                {predictions.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">No predictions recorded yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
