import React, { useCallback, useEffect, useState } from 'react';
import { api } from './services/api';
import { DatasetRecord, EngineRecord, OverviewResponse, PageKey } from './types';
import { Layout } from './components/Layout';
import { OverviewPage } from './pages/OverviewPage';
import { EngineMonitoringPage } from './pages/EngineMonitoringPage';
import { SensorAnalyticsPage } from './pages/SensorAnalyticsPage';
import { PredictiveMaintenancePage } from './pages/PredictiveMaintenancePage';
import { AnomalyDetectionPage } from './pages/AnomalyDetectionPage';
import { ModelPerformancePage } from './pages/ModelPerformancePage';
import { DatasetsPage } from './pages/DatasetsPage';
import { ReportsPage } from './pages/ReportsPage';

export default function App() {
  const [activePage, setActivePage] = useState<PageKey>('overview');
  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState<number | null>(null);
  const [engines, setEngines] = useState<EngineRecord[]>([]);
  const [selectedEngineId, setSelectedEngineId] = useState<number | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshWorkspace = useCallback(async (datasetFilterId: number | null) => {
    setLoading(true);
    setError(null);
    try {
      const [dsList, engList, ov] = await Promise.all([
        api.getDatasets(),
        api.getEngines(datasetFilterId),
        api.getOverview(datasetFilterId),
      ]);
      setDatasets(dsList);
      setEngines(engList);
      setOverview(ov);

      setSelectedEngineId((prev) => {
        if (prev && engList.some((e) => e.id === prev)) return prev;
        return engList[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to EngineGuard AI backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshWorkspace(selectedDatasetId);
  }, [selectedDatasetId, refreshWorkspace]);

  const handleSelectEngine = (engineId: number, navigateTo?: PageKey) => {
    setSelectedEngineId(engineId);
    if (navigateTo) setActivePage(navigateTo);
  };

  return (
    <Layout
      activePage={activePage}
      onNavigate={setActivePage}
      datasets={datasets}
      selectedDatasetId={selectedDatasetId}
      onSelectDataset={setSelectedDatasetId}
      engines={engines}
      selectedEngineId={selectedEngineId}
      onSelectEngine={(id) => setSelectedEngineId(id)}
    >
      {error && (
        <div className="mb-6 bg-rose-50 border border-rose-200 text-rose-800 rounded-md px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {activePage === 'overview' && (
        <OverviewPage
          overview={overview}
          datasets={datasets}
          selectedDatasetId={selectedDatasetId}
          loading={loading}
          onSelectEngine={handleSelectEngine}
          onNavigate={setActivePage}
        />
      )}

      {activePage === 'monitoring' && (
        <EngineMonitoringPage
          engines={engines}
          selectedEngineId={selectedEngineId}
          onSelectEngine={(id) => setSelectedEngineId(id)}
        />
      )}

      {activePage === 'sensors' && (
        <SensorAnalyticsPage
          datasets={datasets}
          selectedDatasetId={selectedDatasetId}
          engines={engines}
          selectedEngineId={selectedEngineId}
          onSelectEngine={(id) => setSelectedEngineId(id)}
        />
      )}

      {activePage === 'predictive' && (
        <PredictiveMaintenancePage
          engines={engines}
          selectedEngineId={selectedEngineId}
          onSelectEngine={(id) => setSelectedEngineId(id)}
          onRefreshAll={() => refreshWorkspace(selectedDatasetId)}
        />
      )}

      {activePage === 'anomalies' && (
        <AnomalyDetectionPage
          engines={engines}
          selectedEngineId={selectedEngineId}
          onSelectEngine={(id) => setSelectedEngineId(id)}
          onRefreshAll={() => refreshWorkspace(selectedDatasetId)}
        />
      )}

      {activePage === 'models' && (
        <ModelPerformancePage
          datasets={datasets}
          selectedDatasetId={selectedDatasetId}
          onRefreshAll={() => refreshWorkspace(selectedDatasetId)}
        />
      )}

      {activePage === 'datasets' && (
        <DatasetsPage
          datasets={datasets}
          selectedDatasetId={selectedDatasetId}
          onSelectDataset={(id) => setSelectedDatasetId(id)}
          onRefreshAll={() => refreshWorkspace(selectedDatasetId)}
        />
      )}

      {activePage === 'reports' && (
        <ReportsPage
          engines={engines}
          selectedEngineId={selectedEngineId}
          onSelectEngine={(id) => setSelectedEngineId(id)}
        />
      )}
    </Layout>
  );
}
