import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  HelpCircle,
  Info,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { PhishingAnalysisResponse, PhishingAssessment } from '../../types';
import { buildPhishingHighlightSegments } from '../../utils/phishingClient';

interface PhishingResultPanelProps {
  result: PhishingAnalysisResponse | null;
  error?: string | null;
  submittedText?: string;
  emptyPrompt?: string;
}

export const PhishingResultPanel: React.FC<PhishingResultPanelProps> = ({
  result,
  error,
  submittedText = '',
  emptyPrompt = 'Click "Analyze Text" to inspect English text for phishing indicators.',
}) => {
  if (!result && !error) {
    return <p className="text-xs text-slate-400">{emptyPrompt}</p>;
  }

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Phishing text analysis failed</p>
            <p className="text-xs text-red-200/90 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {result?.status === 'not_configured' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
        >
          <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Not configured</p>
            <p className="text-xs text-amber-200/90 mt-0.5">{result.message}</p>
          </div>
        </div>
      )}

      {result?.status === 'unsupported_language' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">{result.message}</p>
            <p className="text-xs text-amber-200/85 mt-0.5">
              Phishing text analysis is limited to predominantly English text.
            </p>
          </div>
        </div>
      )}

      {result?.status === 'completed' &&
        result.assessment &&
        (() => {
          const assessmentMap: Record<
            PhishingAssessment,
            {
              container: string;
              badge: string;
              icon: React.ReactNode;
              label: string;
            }
          > = {
            indicators_detected: {
              container: 'border-amber-500/45 bg-amber-950/20',
              badge: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
              icon: <ShieldAlert className="w-4 h-4 text-amber-300" aria-hidden="true" />,
              label: 'Indicators Detected',
            },
            no_indicators_detected: {
              container: 'border-emerald-500/40 bg-emerald-950/20',
              badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
              icon: <ShieldCheck className="w-4 h-4 text-emerald-300" aria-hidden="true" />,
              label: 'No Indicators Detected',
            },
            uncertain: {
              container: 'border-sky-500/40 bg-slate-900/80',
              badge: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
              icon: <HelpCircle className="w-4 h-4 text-sky-300" aria-hidden="true" />,
              label: 'Uncertain',
            },
          };

          const style = assessmentMap[result.assessment];
          const segments = submittedText
            ? buildPhishingHighlightSegments(submittedText, result.findings)
            : [];

          return (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border p-5 space-y-5 ${style.container}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
                <div className="space-y-1">
                  <span className="text-[11px] uppercase tracking-wide text-slate-400 block">
                    Model Assessment (Text Indicators Only)
                  </span>
                  <div
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-bold ${style.badge}`}
                  >
                    {style.icon}
                    <span>{style.label}</span>
                  </div>
                </div>
              </div>

              {result.explanation && (
                <div className="space-y-1">
                  <h3 className="text-xs font-semibold text-slate-300">Summary Explanation</h3>
                  <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">
                    {result.explanation}
                  </p>
                </div>
              )}

              {result.findings.length > 0 ? (
                <div className="space-y-4">
                  {segments.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold text-slate-300">
                        Submitted Text with Highlighted Supporting Quotes
                      </h3>
                      <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-sm text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                        {segments.map((seg, idx) =>
                          seg.highlighted ? (
                            <mark
                              key={idx}
                              className="bg-amber-500/25 text-amber-100 ring-1 ring-amber-400/50 rounded-sm px-0.5"
                            >
                              {seg.text}
                            </mark>
                          ) : (
                            <span key={idx}>{seg.text}</span>
                          )
                        )}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-slate-300">
                      Phishing Indicator Findings ({result.findings.length})
                    </h3>
                    <div className="space-y-3">
                      {result.findings.map((finding, idx) => (
                        <div
                          key={`${finding.category}-${idx}`}
                          className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-500/15 text-amber-200 border border-amber-500/30">
                              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{finding.category}</span>
                            </span>
                          </div>
                          <blockquote className="rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs font-mono text-slate-100 whitespace-pre-wrap break-words">
                            {finding.quote}
                          </blockquote>
                          <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">
                            {finding.explanation}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-300">
                  No suspicious indicator quotes were flagged in the submitted text.
                </div>
              )}

              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-800/80">
                <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                  <dt className="text-slate-400">Provider</dt>
                  <dd className="font-mono text-slate-100 mt-0.5">{result.provider}</dd>
                </div>
                <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                  <dt className="text-slate-400">Model</dt>
                  <dd className="font-mono text-teal-300 mt-0.5 break-all">{result.model}</dd>
                </div>
                <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                  <dt className="text-slate-400">Analyzed At</dt>
                  <dd className="font-mono tabular-nums text-slate-200 mt-0.5">
                    {new Date(result.timestamp).toLocaleString()}
                  </dd>
                </div>
              </dl>

              <p className="text-xs text-slate-300 pt-1">
                {result.disclaimer ||
                  'Automated phishing assessment is an indicator review, not a definitive authenticity verdict or accuracy guarantee. Verify requests independently through official channels.'}
              </p>
            </div>
          );
        })()}
    </div>
  );
};
