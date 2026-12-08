import React from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Cpu,
  Database,
  FileText,
  Gauge,
  LayoutDashboard,
  Menu,
  X,
} from 'lucide-react';
import { DatasetRecord, EngineRecord, PageKey } from '../types';

interface LayoutProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  datasets: DatasetRecord[];
  selectedDatasetId: number | null;
  onSelectDataset: (id: number | null) => void;
  engines: EngineRecord[];
  selectedEngineId: number | null;
  onSelectEngine: (id: number) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'monitoring', label: 'Engine Monitoring', icon: Activity },
  { key: 'sensors', label: 'Sensor Analytics', icon: BarChart3 },
  { key: 'predictive', label: 'Predictive Maintenance', icon: Gauge },
  { key: 'anomalies', label: 'Anomaly Detection', icon: AlertTriangle },
  { key: 'models', label: 'Model Performance', icon: Cpu },
  { key: 'datasets', label: 'Datasets', icon: Database },
  { key: 'reports', label: 'Reports', icon: FileText },
];

export const Layout: React.FC<LayoutProps> = ({
  activePage,
  onNavigate,
  datasets,
  selectedDatasetId,
  onSelectDataset,
  engines,
  selectedEngineId,
  onSelectEngine,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const activeDataset = datasets.find((d) => d.id === selectedDatasetId) || datasets[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0A192F] text-slate-200 border-r border-slate-800">
        <div className="h-16 px-5 flex items-center border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="text-blue-400 shrink-0">
              <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.75" />
              <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.75" />
              <path d="M12 2.5V9M12 15V21.5M2.5 12H9M15 12H21.5" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span className="font-display text-base font-semibold tracking-tight text-white whitespace-nowrap">
              EngineGuard AI
            </span>
          </div>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap text-left ${
                  active
                    ? 'bg-blue-600/20 text-white border border-blue-500/40'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 text-xs text-slate-400 space-y-1">
          <p className="font-medium text-slate-300">Propulsion Diagnostics</p>
          <p className="leading-relaxed">
            Turbofan C-MAPSS condition monitoring, Isolation Forest scoring, and RUL estimation.
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-full bg-[#0A192F] text-slate-200 flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-base font-semibold text-white">EngineGuard AI</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 text-slate-300 hover:text-white"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      onNavigate(item.key);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md text-left ${
                      active ? 'bg-blue-600/20 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Clean Contextual Top Toolbar */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 min-w-0">
              <span className="font-medium text-slate-900 whitespace-nowrap">
                {NAV_ITEMS.find((n) => n.key === activePage)?.label}
              </span>
              {activeDataset && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">/</span>
                  <span className="hidden sm:inline truncate text-xs text-slate-500">
                    {activeDataset.source_kind === 'sample' ? 'Sample Benchmark' : 'Uploaded Dataset'} · {activeDataset.dataset_type}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label className="hidden md:flex items-center gap-2 text-xs text-slate-600">
              <span className="whitespace-nowrap">Dataset</span>
              <select
                value={selectedDatasetId ?? ''}
                onChange={(e) => onSelectDataset(e.target.value ? Number(e.target.value) : null)}
                className="h-9 px-2.5 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 max-w-[210px]"
              >
                <option value="">All Datasets</option>
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.source_kind === 'sample' ? '[Sample] ' : '[Uploaded] '}
                    {d.dataset_name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-600">
              <span className="hidden sm:inline whitespace-nowrap">Engine</span>
              <select
                value={selectedEngineId ?? ''}
                onChange={(e) => {
                  if (e.target.value) onSelectEngine(Number(e.target.value));
                }}
                className="h-9 px-2.5 font-mono text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {engines.length === 0 && <option value="">No engines</option>}
                {engines.map((eng) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.engine_code} ({eng.current_status})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
