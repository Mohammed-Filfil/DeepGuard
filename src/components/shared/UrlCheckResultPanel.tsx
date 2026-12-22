import React from 'react';
import {
  ShieldAlert,
  Info,
  AlertCircle,
  Clock,
  ExternalLink,
} from 'lucide-react';
import { UrlCheckApiResponse } from '../../utils/urlCheckClient';

interface UrlCheckResultPanelProps {
  result: UrlCheckApiResponse | null;
  networkError?: string | null;
}

function formatThreatTypeLabel(threatType: string): string {
  switch (threatType) {
    case 'MALWARE':
      return 'Malware';
    case 'SOCIAL_ENGINEERING':
      return 'Social Engineering (Phishing / Deceptive Site)';
    case 'UNWANTED_SOFTWARE':
      return 'Unwanted Software';
    case 'POTENTIALLY_HARMFUL_APPLICATION':
      return 'Potentially Harmful Application';
    default:
      return threatType;
  }
}

export const UrlCheckResultPanel: React.FC<UrlCheckResultPanelProps> = ({
  result,
  networkError,
}) => {
  if (networkError) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
      >
        <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">URL safety check failed</p>
          <p className="text-xs text-red-200/90">{networkError}</p>
        </div>
      </div>
    );
  }

  if (!result) return null;

  if (result.status === 'threat_detected') {
    const advisoryUrl =
      result.advisoryAttribution?.url ||
      'https://developers.google.com/safe-browsing/v4/advisory';
    const advisoryText =
      result.advisoryAttribution?.text || 'Advisory provided by Google';

    return (
      <div
        role="alert"
        className="rounded-xl border border-red-500/40 bg-red-950/25 p-4 sm:p-5 space-y-3 text-xs sm:text-sm"
      >
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="font-semibold text-red-100 text-sm sm:text-base">
              Potential threat detected
            </h3>
            <p className="text-xs text-red-200/90 leading-relaxed">
              Google Safe Browsing reported one or more threat-list matches for this URL. Treat this link with caution, avoid opening it, and do not enter credentials or download files.
            </p>
          </div>
        </div>

        {result.threatTypes.length > 0 && (
          <div className="space-y-1.5 pl-7">
            <div className="text-xs font-semibold text-red-200">
              Returned Threat Categories
            </div>
            <ul className="space-y-1">
              {result.threatTypes.map((type) => {
                const matchDetail = result.matches.find((m) => m.threatType === type);
                return (
                  <li
                    key={type}
                    className="rounded-lg border border-red-500/30 bg-slate-950/60 px-3 py-2 text-xs text-red-100 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="font-medium">{formatThreatTypeLabel(type)}</span>
                    <span className="font-mono text-[11px] text-red-300/90">
                      {type}
                      {matchDetail?.platformType ? ` · ${matchDetail.platformType}` : ''}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="pl-7 pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-red-500/20 text-xs">
          <a
            href={advisoryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-teal-300 hover:text-teal-200 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded"
          >
            <span>{advisoryText}</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            Checked {new Date(result.checkedAt).toLocaleTimeString()}
          </span>
        </div>
      </div>
    );
  }

  if (result.status === 'no_match') {
    return (
      <div
        role="status"
        className="rounded-xl border border-slate-700 bg-slate-900/80 p-4 sm:p-5 space-y-2 text-xs sm:text-sm"
      >
        <div className="flex items-start gap-2.5">
          <Info className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="font-semibold text-white text-sm sm:text-base">
              No known threat found. {result.disclaimer || 'This does not guarantee that the URL is safe.'}
            </h3>
            <p className="text-xs text-slate-400">
              No matches were returned by {result.provider || 'Google Safe Browsing v4'} at check time. Newly created or unlisted phishing links may not appear in threat lists.
            </p>
          </div>
        </div>
        <div className="pl-7 text-[11px] font-mono tabular-nums text-slate-400">
          Checked {new Date(result.checkedAt).toLocaleTimeString()}
        </div>
      </div>
    );
  }

  if (result.status === 'not_configured') {
    return (
      <div
        role="status"
        className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
      >
        <Clock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">Safe Browsing service not configured</p>
          <p className="text-xs text-amber-200/90">{result.message}</p>
        </div>
      </div>
    );
  }

  const errorHeading =
    result.errorCode === 'QUOTA_EXCEEDED' || result.errorCode === 'RATE_LIMITED'
      ? 'Safe Browsing quota or rate limit reached'
      : result.errorCode === 'INVALID_CREDENTIALS' || result.errorCode === 'API_DISABLED'
      ? 'Safe Browsing configuration error'
      : 'URL safety check request failed';

  return (
    <div
      role="alert"
      className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
    >
      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-semibold">{errorHeading}</p>
        <p className="text-xs text-red-200/90">{result.message}</p>
      </div>
    </div>
  );
};
