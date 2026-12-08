import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Upload } from 'lucide-react';
import { DatasetRecord, OverviewResponse, PageKey } from '../types';
import { StatusIndicator } from '../components/StatusIndicator';

interface OverviewPageProps {
  overview: OverviewResponse | null;
  datasets: DatasetRecord[];
  selectedDatasetId: number | null;
  loading: boolean;
  onSelectEngine: (engineId: number, navigateTo?: PageKey) => void;
  onNavigate: (page: PageKey) => void;
}

const STATUS_BAR_COLORS: Record<string, string> = {
  Nominal: '#15803D',
  Advisory: '#B45309',
  Critical: '#B91C1C',
};

export const OverviewPage: React.FC<OverviewPageProps> = ({
  overview,
  datasets,
  selectedDatasetId,
  loading,
  onSelectEngine,
  onNavigate,
}) => {
  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
        <h2 className="font-display text-lg font-semibold text-slate-900">No fleet telemetry available</h2>
        <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
          Upload a NASA C-MAPSS turbofan dataset to initialize condition monitoring and predictive maintenance analytics.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('datasets')}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0A192F] rounded-md hover:bg-[#13294B]"
        >
          <Upload className="w-4 h-4" />
          Go to Datasets
        </button>
      </div>
    );
  }

  const activeDs = datasets.find((d) => d.id === selectedDatasetId);
  const hasOnlySample = datasets.length > 0 && datasets.every((d) => d.source_kind === 'sample');

  return (
    <div className="space-y-6">
      {/* Header Context */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {activeDs
              ? `${activeDs.source_kind === 'sample' ? 'Sample Benchmark Data' : 'Uploaded Production Data'} · ${activeDs.dataset_type} · ${activeDs.dataset_name}`
              : hasOnlySample
              ? 'Active Source: Sample Benchmark Data (NASA C-MAPSS FD001 Simulation)'
              : 'Fleet Scope: All Processed Datasets'}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-slate-900">
            Fleet Condition Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            Real-time aggregation of propulsion unit health states, multivariate Isolation Forest anomaly flags, and estimated Remaining Useful Life across operational cycles.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('datasets')}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            Upload Dataset
          </button>
          <button
            type="button"
            onClick={() => onNavigate('predictive')}
            className="px-4 py-2 text-xs font-medium text-white bg-[#0A192F] rounded-md hover:bg-[#13294B] whitespace-nowrap"
          >
            Inspect RUL Forecasts
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Engines Analyzed</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">{overview.totalEngines}</p>
          <p className="mt-1 text-xs text-slate-500">Active fleet units in scope</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Healthy Engines</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-emerald-700 tabular-nums">{overview.healthyEngines}</p>
          <p className="mt-1 text-xs text-slate-500">Operating within nominal envelope</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Requiring Attention</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-amber-700 tabular-nums">{overview.attentionEngines}</p>
          <p className="mt-1 text-xs text-slate-500">{overview.criticalEngines} critical · Advisory & shop watch</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Critical Anomalies</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-rose-700 tabular-nums">{overview.criticalAnomalies}</p>
          <p className="mt-1 text-xs text-slate-500">{overview.totalAnomalies} total multivariate events</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Average Predicted RUL</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-[#0A192F] tabular-nums">
            {overview.predictionsAvailable && overview.avgPredictedRul !== null
              ? `${overview.avgPredictedRul}`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {overview.predictionsAvailable ? 'Cycles remaining (model estimate)' : 'No RUL predictions computed yet'}
          </p>
        </div>
      </div>

      {/* Distribution + Activity Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Engine Health Distribution</h2>
              <p className="text-xs text-slate-500 mt-0.5">Fleet classification by RUL margin & anomaly severity</p>
            </div>
          </div>
          <div className="flex-1 min-h-[240px]">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={overview.healthDistribution} margin={{ top: 10, right: 16, left: -12, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: '#475569', fontSize: 12 }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#475569', fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: '#F8FAFC' }}
                  contentStyle={{ borderRadius: 6, borderColor: '#CBD5E1', fontSize: 12 }}
                />
                <Bar dataKey="count" name="Engines" radius={[4, 4, 0, 0]} barSize={48}>
                  {overview.healthDistribution.map((entry) => (
                    <Cell key={entry.name} fill={STATUS_BAR_COLORS[entry.name] || '#1D4ED8'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">Recent Analysis Activity</h2>
              <p className="text-xs text-slate-500 mt-0.5">Model evaluations and dataset ingestion pipeline executions</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('models')}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 whitespace-nowrap"
            >
              Model Metrics <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {overview.recentActivity.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No recent pipeline activity recorded.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {overview.recentActivity.map((item, idx) => (
                <div key={idx} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{item.summary}</p>
                    <p className="text-xs font-mono text-slate-500 mt-0.5">{item.detail}</p>
                  </div>
                  <span className="text-xs font-mono text-slate-400 shrink-0 tabular-nums">
                    {new Date(item.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Fleet Engine Directory */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Fleet Unit Status Register</h2>
            <p className="text-xs text-slate-500 mt-0.5">Select any engine unit to inspect gas-path sensor trajectories, anomalies, and RUL estimates</p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            Showing {overview.enginesSummary.length} engines
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Engine ID</th>
                <th className="py-3 px-4">Source · Subset</th>
                <th className="py-3 px-4">Condition</th>
                <th className="py-3 px-4 text-right">Observed Cycles</th>
                <th className="py-3 px-4 text-right">Est. RUL (Cycles)</th>
                <th className="py-3 px-4 text-right">Anomalies</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {overview.enginesSummary.map((eng) => (
                <tr key={eng.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{eng.engine_code}</td>
                  <td className="py-2.5 px-4 text-xs text-slate-600">
                    {eng.source_kind === 'sample' ? 'Sample Benchmark' : 'Uploaded'} · {eng.dataset_type}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusIndicator status={eng.current_status} />
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">{eng.max_cycle}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                    {eng.latest_predicted_rul !== null ? eng.latest_predicted_rul.toFixed(1) : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {eng.anomaly_count}
                    {eng.critical_anomaly_count > 0 ? ` (${eng.critical_anomaly_count} critical)` : ''}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectEngine(eng.id, 'monitoring')}
                      className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
                    >
                      Inspect Unit →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
