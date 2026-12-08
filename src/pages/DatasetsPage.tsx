import React, { useRef, useState } from 'react';
import { Download, Play, Upload } from 'lucide-react';
import { api } from '../services/api';
import { DatasetRecord } from '../types';
import { StatusIndicator } from '../components/StatusIndicator';

interface DatasetsPageProps {
  datasets: DatasetRecord[];
  selectedDatasetId: number | null;
  onSelectDataset: (id: number) => void;
  onRefreshAll: () => void;
}

export const DatasetsPage: React.FC<DatasetsPageProps> = ({
  datasets,
  selectedDatasetId,
  onSelectDataset,
  onRefreshAll,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [subsetOverride, setSubsetOverride] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [processingId, setProcessingId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setFeedback(null);
    try {
      const res = await api.uploadDataset(file, subsetOverride || undefined);
      setFeedback({
        kind: 'success',
        text: res.alreadyExisted
          ? `Dataset "${res.datasetName}" was already ingested (SHA-256 deduplication prevented duplicate records).`
          : `Ingested "${res.datasetName}" (${res.numEngines} engines, ${res.numRecords.toLocaleString()} cycles) and executed full ML training & anomaly pipeline.`,
      });
      onSelectDataset(res.datasetId);
      onRefreshAll();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to parse or ingest dataset.',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleReprocess = async (datasetId: number) => {
    setProcessingId(datasetId);
    setFeedback(null);
    try {
      const res = await api.processDataset(datasetId);
      setFeedback({
        kind: 'success',
        text: `Reprocessed dataset #${datasetId}: ${res.modelsTrained} models evaluated, ${res.predictionsGenerated} RUL checkpoints, ${res.anomaliesDetected} anomalies stored.`,
      });
      onRefreshAll();
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Processing failed.',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const activeDs = datasets.find((d) => d.id === selectedDatasetId) || datasets[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-slate-500">NASA C-MAPSS Benchmark Ingestion · FD001 / FD002 / FD003 / FD004</p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">Dataset Ingestion & Validation</h1>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            Upload NASA C-MAPSS turbofan simulation text or CSV files (26 columns: unit, cycle, 3 operating settings, 21 sensors). Deduplication, missing-value detection, and ML pipeline execution run automatically.
          </p>
        </div>

        <a
          href="/api/datasets/sample-download"
          className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Download Sample FD001.txt
        </a>
      </div>

      {/* Upload Box */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <h2 className="font-display text-base font-semibold text-slate-900">Upload C-MAPSS or Custom Engine Telemetry</h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              Supports standard space-delimited <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">train_FD001.txt</code>–<code className="font-mono bg-slate-100 px-1 py-0.5 rounded">FD004.txt</code> or CSV files with matching 26-column layout.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={subsetOverride}
              onChange={(e) => setSubsetOverride(e.target.value)}
              className="h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="">Auto-detect Subset (Filename)</option>
              <option value="FD001">FD001 (1 Op Cond, HPC Fault)</option>
              <option value="FD002">FD002 (6 Op Cond, HPC Fault)</option>
              <option value="FD003">FD003 (1 Op Cond, HPC+Fan)</option>
              <option value="FD004">FD004 (6 Op Cond, HPC+Fan)</option>
              <option value="CUSTOM">Custom Telemetry</option>
            </select>

            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.csv,.dat,.tsv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileUpload(file);
              }}
            />

            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="h-9 inline-flex items-center gap-2 px-4 text-xs font-medium text-white bg-[#0A192F] rounded-md hover:bg-[#13294B] disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Validating & Training...' : 'Select File to Upload'}
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-md px-4 py-3 text-xs font-medium border ${
              feedback.kind === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {/* Dataset Catalog Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">Ingested Datasets</h2>
          <p className="text-xs text-slate-500 mt-0.5">Click a dataset row to filter the entire dashboard to that dataset</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Dataset Name</th>
                <th className="py-2.5 px-4">Origin</th>
                <th className="py-2.5 px-4">Subset</th>
                <th className="py-2.5 px-4 text-right">Engines</th>
                <th className="py-2.5 px-4 text-right">Records</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {datasets.map((ds) => {
                const isSelected = activeDs?.id === ds.id;
                return (
                  <tr
                    key={ds.id}
                    onClick={() => onSelectDataset(ds.id)}
                    className={`cursor-pointer transition-colors ${isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'}`}
                  >
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {ds.dataset_name}
                      {ds.error_message && <p className="text-rose-600 mt-0.5">{ds.error_message}</p>}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {ds.source_kind === 'sample' ? 'Sample Benchmark' : 'User Uploaded'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">{ds.dataset_type}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{ds.num_engines}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{ds.num_records.toLocaleString()}</td>
                    <td className="py-3 px-4">
                      <StatusIndicator status={ds.processing_status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={processingId === ds.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleReprocess(ds.id);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 hover:text-blue-900 border border-blue-200 rounded bg-white"
                      >
                        <Play className="w-3 h-3" />
                        {processingId === ds.id ? 'Processing...' : 'Reprocess'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Dataset Validation Summary */}
      {activeDs?.validation_summary && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Validation Metadata — {activeDs.dataset_name}
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-slate-500">Observed Cycle Span</span>
              <p className="font-mono font-semibold text-slate-900 mt-0.5">
                {activeDs.validation_summary.minCycleObserved} – {activeDs.validation_summary.maxCycleObserved} cycles
              </p>
            </div>
            <div>
              <span className="text-slate-500">Malformed / Missing Rows</span>
              <p className="font-mono font-semibold text-slate-900 mt-0.5">
                {activeDs.validation_summary.malformedRows} malformed · {activeDs.validation_summary.missingValueRows} missing
              </p>
            </div>
            <div>
              <span className="text-slate-500">Duplicate Cycle Rows Dropped</span>
              <p className="font-mono font-semibold text-slate-900 mt-0.5">
                {activeDs.validation_summary.duplicateRowsRemoved}
              </p>
            </div>
            <div>
              <span className="text-slate-500">Constant Channels Excluded</span>
              <p className="font-mono font-semibold text-slate-900 mt-0.5">
                {activeDs.validation_summary.constantSensors.join(', ') || 'None'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
