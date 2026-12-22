import React, { useState } from 'react';
import { FileDown, Loader2, AlertCircle } from 'lucide-react';
import {
  buildDeepGuardReportDocument,
  ReportEntryRecord,
  ReportNotRunCheck,
} from '../../utils/reportSchema';
import {
  buildSafeReportFilename,
  generateDeepGuardReportPdf,
  triggerPdfDownload,
} from '../../utils/reportPdfGenerator';

interface DownloadReportButtonProps {
  /** Called synchronously on click to build the current non-stale report record(s). Returns null if stale or unavailable. */
  buildRecord: () => Promise<ReportEntryRecord | null> | ReportEntryRecord | null;
  filenamePrefix: string;
  label?: string;
  additionalNotRunChecks?: ReportNotRunCheck[];
  className?: string;
}

export const DownloadReportButton: React.FC<DownloadReportButtonProps> = ({
  buildRecord,
  filenamePrefix,
  label = 'Download Report',
  additionalNotRunChecks,
  className,
}) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    setError(null);
    try {
      const record = await buildRecord();
      if (!record) {
        setError('No current analysis result is available to export.');
        return;
      }
      const doc = buildDeepGuardReportDocument({
        scope: 'single_check',
        entries: [record],
        additionalNotRunChecks,
      });
      const pdfBytes = await generateDeepGuardReportPdf(doc);
      triggerPdfDownload(pdfBytes, buildSafeReportFilename(filenamePrefix, doc.reportGeneratedAtUtc));
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Unable to generate PDF report in the browser.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleClick}
        disabled={isGenerating}
        className={
          className ||
          'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-100 hover:text-teal-300 font-medium text-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400'
        }
      >
        {isGenerating ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            <span>Generating PDF...</span>
          </>
        ) : (
          <>
            <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{label}</span>
          </>
        )}
      </button>

      {error && (
        <p role="alert" className="text-xs text-red-300 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};
