import React from 'react';
import { CheckCircle2, Clock, PauseCircle } from 'lucide-react';
import { FeatureStatus } from '../../types';

interface StatusBadgeProps {
  status: FeatureStatus;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className = '' }) => {
  if (status === 'connected') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 whitespace-nowrap shrink-0 ${className}`}
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Connected</span>
      </span>
    );
  }

  if (status === 'deferred') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-800/90 text-slate-300 border border-slate-700 whitespace-nowrap shrink-0 ${className}`}
      >
        <PauseCircle className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <span>Deferred</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-amber-500/10 text-amber-300 border border-amber-500/30 whitespace-nowrap shrink-0 ${className}`}
    >
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Not configured yet.</span>
    </span>
  );
};
