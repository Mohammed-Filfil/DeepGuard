import React from 'react';
import { AnalysisResponse } from '../types';
import { AlertCircle, Cpu, Clock, HardDrive, FileText, Info } from 'lucide-react';
import { StatusBadge } from './shared/StatusBadge';

interface ResultCardProps {
  result: AnalysisResponse | null;
  error?: string | null;
  title?: string;
}

export const ResultCard: React.FC<ResultCardProps> = ({ result, error, title = 'Analysis Result' }) => {
  if (!result && !error) return null;

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-red-500/30 bg-red-950/20 p-5"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1">
            <h4 className="text-sm font-semibold text-red-200">Request Error</h4>
            <p className="mt-1 text-sm text-red-200/90">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!result) return null;

  const isNotConfigured = result.status === 'not_configured';

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <Cpu className="w-5 h-5 text-teal-400 shrink-0" aria-hidden="true" />
          <div>
            <h4 className="text-sm font-semibold text-slate-100">{title}</h4>
            <span className="text-xs text-slate-400 font-mono">
              Route response: {result.analysisType}
            </span>
          </div>
        </div>

        <StatusBadge status={isNotConfigured ? 'not_configured' : 'connected'} />
      </div>

      <div className="p-4 rounded-lg bg-amber-950/20 border border-amber-500/30 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <div className="text-sm font-semibold text-amber-100">
            {isNotConfigured ? 'Not configured yet.' : result.message}
          </div>
          {isNotConfigured && (
            <p className="text-xs text-amber-200/80">
              Backend status: <span className="font-mono">{result.message}</span>
            </p>
          )}
        </div>
      </div>

      {result.details && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {result.details.filename && (
            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800/80 flex items-start gap-2">
              <HardDrive className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <span className="text-slate-400 block">Verified File</span>
                <span className="font-mono text-slate-200 truncate block">{result.details.filename}</span>
              </div>
            </div>
          )}

          {result.details.fileSizeBytes !== undefined && (
            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800/80 flex items-start gap-2">
              <HardDrive className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="text-slate-400 block">Payload Size</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {(result.details.fileSizeBytes / 1024).toFixed(1)} KB ({(result.details.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB)
                </span>
              </div>
            </div>
          )}

          {result.details.charCount !== undefined && (
            <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800/80 flex items-start gap-2">
              <FileText className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <span className="text-slate-400 block">Character Count</span>
                <span className="font-mono tabular-nums text-slate-200">{result.details.charCount.toLocaleString()} chars</span>
              </div>
            </div>
          )}

          <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800/80 flex items-start gap-2">
            <Clock className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <span className="text-slate-400 block">Server Timestamp</span>
              <span className="font-mono tabular-nums text-slate-300">{new Date(result.timestamp).toLocaleTimeString()}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
