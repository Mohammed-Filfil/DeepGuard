import React from 'react';
import { Info } from 'lucide-react';

interface UnconfiguredNoticeProps {
  visible: boolean;
  featureName: string;
  detailNote?: string;
  timestamp?: string;
}

export const UnconfiguredNotice: React.FC<UnconfiguredNoticeProps> = ({
  visible,
  featureName,
  detailNote,
  timestamp,
}) => {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-amber-100"
    >
      <div className="flex items-start gap-3">
        <Info className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-amber-100">{featureName}</h4>
            {timestamp && (
              <span className="text-xs font-mono tabular-nums text-amber-300/80">
                {new Date(timestamp).toLocaleTimeString()}
              </span>
            )}
          </div>
          <p className="text-sm font-medium text-amber-200">
            Not configured yet.
          </p>
          {detailNote && (
            <p className="text-xs text-slate-300 leading-relaxed">{detailNote}</p>
          )}
        </div>
      </div>
    </div>
  );
};
