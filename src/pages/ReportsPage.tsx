import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Download, FileText } from 'lucide-react';
import { api } from '../services/api';
import { AnomalyEventRecord, EngineRecord, PredictionRecord } from '../types';
import { StatusIndicator } from '../components/StatusIndicator';

interface ReportsPageProps {
  engines: EngineRecord[];
  selectedEngineId: number | null;
  onSelectEngine: (id: number) => void;
}

interface EngineReportPayload {
  generatedAt: string;
  engine: EngineRecord;
  predictions: PredictionRecord[];
  anomalies: AnomalyEventRecord[];
  maintenance: Array<{
    id: number;
    maintenance_recommendation: string;
    detected_issue: string;
    priority: string;
    record_timestamp: string;
  }>;
  modelEvaluations: Array<{
    model_name: string;
    model_version: string;
    dataset_version: string;
    rmse: number;
    mae: number;
    r2_score: number;
    evaluation_timestamp: string;
  }>;
  readingsCount: number;
}

export const ReportsPage: React.FC<ReportsPageProps> = ({
  engines,
  selectedEngineId,
  onSelectEngine,
}) => {
  const [report, setReport] = useState<EngineReportPayload | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!selectedEngineId) return;
    let cancelled = false;
    setLoading(true);
    api
      .getReport(selectedEngineId)
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedEngineId]);

  const handleDownloadPdf = () => {
    if (!report) return;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    let y = 48;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(10, 25, 47);
    doc.text('EngineGuard AI — Propulsion Condition Engineering Report', 40, y);
    y += 20;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Generated: ${new Date(report.generatedAt).toLocaleString()}  |  Source: ${
        report.engine.source_kind === 'sample' ? 'Sample Benchmark' : 'Uploaded Dataset'
      } (${report.engine.dataset_name})`,
      40,
      y
    );
    y += 24;

    doc.setDrawColor(203, 213, 225);
    doc.line(40, y, 555, y);
    y += 20;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(`1. Engine Identification: ${report.engine.engine_code}`, 40, y);
    y += 18;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Current Health Status: ${report.engine.current_status}`, 40, y);
    y += 15;
    doc.text(`Operating Regime: ${report.engine.operating_condition}`, 40, y);
    y += 15;
    doc.text(`Observed Operational Cycles: ${report.engine.max_cycle} (${report.readingsCount} sensor snapshots)`, 40, y);
    y += 24;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('2. Remaining Useful Life (RUL) Estimation', 40, y);
    y += 18;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    if (report.predictions.length > 0) {
      const p = report.predictions[0];
      doc.text(
        `Latest Estimate: ${p.predicted_rul.toFixed(1)} cycles remaining  (${p.model_name} ${p.model_version})`,
        40,
        y
      );
      y += 15;
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Note: RUL predictions are statistical estimates from sensor degradation patterns, not confirmed failure events.', 40, y);
      doc.setTextColor(15, 23, 42);
      y += 20;
    } else {
      doc.text('Unavailable — No RUL predictions computed for this engine yet.', 40, y);
      y += 20;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('3. Maintenance Recommendations', 40, y);
    y += 18;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    if (report.maintenance.length > 0) {
      const m = report.maintenance[0];
      doc.text(`Priority: ${m.priority}`, 40, y);
      y += 15;
      const issueLines = doc.splitTextToSize(`Finding: ${m.detected_issue}`, 510);
      doc.text(issueLines, 40, y);
      y += issueLines.length * 13 + 4;
      const recLines = doc.splitTextToSize(`Action: ${m.maintenance_recommendation}`, 510);
      doc.text(recLines, 40, y);
      y += recLines.length * 13 + 14;
    } else {
      doc.text('Unavailable — No maintenance records stored.', 40, y);
      y += 20;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(`4. Multivariate Anomaly Summary (${report.anomalies.length} events)`, 40, y);
    y += 18;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    if (report.anomalies.length > 0) {
      for (const a of report.anomalies.slice(0, 8)) {
        doc.text(
          `Cycle ${a.operational_cycle}  |  ${a.sensor_identifier} = ${a.observed_value.toFixed(2)}  |  Score ${a.anomaly_score.toFixed(4)} (${a.severity})`,
          40,
          y
        );
        y += 14;
      }
      y += 10;
    } else {
      doc.text('No abnormal sensor patterns flagged above threshold.', 40, y);
      y += 20;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('5. Model Evaluation Benchmarks', 40, y);
    y += 18;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    if (report.modelEvaluations.length > 0) {
      for (const ev of report.modelEvaluations) {
        doc.text(
          `${ev.model_name} (${ev.model_version}) — RMSE: ${ev.rmse.toFixed(3)} · MAE: ${ev.mae.toFixed(3)} · R2: ${ev.r2_score.toFixed(4)}`,
          40,
          y
        );
        y += 14;
      }
    } else {
      doc.text('Unavailable — Model evaluation metrics not yet recorded.', 40, y);
    }

    doc.save(`${report.engine.engine_code}_EngineGuard_Report.pdf`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">Engineering Dossier & Telemetry Export</p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">Engine Health & Maintenance Reports</h1>
          <p className="mt-1 text-sm text-slate-600">
            Generate structured engineering PDF dossiers and raw CSV sensor telemetry exports for any engine unit.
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
                {eng.engine_code}
              </option>
            ))}
          </select>

          {selectedEngineId && (
            <a
              href={`/api/reports/${selectedEngineId}?format=csv`}
              className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download CSV
            </a>
          )}

          <button
            type="button"
            disabled={!report}
            onClick={handleDownloadPdf}
            className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-medium text-white bg-[#0A192F] rounded-md hover:bg-[#13294B] disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            Download PDF Report
          </button>
        </div>
      </div>

      {loading && <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">Compiling engine report...</div>}

      {report && !loading && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Unit Dossier: {report.engine.engine_code}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {report.engine.source_kind === 'sample' ? 'Sample Benchmark Data' : 'Uploaded Dataset'} · {report.engine.dataset_name} · {report.readingsCount} cycles
              </p>
            </div>
            <StatusIndicator status={report.engine.current_status} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">RUL Prediction Summary</h3>
              {report.predictions.length > 0 ? (
                <div className="text-sm space-y-1">
                  <p className="font-mono font-semibold text-slate-900">
                    Latest Predicted RUL: {report.predictions[0].predicted_rul.toFixed(1)} cycles
                  </p>
                  <p className="text-xs text-slate-600">
                    Model: {report.predictions[0].model_name} ({report.predictions[0].model_version})
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Unavailable — No RUL predictions generated yet.</p>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Maintenance Advisory</h3>
              {report.maintenance.length > 0 ? (
                <div className="text-sm space-y-1">
                  <StatusIndicator status={report.maintenance[0].priority as 'Routine' | 'Scheduled' | 'Urgent' | 'Immediate'} />
                  <p className="text-xs text-slate-700 mt-1">{report.maintenance[0].detected_issue}</p>
                  <p className="text-xs text-slate-600">{report.maintenance[0].maintenance_recommendation}</p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Unavailable — No maintenance recommendation recorded.</p>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Model Benchmark Metrics
            </h3>
            {report.modelEvaluations.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {report.modelEvaluations.map((ev, i) => (
                  <div key={i} className="border border-slate-200 rounded-md p-3 text-xs">
                    <p className="font-semibold text-slate-900">{ev.model_name} ({ev.model_version})</p>
                    <p className="font-mono text-slate-600 mt-1">
                      RMSE: {ev.rmse.toFixed(3)} · MAE: {ev.mae.toFixed(3)} · R²: {ev.r2_score.toFixed(4)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">Unavailable — Models have not been benchmarked on this dataset.</p>
            )}
          </div>

          <div className="border-t border-slate-200 pt-5 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Detected Anomaly Events ({report.anomalies.length})
            </h3>
            {report.anomalies.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Cycle</th>
                      <th className="py-2 pr-4">Sensor</th>
                      <th className="py-2 pr-4 text-right">Observed</th>
                      <th className="py-2 pr-4 text-right">Score</th>
                      <th className="py-2">Severity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.anomalies.slice(0, 10).map((a) => (
                      <tr key={a.id}>
                        <td className="py-2 pr-4 font-mono tabular-nums">{a.operational_cycle}</td>
                        <td className="py-2 pr-4 font-mono">{a.sensor_identifier}</td>
                        <td className="py-2 pr-4 text-right font-mono tabular-nums">{a.observed_value.toFixed(3)}</td>
                        <td className="py-2 pr-4 text-right font-mono tabular-nums">{a.anomaly_score.toFixed(4)}</td>
                        <td className="py-2">
                          <StatusIndicator status={a.severity} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No anomaly events recorded for this engine unit.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
