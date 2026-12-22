import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Cpu,
  Info,
  Loader2,
  ScanText,
  Trash2,
} from 'lucide-react';
import {
  NavSection,
  PhishingAnalysisResponse,
  SessionCheckEntry,
  SessionFileInfo,
} from '../../types';
import { computeFileSha256, formatFileSize } from '../../utils/fileUtils';
import {
  analyzePhishingText,
  extractHttpUrlsFromText,
  MAX_PHISHING_TEXT_LENGTH,
} from '../../utils/phishingClient';
import { runEnglishScreenshotOcr } from '../../utils/screenshotOcr';
import { FileUploadZone } from './FileUploadZone';
import { StatusBadge } from './StatusBadge';
import { PhishingResultPanel } from './PhishingResultPanel';
import { ExtractedLinksChecker } from './ExtractedLinksChecker';
import { DownloadReportButton } from './DownloadReportButton';
import {
  buildOcrExtractionReportRecord,
  buildPhishingReportRecord,
  buildUrlCheckReportRecord,
} from '../../utils/reportBuilders';

const MAX_SCREENSHOT_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface ScreenshotPhishingPanelProps {
  section: NavSection;
  sharedFile?: File | null;
  sharedFileInfo?: SessionFileInfo | null;
  allowLocalUpload?: boolean;
  onRecordCheck: (entry: SessionCheckEntry) => void;
}

export const ScreenshotPhishingPanel: React.FC<ScreenshotPhishingPanelProps> = ({
  section,
  sharedFile,
  sharedFileInfo,
  allowLocalUpload = false,
  onRecordCheck,
}) => {
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [localFileInfo, setLocalFileInfo] = useState<SessionFileInfo | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const activeFile = allowLocalUpload ? localFile : sharedFile ?? null;
  const activeFileInfo = allowLocalUpload ? localFileInfo : sharedFileInfo ?? null;

  const [isOcrLoading, setIsOcrLoading] = useState<boolean>(false);
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [ocrProgressLabel, setOcrProgressLabel] = useState<string>('');
  const [ocrStatusMessage, setOcrStatusMessage] = useState<string | null>(null);
  const [ocrStatusKind, setOcrStatusKind] = useState<'ok' | 'empty' | 'error' | null>(null);
  const [ocrMeta, setOcrMeta] = useState<{
    status: 'ok' | 'empty' | 'error';
    message: string;
    extractedAt: string;
    charCount: number;
  } | null>(null);
  const [ocrText, setOcrText] = useState<string>('');

  const [isPhishingLoading, setIsPhishingLoading] = useState<boolean>(false);
  const [phishingResult, setPhishingResult] = useState<PhishingAnalysisResponse | null>(null);
  const [phishingSubmittedText, setPhishingSubmittedText] = useState<string>('');
  const [phishingError, setPhishingError] = useState<string | null>(null);

  const sessionRef = useRef<number>(0);
  const ocrReqRef = useRef<number>(0);
  const phishReqRef = useRef<number>(0);
  const localInfoPromiseRef = useRef<Promise<SessionFileInfo | null> | null>(null);

  const resetAnalysisState = () => {
    sessionRef.current += 1;
    ocrReqRef.current += 1;
    phishReqRef.current += 1;
    setIsOcrLoading(false);
    setOcrProgress(0);
    setOcrProgressLabel('');
    setOcrStatusMessage(null);
    setOcrStatusKind(null);
    setOcrMeta(null);
    setOcrText('');
    setIsPhishingLoading(false);
    setPhishingResult(null);
    setPhishingSubmittedText('');
    setPhishingError(null);
  };

  useEffect(() => {
    if (!allowLocalUpload) {
      resetAnalysisState();
    }
  }, [allowLocalUpload, sharedFile]);

  useEffect(() => {
    return () => {
      if (localPreview) {
        URL.revokeObjectURL(localPreview);
      }
    };
  }, [localPreview]);

  useEffect(() => {
    return () => {
      sessionRef.current += 1;
      ocrReqRef.current += 1;
      phishReqRef.current += 1;
    };
  }, []);

  const resolveActiveFileInfo = async (): Promise<SessionFileInfo | null> => {
    if (!allowLocalUpload) return sharedFileInfo ?? null;
    if (localFileInfo) return localFileInfo;
    if (localInfoPromiseRef.current) {
      return localInfoPromiseRef.current;
    }
    return null;
  };

  const handleSelectLocalFile = async (file: File) => {
    setUploadError(null);
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setUploadError(
        `Screenshot exceeds the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB).`
      );
      return;
    }

    const validMime = ALLOWED_IMAGE_TYPES.includes(file.type.toLowerCase());
    const validExt = ALLOWED_IMAGE_EXTS.some((ext) => file.name.toLowerCase().endsWith(ext));
    if (!validMime && !validExt) {
      setUploadError('Unsupported screenshot format. Allowed formats are JPG, JPEG, PNG, and WebP.');
      return;
    }

    if (localPreview) URL.revokeObjectURL(localPreview);
    resetAnalysisState();
    localInfoPromiseRef.current = null;
    const activeSession = sessionRef.current;
    setLocalFile(file);
    setLocalFileInfo(null);
    setLocalPreview(URL.createObjectURL(file));

    const infoPromise = computeFileSha256(file).then((sha256): SessionFileInfo | null => {
      if (sessionRef.current !== activeSession) {
        return null;
      }
      const nextInfo: SessionFileInfo = {
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || 'image/*',
        sha256,
      };
      setLocalFileInfo(nextInfo);
      return nextInfo;
    });
    localInfoPromiseRef.current = infoPromise;
    await infoPromise;
  };

  const handleClearLocalFile = () => {
    if (localPreview) URL.revokeObjectURL(localPreview);
    localInfoPromiseRef.current = null;
    setLocalFile(null);
    setLocalFileInfo(null);
    setLocalPreview(null);
    setUploadError(null);
    resetAnalysisState();
  };

  const handleExtractOcr = async () => {
    if (!activeFile || isOcrLoading) return;

    const activeSession = sessionRef.current;
    const reqId = ++ocrReqRef.current;

    setIsOcrLoading(true);
    setOcrProgress(0);
    setOcrProgressLabel('Starting English OCR');
    setOcrStatusMessage(null);
    setOcrStatusKind(null);
    setPhishingResult(null);
    setPhishingSubmittedText('');
    setPhishingError(null);

    try {
      const result = await runEnglishScreenshotOcr(activeFile, (pct, status) => {
        if (sessionRef.current === activeSession && ocrReqRef.current === reqId) {
          setOcrProgress(pct);
          setOcrProgressLabel(status);
        }
      });

      const resolvedFileInfo = await resolveActiveFileInfo();
      if (sessionRef.current !== activeSession || ocrReqRef.current !== reqId) {
        return;
      }

      setOcrStatusKind(result.status);
      setOcrStatusMessage(result.message);
      const extractedCharCount = result.status === 'ok' ? result.text.length : 0;
      setOcrMeta({
        status: result.status,
        message: result.message,
        extractedAt: result.extractedAt,
        charCount: extractedCharCount,
      });
      if (result.status === 'ok') {
        setOcrText(result.text);
      } else if (result.status === 'empty') {
        setOcrText('');
      }

      onRecordCheck({
        id: `${Date.now()}-ocr`,
        featureName: 'Screenshot OCR Extraction',
        section,
        outcome: result.status === 'error' ? 'failed' : 'completed',
        timestamp: result.extractedAt,
        message: result.message,
        detectorOrProvider: 'Tesseract.js (local browser English OCR)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord: buildOcrExtractionReportRecord({
          fileInfo: resolvedFileInfo,
          workspace: section === 'image' ? 'image' : 'documents',
          status: result.status,
          message: result.message,
          extractedAt: result.extractedAt,
          charCount: extractedCharCount,
        }),
      });
    } finally {
      if (sessionRef.current === activeSession && ocrReqRef.current === reqId) {
        setIsOcrLoading(false);
      }
    }
  };

  const handleAnalyzeReviewedText = async () => {
    if (isPhishingLoading) return;
    const trimmed = ocrText.trim();
    if (!trimmed) {
      setPhishingError('Extract or enter English text above before running phishing analysis.');
      return;
    }
    if (ocrText.length > MAX_PHISHING_TEXT_LENGTH) {
      setPhishingError(
        `Reviewed text exceeds the ${MAX_PHISHING_TEXT_LENGTH.toLocaleString()}-character limit. Edit or select a shorter excerpt above.`
      );
      return;
    }

    const activeSession = sessionRef.current;
    const reqId = ++phishReqRef.current;
    const submittedSnapshot = trimmed;

    setIsPhishingLoading(true);
    setPhishingResult(null);
    setPhishingSubmittedText('');
    setPhishingError(null);

    try {
      const { ok, data } = await analyzePhishingText(ocrText);
      if (sessionRef.current !== activeSession || phishReqRef.current !== reqId) {
        return;
      }

      const reportWorkspace = section === 'image' ? 'image' : 'documents';

      if (data.status === 'not_configured') {
        setPhishingResult(data);
        onRecordCheck({
          id: `${Date.now()}-scr-phish-unconfigured`,
          featureName: 'Screenshot Phishing Analysis',
          section,
          outcome: 'unconfigured',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          fileInfo: activeFileInfo || undefined,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'Screenshot Phishing Analysis',
              workspace: reportWorkspace,
              fileInfo: activeFileInfo,
              submittedTextLength: submittedSnapshot.length,
              submittedText: ocrText,
              result: data,
            })) || undefined,
        });
        return;
      }

      if (data.status === 'unsupported_language') {
        setPhishingResult(data);
        onRecordCheck({
          id: `${Date.now()}-scr-phish-lang`,
          featureName: 'Screenshot Phishing Analysis',
          section,
          outcome: 'failed',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          fileInfo: activeFileInfo || undefined,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'Screenshot Phishing Analysis',
              workspace: reportWorkspace,
              fileInfo: activeFileInfo,
              submittedTextLength: submittedSnapshot.length,
              submittedText: ocrText,
              result: data,
            })) || undefined,
        });
        return;
      }

      if (!ok || data.status === 'error' || !data.assessment) {
        setPhishingError(data.message);
        onRecordCheck({
          id: `${Date.now()}-scr-phish-err`,
          featureName: 'Screenshot Phishing Analysis',
          section,
          outcome: 'failed',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          fileInfo: activeFileInfo || undefined,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'Screenshot Phishing Analysis',
              workspace: reportWorkspace,
              fileInfo: activeFileInfo,
              submittedTextLength: submittedSnapshot.length,
              submittedText: ocrText,
              result: data,
              errorMessage: data.message,
            })) || undefined,
        });
        return;
      }

      setPhishingResult(data);
      setPhishingSubmittedText(submittedSnapshot);
      onRecordCheck({
        id: `${Date.now()}-scr-phish`,
        featureName: 'Screenshot Phishing Analysis',
        section,
        outcome: 'completed',
        timestamp: data.timestamp,
        message: `Assessment: ${data.assessment} (${data.findings.length} finding(s))`,
        detectorOrProvider: `Groq (${data.model})`,
        fileInfo: activeFileInfo || undefined,
        reportRecord:
          (await buildPhishingReportRecord({
            featureName: 'Screenshot Phishing Analysis',
            workspace: reportWorkspace,
            fileInfo: activeFileInfo,
            submittedTextLength: submittedSnapshot.length,
            submittedText: ocrText,
            result: data,
          })) || undefined,
      });
    } catch (err: unknown) {
      if (sessionRef.current !== activeSession || phishReqRef.current !== reqId) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error communicating with phishing analyzer.';
      setPhishingError(msg);
      onRecordCheck({
        id: `${Date.now()}-scr-phish-fail`,
        featureName: 'Screenshot Phishing Analysis',
        section,
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Groq (/api/analyze/text/phishing)',
        fileInfo: activeFileInfo || undefined,
        reportRecord:
          (await buildPhishingReportRecord({
            featureName: 'Screenshot Phishing Analysis',
            workspace: section === 'image' ? 'image' : 'documents',
            fileInfo: activeFileInfo,
            submittedTextLength: submittedSnapshot.length,
            submittedText: ocrText,
            errorMessage: msg,
          })) || undefined,
      });
    } finally {
      if (sessionRef.current === activeSession && phishReqRef.current === reqId) {
        setIsPhishingLoading(false);
      }
    }
  };

  const ocrCharCount = ocrText.length;
  const isOcrOverLimit = ocrCharCount > MAX_PHISHING_TEXT_LENGTH;
  const extractedUrls = extractHttpUrlsFromText(ocrText);

  return (
    <section
      role="tabpanel"
      aria-label="Screenshot Phishing Analysis"
      className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-white">Screenshot Phishing Analysis</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Runs browser-side English OCR via <span className="font-mono">Tesseract.js</span>, lets you inspect and correct the extracted text, and requires separate clicks before sending text to Groq or URLs to Safe Browsing.
          </p>
        </div>
        <StatusBadge status="connected" />
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          Browser OCR runs locally on your device, though first-time use may download English OCR language assets. Clicking &quot;Extract Text (OCR)&quot; does not send text or links to external analysis APIs.
        </p>
      </div>

      {allowLocalUpload ? (
        !localFile ? (
          <FileUploadZone
            inputId="screenshot-phish-upload-input"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            title="Select or drag and drop a screenshot"
            formatsLabel="JPG, JPEG, PNG, WebP"
            maxSizeLabel="10 MB max"
            icon={<ScanText className="w-6 h-6" aria-hidden="true" />}
            onFileSelected={handleSelectLocalFile}
            validationError={uploadError}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 flex items-center justify-center min-h-[200px] max-h-[280px]">
              {localPreview && (
                <img
                  src={localPreview}
                  alt={`Screenshot preview: ${localFile.name}`}
                  className="max-h-[280px] w-auto max-w-full object-contain mx-auto"
                />
              )}
              <button
                type="button"
                onClick={handleClearLocalFile}
                className="absolute top-3 right-3 p-2 rounded-lg bg-slate-950/90 border border-slate-700 text-slate-300 hover:text-red-400"
                aria-label="Remove screenshot"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="text-xs space-y-2">
              <div className="flex justify-between py-2 px-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <span className="text-slate-400">Filename</span>
                <span className="font-mono text-slate-200 truncate max-w-[200px]">
                  {localFile.name}
                </span>
              </div>
              <div className="flex justify-between py-2 px-3 rounded-lg bg-slate-900/70 border border-slate-800">
                <span className="text-slate-400">Size</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {formatFileSize(localFile.size)}
                </span>
              </div>
            </div>
          </div>
        )
      ) : !activeFile ? (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex items-center gap-2.5">
          <Info className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
          <span>Please upload an image above before extracting screenshot text with OCR.</span>
        </div>
      ) : null}

      {/* Step 1: Explicit OCR Extraction */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleExtractOcr}
          disabled={!activeFile || isOcrLoading}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
        >
          {isOcrLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>
                Extracting Text ({ocrProgress}%)...
              </span>
            </>
          ) : (
            <>
              <ScanText className="w-4 h-4" aria-hidden="true" />
              <span>Extract Text (OCR)</span>
            </>
          )}
        </button>

        {isOcrLoading && ocrProgressLabel && (
          <span className="text-xs text-slate-400 font-mono">
            {ocrProgressLabel}
          </span>
        )}
      </div>

      {ocrStatusMessage && (
        <div
          role={ocrStatusKind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
            ocrStatusKind === 'error'
              ? 'border-red-500/30 bg-red-950/20 text-red-200'
              : ocrStatusKind === 'empty'
              ? 'border-amber-500/30 bg-amber-950/20 text-amber-100'
              : 'border-slate-700 bg-slate-900/80 text-slate-200'
          }`}
        >
          {ocrStatusKind === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span>{ocrStatusMessage}</span>
        </div>
      )}

      {ocrMeta && (
        <div>
          <DownloadReportButton
            filenamePrefix="deepguard-screenshot-ocr"
            label="Download OCR Extraction Report"
            buildRecord={() =>
              buildOcrExtractionReportRecord({
                fileInfo: activeFileInfo,
                workspace: section === 'image' ? 'image' : 'documents',
                status: ocrMeta.status,
                message: ocrMeta.message,
                extractedAt: ocrMeta.extractedAt,
                charCount: ocrMeta.charCount,
              })
            }
          />
        </div>
      )}

      {/* Step 2: Editable OCR Review Area */}
      <div className="space-y-3 pt-2 border-t border-slate-800/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={`ocr-review-${section}`}
            className="block text-xs font-semibold text-slate-200"
          >
            Extracted Text Review &amp; Correction (Required before external analysis)
          </label>
          <span
            className={`text-xs font-mono tabular-nums ${
              isOcrOverLimit ? 'text-red-400 font-semibold' : 'text-slate-400'
            }`}
          >
            {ocrCharCount.toLocaleString()} / {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters
          </span>
        </div>

        <textarea
          id={`ocr-review-${section}`}
          value={ocrText}
          onChange={(e) => {
            phishReqRef.current += 1;
            setOcrText(e.target.value);
            setIsPhishingLoading(false);
            setPhishingResult(null);
            setPhishingSubmittedText('');
            setPhishingError(null);
          }}
          placeholder="Click 'Extract Text (OCR)' above or enter visible screenshot text to review before submitting to Groq..."
          rows={6}
          className={`w-full rounded-xl bg-slate-950/90 border p-4 text-sm text-slate-100 placeholder-slate-500 focus-visible:outline-none focus-visible:ring-2 resize-y ${
            isOcrOverLimit
              ? 'border-red-500/80 focus-visible:ring-red-400'
              : 'border-slate-700/80 focus-visible:border-teal-400 focus-visible:ring-teal-400/40'
          }`}
        />

        {isOcrOverLimit && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
            <span>
              Extracted text exceeds {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters. Edit the excerpt above or use the first {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters explicitly.
            </span>
            <button
              type="button"
              onClick={() => setOcrText(ocrText.slice(0, MAX_PHISHING_TEXT_LENGTH))}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-100 font-medium shrink-0"
            >
              Use First 5,000 Chars Excerpt
            </button>
          </div>
        )}

        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            Explicit external action: Clicking &quot;Analyze Reviewed Text&quot; sends the reviewed English text above (up to 5,000 characters) to Groq via the DeepGuard backend.
          </p>
        </div>

        <button
          type="button"
          onClick={handleAnalyzeReviewedText}
          disabled={!ocrText.trim() || isOcrOverLimit || isPhishingLoading}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-teal-500/40 bg-teal-500/15 hover:bg-teal-500/25 text-teal-200 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
        >
          {isPhishingLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Analyzing Reviewed Text...</span>
            </>
          ) : (
            <>
              <Cpu className="w-4 h-4" aria-hidden="true" />
              <span>Analyze Reviewed Text</span>
            </>
          )}
        </button>
      </div>

      <PhishingResultPanel
        result={phishingResult}
        error={phishingError}
        submittedText={phishingSubmittedText}
        emptyPrompt='Review the extracted text above and click "Analyze Reviewed Text" to run Groq phishing indicator analysis.'
      />

      {(phishingResult || phishingError) && (
        <div>
          <DownloadReportButton
            filenamePrefix="deepguard-screenshot-phishing"
            buildRecord={() =>
              buildPhishingReportRecord({
                featureName: 'Screenshot Phishing Analysis',
                workspace: section === 'image' ? 'image' : 'documents',
                fileInfo: activeFileInfo,
                submittedTextLength: (phishingSubmittedText || ocrText.trim()).length,
                submittedText: ocrText,
                result: phishingResult,
                errorMessage: phishingError,
              })
            }
          />
        </div>
      )}

      {/* Step 3: Extracted Links from Reviewed OCR Text */}
      <div className="space-y-3 pt-4 border-t border-slate-800/80">
        <h3 className="text-sm font-semibold text-white">
          Extracted HTTP/HTTPS URLs ({extractedUrls.urls.length})
        </h3>
        <ExtractedLinksChecker
          links={extractedUrls.urls.map((url) => ({ url }))}
          totalFound={extractedUrls.totalFound}
          linksTruncated={extractedUrls.truncated}
          sourceName="screenshot OCR text"
          emptyMessage="No HTTP or HTTPS URLs found in the current OCR text."
          onUrlChecked={async (url, result) =>
            onRecordCheck({
              id: `${Date.now()}-scr-url`,
              featureName: 'Screenshot Extracted URL Check',
              section,
              outcome:
                result.status === 'not_configured'
                  ? 'unconfigured'
                  : result.status === 'error'
                  ? 'failed'
                  : 'completed',
              timestamp: result.checkedAt,
              message: result.message,
              detectorOrProvider: 'Google Safe Browsing v4 (/api/url/check)',
              fileInfo: activeFileInfo || undefined,
              inputSummary: url,
              reportRecord:
                (await buildUrlCheckReportRecord({
                  url,
                  result,
                  fileInfo: activeFileInfo,
                  featureName: 'Screenshot Extracted URL Check',
                  workspace: section === 'image' ? 'image' : 'documents',
                })) || undefined,
            })
          }
        />
      </div>
    </section>
  );
};
