import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import { DatasetRecord, ModelEvaluationRecord } from '../types';

interface ModelPerformancePageProps {
  datasets: DatasetRecord[];
  selectedDatasetId: number | null;
  onRefreshAll: () => void;
}

export const ModelPerformancePage: React.FC<ModelPerformancePageProps> = ({
  datasets,
  selectedDatasetId,
  onRefreshAll,
}) => {
  const [evaluations, setEvaluations] = useState<ModelEvaluationRecord[]>([]);
  const [selectedEvalId, setSelectedEvalId] = useState<number | null>(null);
  const [training, setTraining] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const targetDatasetId = selectedDatasetId || datasets[0]?.id || null;

  const loadEvaluations = async () => {
    const list = await api.getModelEvaluations(selectedDatasetId);
    setEvaluations(list);
    if (list.length > 0 && !list.some((e) => e.id === selectedEvalId)) {
      setSelectedEvalId(list[0].id);
    }
  };

  useEffect(() => {
    loadEvaluations().catch(() => {});
  }, [selectedDatasetId]);

  const handleTrain = async () => {
    if (!targetDatasetId) return;
    setTraining(true);
    setMsg(null);
    try {
      const res = await api.trainModels(targetDatasetId);
      setMsg(
        `Trained Random Forest (RMSE ${res.evaluations[0].rmse}) and Gradient Boosting (RMSE ${res.evaluations[1].rmse}) on held-out engine split.`
      );
      await loadEvaluations();
      onRefreshAll();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Model training failed.');
    } finally {
      setTraining(false);
    }
  };

  const activeEval = evaluations.find((e) => e.id === selectedEvalId) || evaluations[0];
  const validationPoints = activeEval?.metrics?.validationPoints || [];

  const featureImportanceData = activeEval?.metrics?.featureImportances
    ? Object.entries(activeEval.metrics.featureImportances)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([feature, importance]) => ({
          feature,
          importance: Number((importance * 100).toFixed(2)),
        }))
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Supervised RUL Regression Evaluation · Engine-ID Leakage-Free Split
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">Model Performance & Validation</h1>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            Compares Random Forest and Gradient Boosting regressors trained on rolling sensor features using held-out engine trajectories for RMSE, MAE, and R² validation.
          </p>
        </div>

        <button
          type="button"
          disabled={training || !targetDatasetId}
          onClick={handleTrain}
          className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-medium text-white bg-[#0A192F] rounded-md hover:bg-[#13294B] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${training ? 'animate-spin' : ''}`} />
          {training ? 'Training Models...' : 'Train & Benchmark Models'}
        </button>
      </div>

      {msg && (
        <div className="bg-white border border-slate-300 rounded-md px-4 py-2.5 text-xs font-medium text-slate-800">
          {msg}
        </div>
      )}

      {/* Evaluation Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Model Evaluation Benchmark Registry</h2>
            <p className="text-xs text-slate-500 mt-0.5">Select any trained model row to inspect its Actual vs Predicted validation scatter and feature weights</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Model Architecture</th>
                <th className="py-2.5 px-4">Version</th>
                <th className="py-2.5 px-4">Dataset Version</th>
                <th className="py-2.5 px-4 text-right">RMSE (Cycles)</th>
                <th className="py-2.5 px-4 text-right">MAE (Cycles)</th>
                <th className="py-2.5 px-4 text-right">R²</th>
                <th className="py-2.5 px-4 text-right">Train / Val Engines</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {evaluations.map((ev) => {
                const selected = activeEval?.id === ev.id;
                return (
                  <tr
                    key={ev.id}
                    onClick={() => setSelectedEvalId(ev.id)}
                    className={`cursor-pointer transition-colors ${selected ? 'bg-blue-50/70' : 'hover:bg-slate-50'}`}
                  >
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{ev.model_name}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{ev.model_version}</td>
                    <td className="py-2.5 px-4 text-slate-700">{ev.dataset_version}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0A192F]">{ev.rmse.toFixed(3)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">{ev.mae.toFixed(3)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">{ev.r2_score.toFixed(4)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {ev.train_engines} / {ev.val_engines}
                    </td>
                  </tr>
                );
              })}
              {evaluations.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No model evaluations recorded yet. Click "Train & Benchmark Models" to evaluate on your dataset.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Actual vs Predicted RUL + Feature Importances */}
      {activeEval && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Actual vs Predicted RUL — {activeEval.model_name}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 mb-4">
              Held-out validation engine predictions ({activeEval.val_engines} validation engines · RMSE {activeEval.rmse.toFixed(2)} cycles)
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height={288}>
                <ScatterChart margin={{ top: 10, right: 20, left: 0, bottom: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    type="number"
                    dataKey="actualRul"
                    name="Actual RUL"
                    domain={[0, 130]}
                    tick={{ fontSize: 11, fill: '#475569' }}
                    label={{ value: 'Actual RUL (cycles)', position: 'insideBottom', offset: -6, fill: '#64748B', fontSize: 11 }}
                  />
                  <YAxis
                    type="number"
                    dataKey="predictedRul"
                    name="Predicted RUL"
                    domain={[0, 130]}
                    tick={{ fontSize: 11, fill: '#475569' }}
                    width={46}
                  />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3' }}
                    contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Scatter name="Validation Cycles" data={validationPoints} fill="#1D4ED8" fillOpacity={0.65} />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Top Engineered Feature Importances (%)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 mb-4">
              Variance reduction contribution across rolling averages (ma5), deviations (std5), and slopes (slope10)
            </p>
            <div className="h-72">
              <ResponsiveContainer width="100%" height={288}>
                <BarChart data={featureImportanceData} layout="vertical" margin={{ top: 5, right: 20, left: 30, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                  <YAxis type="category" dataKey="feature" tick={{ fontSize: 11, fill: '#334155' }} width={90} />
                  <Tooltip contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }} />
                  <Bar dataKey="importance" name="Importance (%)" fill="#0A192F" radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
