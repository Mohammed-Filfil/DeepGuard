import React, { useState } from 'react';
import {
  FileDown,
  FileText,
  Trash2,
  Info,
  Clock,
  CheckCircle2,
  AlertCircle,
  SkipForward,
  Loader2,
} from 'lucide-react';
import { SessionCheckEntry } from '../types';
import { StatusBadge } from './shared/StatusBadge';
import { WorkspaceHeader } from './shared/WorkspaceHeader';
import { formatFileSize } from '../utils/fileUtils';
import {
  ALL_DEEPGUARD_CAPABILITY_NAMES,
  buildDeepGuardReportDocument,
  collectRecordedCapabilityNames,
  formatUtcTimestamp,
  getSemanticCategoryLabel,
  REPORT_GLOBAL_NOTICES,
  ReportEntryRecord,
  ReportEntryStatus,
} from '../utils/reportSchema';
import {
  buildSafeReportFilename,
  generateDeepGuardReportPdf,
  triggerPdfDownload,
} from '../utils/reportPdfGenerator';

interface ReportsProps {
  entries: SessionCheckEntry[];
  onClearEntries: () => void;
  onBackHome: () => void;
}

function mapOutcomeToReportStatus(outcome: SessionCheckEntry['outcome']): ReportEntryStatus {
  if (outcome === 'completed') return 'completed';
  if (outcome === 'failed') return 'failed';
  if (outcome === 'skipped') return 'skipped';
  return 'unconfigured';
}

function mapSectionToWorkspace(section: SessionCheckEntry['section']): ReportEntryRecord['workspace'] {
  if (section === 'image' || section === 'video' || section === 'text' || section === 'url' || section === 'documents') {
    return section;
  }
  return 'image';
}

function fallbackRecordFromSessionEntry(entry: SessionCheckEntry): ReportEntryRecord {
  if (entry.reportRecord) {
    return entry.reportRecord;
  }
  const status = mapOutcomeToReportStatus(entry.outcome);
  const semanticCategory = status === 'failed' || status === 'unconfigured' || status === 'skipped'
    ? 'unavailable_or_error'
    : 'extraction_result';

  return {
    id: entry.id,
    featureName: entry.featureName,
    workspace: mapSectionToWorkspace(entry.section),
    status,
    semanticCategory,
    semanticLabel: getSemanticCategoryLabel(semanticCategory),
    analysisTimestampUtc: entry.timestamp,
    provider: entry.detectorOrProvider,
    input: entry.fileInfo
      ? {
          kind: 'file',
          filename: entry.fileInfo.name,
          sizeBytes: entry.fileInfo.sizeBytes,
          mimeType: entry.fileInfo.mimeType,
          originalSha256: entry.fileInfo.sha256,
          dimensions: entry.fileInfo.dimensions,
        }
      : {
          kind: entry.section === 'url' ? 'url' : 'text',
          summaryLabel: entry.inputSummary || 'Session input summary',
        },
    summary: entry.message,
    findings: [entry.message],
    evidence: [],
    limitations: [
      'Informational session summary recorded during DeepGuard analysis.',
    ],
    nonRunReasons:
      status === 'failed' || status === 'unconfigured' || status === 'skipped'
        ? [entry.message]
        : undefined,
  };
}

export const Reports: React.FC<ReportsProps> = ({ entries, onClearEntries, onBackHome }) => {
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const completedEntries = entries.filter((e) => e.outcome === 'completed');
  const unconfiguredEntries = entries.filter((e) => e.outcome === 'unconfigured');
  const failedEntries = entries.filter((e) => e.outcome === 'failed');
  const skippedEntries = entries.filter((e) => e.outcome === 'skipped');

  const latestFileEntry = entries.find((e) => e.fileInfo);
  const latestTimestamp = entries[0]?.timestamp;

  const recordedFeatureNames = collectRecordedCapabilityNames(
    entries.flatMap((e) => [e.featureName, e.reportRecord?.featureName])
  );
  const unrunCapabilities = ALL_DEEPGUARD_CAPABILITY_NAMES.filter(
    (name) => !recordedFeatureNames.has(name)
  );

  const handleDownloadSessionPdf = async () => {
    if (entries.length === 0 || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    setPdfError(null);
    try {
      const records = entries.map((entry) => fallbackRecordFromSessionEntry(entry));
      const reportDoc = buildDeepGuardReportDocument({
        scope: 'session_summary',
        entries: records,
      });
      const pdfBytes = await generateDeepGuardReportPdf(reportDoc);
      triggerPdfDownload(
        pdfBytes,
        buildSafeReportFilename('deepguard-session-report', reportDoc.reportGeneratedAtUtc)
      );
    } catch (err: unknown) {
      setPdfError(
        err instanceof Error ? err.message : 'Unable to generate PDF report in the browser.'
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const outcomeBadge = (entry: SessionCheckEntry) => {
    const isPartial = entry.reportRecord?.status === 'partial';
    if (isPartial) {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300">
          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
          Partial
        </span>
      );
    }
    if (entry.outcome === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          Completed
        </span>
      );
    }
    if (entry.outcome === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-red-300">
          <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
          Failed
        </span>
      );
    }
    if (entry.outcome === 'skipped') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-300">
          <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
          Skipped
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300">
        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
        Unconfigured
      </span>
    );
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 py-2">
      <WorkspaceHeader
        title="Analysis Report"
        subtitle="Export a client-side PDF summary of current session findings, original-file SHA-256 hashes, UTC timestamps, and checks that did not run."
        onBackHome={onBackHome}
      />

      {/* Report Export Action Bar */}
      <div className="rounded-xl border border-teal-500/30 bg-[#0c1328] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Info className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-2.5">
              <p className="font-semibold text-white">Client-Side PDF Report Ready</p>
              <StatusBadge status="connected" />
            </div>
            <p className="text-slate-300">
              Generates a formatted Unicode PDF directly in your browser from current session results without re-uploading files or calling external APIs. Precise GPS coordinates, API secrets, and full message bodies are omitted by default.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDownloadSessionPdf}
          disabled={entries.length === 0 || isGeneratingPdf}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs sm:text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
        >
          {isGeneratingPdf ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Generating PDF...</span>
            </>
          ) : (
            <>
              <FileDown className="w-4 h-4" aria-hidden="true" />
              <span>Download PDF Report</span>
            </>
          )}
        </button>
      </div>

      {pdfError && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">PDF generation failed</p>
            <p className="text-xs text-red-200/90 mt-0.5">{pdfError}</p>
          </div>
        </div>
      )}

      {/* Analysis Report Preview */}
      <section aria-label="Analysis Report Preview" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-teal-400" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-bold text-white">Analysis Report Preview</h2>
              <p className="text-xs text-slate-400">
                Informational session summary (not a certified or official forensic report)
              </p>
            </div>
          </div>

          {entries.length > 0 && (
            <button
              type="button"
              onClick={onClearEntries}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs text-slate-300 hover:text-red-400 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear Session History</span>
            </button>
          )}
        </div>

        {/* File Details & SHA-256 Summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5 text-xs">
            <h3 className="font-semibold text-slate-200">Latest Inspected File Details</h3>
            {latestFileEntry?.fileInfo ? (
              <dl className="space-y-1.5">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-400">Filename</dt>
                  <dd className="font-mono text-slate-200 truncate max-w-[220px]">
                    {latestFileEntry.fileInfo.name}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-400">Size</dt>
                  <dd className="font-mono tabular-nums text-slate-200">
                    {formatFileSize(latestFileEntry.fileInfo.sizeBytes)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-400">MIME Type</dt>
                  <dd className="font-mono text-slate-200">{latestFileEntry.fileInfo.mimeType}</dd>
                </div>
                <div className="pt-1 space-y-1">
                  <dt className="text-slate-400">Original File SHA-256 Hash</dt>
                  <dd className="font-mono text-[11px] text-teal-300 break-all">
                    {latestFileEntry.fileInfo.sha256}
                  </dd>
                  <p className="text-[11px] text-slate-400">
                    Identifies exact analyzed input bytes only; does not prove authenticity or legal chain of custody.
                  </p>
                </div>
              </dl>
            ) : (
              <p className="text-slate-400">
                No file has been submitted for inspection in this session yet.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5 text-xs">
            <h3 className="font-semibold text-slate-200">Session Check Breakdown</h3>
            <dl className="grid grid-cols-2 gap-3 font-mono tabular-nums">
              <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
                <dt className="text-slate-400 font-sans">Completed</dt>
                <dd className="text-base font-bold text-emerald-300 mt-0.5">{completedEntries.length}</dd>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
                <dt className="text-slate-400 font-sans">Unconfigured</dt>
                <dd className="text-base font-bold text-amber-300 mt-0.5">{unconfiguredEntries.length}</dd>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
                <dt className="text-slate-400 font-sans">Failed</dt>
                <dd className="text-base font-bold text-red-300 mt-0.5">{failedEntries.length}</dd>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
                <dt className="text-slate-400 font-sans">Skipped</dt>
                <dd className="text-base font-bold text-slate-300 mt-0.5">{skippedEntries.length}</dd>
              </div>
            </dl>
            <div className="text-slate-400 pt-1 font-mono tabular-nums">
              Latest timestamp (UTC): {latestTimestamp ? formatUtcTimestamp(latestTimestamp) : 'None yet'}
            </div>
          </div>
        </div>

        {/* Recorded Checks Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/80 text-slate-300">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Feature &amp; Category</th>
                <th className="py-2.5 px-4 font-semibold">Status</th>
                <th className="py-2.5 px-4 font-semibold">Detector / Provider</th>
                <th className="py-2.5 px-4 font-semibold">Input / File SHA-256</th>
                <th className="py-2.5 px-4 font-semibold">Timestamp (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-300">
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center text-slate-400">
                    No checks run in this session yet. Run any analysis tool to record its status, UTC timestamp, and file SHA-256 hash here.
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-900/40 align-top">
                    <td className="py-3 px-4 font-medium text-white space-y-0.5">
                      <div>{entry.featureName}</div>
                      {entry.reportRecord?.semanticLabel && (
                        <div className="text-[11px] font-mono text-teal-300">
                          {entry.reportRecord.semanticLabel}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-400">{entry.message}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">{outcomeBadge(entry)}</td>
                    <td className="py-3 px-4 font-mono text-slate-300">
                      {entry.detectorOrProvider || 'Not specified'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-300 max-w-[220px]">
                      {entry.fileInfo ? (
                        <div>
                          <div className="truncate">{entry.fileInfo.name}</div>
                          <div className="text-slate-400 truncate" title={entry.fileInfo.sha256}>
                            SHA-256: {entry.fileInfo.sha256.slice(0, 16)}...
                          </div>
                        </div>
                      ) : (
                        <span className="break-words">{entry.inputSummary || '—'}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {formatUtcTimestamp(entry.timestamp)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Checks That Did Not Run & Report Notices */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
            <h3 className="font-semibold text-slate-200">
              Checks Not Run in This Session ({unrunCapabilities.length})
            </h3>
            {unrunCapabilities.length === 0 ? (
              <p className="text-slate-400">All listed DeepGuard checks were executed in this session.</p>
            ) : (
              <ul className="list-disc pl-5 space-y-1 text-slate-400">
                {unrunCapabilities.map((cap) => (
                  <li key={cap}>{cap} — Not executed in this session</li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
            <h3 className="font-semibold text-slate-200">Included Report Notices</h3>
            <ul className="list-disc pl-5 space-y-1.5 text-slate-400">
              {REPORT_GLOBAL_NOTICES.map((notice, idx) => (
                <li key={idx}>{notice}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};

