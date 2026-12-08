import React from 'react';

interface StatusIndicatorProps {
  status: 'Nominal' | 'Advisory' | 'Critical' | 'Low' | 'Medium' | 'High' | 'Routine' | 'Scheduled' | 'Urgent' | 'Immediate' | 'processed' | 'pending' | 'processing' | 'failed';
}

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({ status }) => {
  switch (status) {
    case 'Nominal':
    case 'Routine':
    case 'processed':
      return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700"><span aria-hidden="true">●</span> {status === 'processed' ? 'Processed' : status}</span>;
    case 'Advisory':
    case 'Medium':
    case 'Scheduled':
    case 'pending':
    case 'processing':
      return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700"><span aria-hidden="true">▲</span> {status === 'pending' ? 'Pending' : status === 'processing' ? 'Processing' : status}</span>;
    case 'High':
    case 'Urgent':
      return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-700"><span aria-hidden="true">▲</span> {status}</span>;
    case 'Critical':
    case 'Immediate':
    case 'failed':
      return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700"><span aria-hidden="true">■</span> {status === 'failed' ? 'Failed' : status}</span>;
    default:
      return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">{status}</span>;
  }
};
