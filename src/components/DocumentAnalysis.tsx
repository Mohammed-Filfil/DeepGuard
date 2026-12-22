import React, { useEffect, useRef, useState } from 'react';
import {
  MailWarning,
  FileSearch,
  Cpu,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Info,
  FileText,
  Mail,
  CheckCircle2,
  Paperclip,
} from 'lucide-react';
import {
  DocumentToolId,
  EmlParseResponse,
  PhishingAnalysisResponse,
  SessionCheckEntry,
  SessionFileInfo,
} from '../types';
import { StatusBadge } from './shared/StatusBadge';
import { FileUploadZone } from './shared/FileUploadZone';
import { WorkspaceHeader } from './shared/WorkspaceHeader';
import { PhishingResultPanel } from './shared/PhishingResultPanel';
import { ExtractedLinksChecker } from './shared/ExtractedLinksChecker';
import { computeFileSha256, formatFileSize } from '../utils/fileUtils';
import {
  analyzePhishingText,
  MAX_PHISHING_TEXT_LENGTH,
} from '../utils/phishingClient';
import {
  extractPdfTextAndLinksLocally,
  MAX_PDF_BYTES,
  PdfExtractionResult,
} from '../utils/pdfPhishing';
import { DownloadReportButton } from './shared/DownloadReportButton';
import {
  buildEmlParseReportRecord,
  buildPdfExtractionReportRecord,
  buildPhishingReportRecord,
  buildUrlCheckReportRecord,
} from '../utils/reportBuilders';

const MAX_EMAIL_BYTES = 5 * 1024 * 1024; // 5 MB

interface DocumentAnalysisProps {
  activeTool: DocumentToolId;
  onToolChange: (tool: DocumentToolId) => void;
  onBackHome: () => void;
  onRecordCheck: (entry: SessionCheckEntry) => void;
}

export const DocumentAnalysis: React.FC<DocumentAnalysisProps> = ({
  activeTool,
  onToolChange,
  onBackHome,
  onRecordCheck,
}) => {
  // Email File Analysis (.eml)
  const [emlFile, setEmlFile] = useState<File | null>(null);
  const [emlInfo, setEmlInfo] = useState<SessionFileInfo | null>(null);
  const [emlValidationError, setEmlValidationError] = useState<string | null>(null);
  const [isEmlParsing, setIsEmlParsing] = useState<boolean>(false);
  const [emlResult, setEmlResult] = useState<EmlParseResponse | null>(null);
  const [emlParseError, setEmlParseError] = useState<string | null>(null);
  const [emlReviewText, setEmlReviewText] = useState<string>('');
  const [isEmlPhishingLoading, setIsEmlPhishingLoading] = useState<boolean>(false);
  const [emlPhishingResult, setEmlPhishingResult] =
    useState<PhishingAnalysisResponse | null>(null);
  const [emlPhishingSubmittedText, setEmlPhishingSubmittedText] = useState<string>('');
  const [emlPhishingError, setEmlPhishingError] = useState<string | null>(null);

  const emlSessionRef = useRef<number>(0);
  const emlParseReqRef = useRef<number>(0);
  const emlPhishReqRef = useRef<number>(0);
  const emlInfoPromiseRef = useRef<Promise<SessionFileInfo | null> | null>(null);

  // PDF Phishing Analysis
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfInfo, setPdfInfo] = useState<SessionFileInfo | null>(null);
  const [pdfValidationError, setPdfValidationError] = useState<string | null>(null);
  const [isPdfExtracting, setIsPdfExtracting] = useState<boolean>(false);
  const [pdfResult, setPdfResult] = useState<PdfExtractionResult | null>(null);
  const [pdfReviewText, setPdfReviewText] = useState<string>('');
  const [isPdfPhishingLoading, setIsPdfPhishingLoading] = useState<boolean>(false);
  const [pdfPhishingResult, setPdfPhishingResult] =
    useState<PhishingAnalysisResponse | null>(null);
  const [pdfPhishingSubmittedText, setPdfPhishingSubmittedText] = useState<string>('');
  const [pdfPhishingError, setPdfPhishingError] = useState<string | null>(null);

  const pdfSessionRef = useRef<number>(0);
  const pdfExtractReqRef = useRef<number>(0);
  const pdfPhishReqRef = useRef<number>(0);
  const pdfInfoPromiseRef = useRef<Promise<SessionFileInfo | null> | null>(null);

  useEffect(() => {
    return () => {
      emlSessionRef.current += 1;
      emlParseReqRef.current += 1;
      emlPhishReqRef.current += 1;
      pdfSessionRef.current += 1;
      pdfExtractReqRef.current += 1;
      pdfPhishReqRef.current += 1;
    };
  }, []);

  const tools: { id: DocumentToolId; label: string; icon: React.ReactNode }[] = [
    {
      id: 'email',
      label: 'Email File (.eml)',
      icon: <MailWarning className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'pdf',
      label: 'PDF Phishing',
      icon: <FileSearch className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  ];

  // Email (.eml) Handlers
  const clearEmlState = () => {
    emlSessionRef.current += 1;
    emlParseReqRef.current += 1;
    emlPhishReqRef.current += 1;
    emlInfoPromiseRef.current = null;
    setIsEmlParsing(false);
    setEmlResult(null);
    setEmlParseError(null);
    setEmlReviewText('');
    setIsEmlPhishingLoading(false);
    setEmlPhishingResult(null);
    setEmlPhishingSubmittedText('');
    setEmlPhishingError(null);
  };

  const resolveEmlInfo = async (): Promise<SessionFileInfo | null> => {
    if (emlInfo) return emlInfo;
    if (emlInfoPromiseRef.current) {
      return emlInfoPromiseRef.current;
    }
    return null;
  };

  const handleSelectEml = async (file: File) => {
    setEmlValidationError(null);

    if (file.size > MAX_EMAIL_BYTES) {
      setEmlValidationError(
        `Email file exceeds the 5 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB).`
      );
      return;
    }

    const isEmlExt = file.name.toLowerCase().endsWith('.eml');
    const isEmlMime = file.type.toLowerCase() === 'message/rfc822';
    if (!isEmlExt && !isEmlMime) {
      setEmlValidationError('Unsupported email format. Please upload a .eml file.');
      return;
    }

    clearEmlState();
    const activeSession = emlSessionRef.current;
    setEmlFile(file);
    setEmlInfo(null);
    const infoPromise = computeFileSha256(file).then((sha256): SessionFileInfo | null => {
      if (emlSessionRef.current !== activeSession) {
        return null;
      }
      const nextInfo: SessionFileInfo = {
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || 'message/rfc822',
        sha256,
      };
      setEmlInfo(nextInfo);
      return nextInfo;
    });
    emlInfoPromiseRef.current = infoPromise;
    await infoPromise;
  };

  const handleParseEml = async () => {
    if (!emlFile || isEmlParsing) return;

    const activeSession = emlSessionRef.current;
    const reqId = ++emlParseReqRef.current;
    emlPhishReqRef.current += 1;

    setIsEmlParsing(true);
    setEmlResult(null);
    setEmlParseError(null);
    setEmlReviewText('');
    setEmlPhishingResult(null);
    setEmlPhishingSubmittedText('');
    setEmlPhishingError(null);

    try {
      const formData = new FormData();
      formData.append('eml', emlFile);

      const response = await fetch('/api/documents/eml/parse', {
        method: 'POST',
        body: formData,
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const preview = await response.text();
        throw new Error(
          `Server returned unexpected response (status ${response.status}): ${preview.slice(0, 120)}...`
        );
      }

      const data = (await response.json()) as EmlParseResponse;
      const activeEmlInfo = await resolveEmlInfo();
      if (emlSessionRef.current !== activeSession || emlParseReqRef.current !== reqId) {
        return;
      }

      if (!response.ok || data.status === 'error') {
        const msg = data.message || `Server returned status code ${response.status}.`;
        setEmlParseError(msg);
        onRecordCheck({
          id: `${Date.now()}-eml-err`,
          featureName: 'Email File Analysis (.eml)',
          section: 'documents',
          outcome: 'failed',
          timestamp: data.parsedAt || new Date().toISOString(),
          message: msg,
          detectorOrProvider: 'mailparser (/api/documents/eml/parse)',
          fileInfo: activeEmlInfo || undefined,
          reportRecord:
            buildEmlParseReportRecord({
              fileInfo: activeEmlInfo,
              result: data,
              errorMessage: msg,
            }) || undefined,
        });
        return;
      }

      setEmlResult(data);
      setEmlReviewText(data.body.plainText);
      onRecordCheck({
        id: `${Date.now()}-eml`,
        featureName: 'Email File Analysis (.eml)',
        section: 'documents',
        outcome: 'completed',
        timestamp: data.parsedAt,
        message: `Parsed headers & ${data.links.length} link(s) · ${data.domainComparison.status}`,
        detectorOrProvider: 'mailparser (/api/documents/eml/parse)',
        fileInfo: activeEmlInfo || undefined,
        reportRecord:
          buildEmlParseReportRecord({
            fileInfo: activeEmlInfo,
            result: data,
          }) || undefined,
      });
    } catch (err: unknown) {
      const activeEmlInfo = await resolveEmlInfo();
      if (emlSessionRef.current !== activeSession || emlParseReqRef.current !== reqId) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error parsing .eml file on server.';
      setEmlParseError(msg);
      onRecordCheck({
        id: `${Date.now()}-eml-fail`,
        featureName: 'Email File Analysis (.eml)',
        section: 'documents',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'mailparser (/api/documents/eml/parse)',
        fileInfo: activeEmlInfo || undefined,
        reportRecord:
          buildEmlParseReportRecord({
            fileInfo: activeEmlInfo,
            errorMessage: msg,
          }) || undefined,
      });
    } finally {
      if (emlSessionRef.current === activeSession && emlParseReqRef.current === reqId) {
        setIsEmlParsing(false);
      }
    }
  };

  const handleAnalyzeEmlPhishingText = async () => {
    if (isEmlPhishingLoading) return;
    const trimmed = emlReviewText.trim();
    if (!trimmed) {
      setEmlPhishingError('No extracted plain text is available to analyze.');
      return;
    }
    if (emlReviewText.length > MAX_PHISHING_TEXT_LENGTH) {
      setEmlPhishingError(
        `Selected email text exceeds the ${MAX_PHISHING_TEXT_LENGTH.toLocaleString()}-character limit. Trim or select a bounded excerpt above.`
      );
      return;
    }

    const activeSession = emlSessionRef.current;
    const reqId = ++emlPhishReqRef.current;
    const submittedSnapshot = trimmed;

    setIsEmlPhishingLoading(true);
    setEmlPhishingResult(null);
    setEmlPhishingSubmittedText('');
    setEmlPhishingError(null);

    try {
      const { ok, data } = await analyzePhishingText(emlReviewText);
      if (emlSessionRef.current !== activeSession || emlPhishReqRef.current !== reqId) {
        return;
      }

      if (data.status === 'not_configured' || data.status === 'unsupported_language') {
        setEmlPhishingResult(data);
        onRecordCheck({
          id: `${Date.now()}-eml-phish-status`,
          featureName: 'Email Text Phishing Analysis',
          section: 'documents',
          outcome: data.status === 'not_configured' ? 'unconfigured' : 'failed',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          fileInfo: emlInfo || undefined,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'Email Text Phishing Analysis',
              workspace: 'documents',
              fileInfo: emlInfo,
              submittedTextLength: submittedSnapshot.length,
              submittedText: emlReviewText,
              result: data,
            })) || undefined,
        });
        return;
      }

      if (!ok || data.status === 'error' || !data.assessment) {
        setEmlPhishingError(data.message);
        onRecordCheck({
          id: `${Date.now()}-eml-phish-err`,
          featureName: 'Email Text Phishing Analysis',
          section: 'documents',
          outcome: 'failed',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          fileInfo: emlInfo || undefined,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'Email Text Phishing Analysis',
              workspace: 'documents',
              fileInfo: emlInfo,
              submittedTextLength: submittedSnapshot.length,
              submittedText: emlReviewText,
              result: data,
              errorMessage: data.message,
            })) || undefined,
        });
        return;
      }

      setEmlPhishingResult(data);
      setEmlPhishingSubmittedText(submittedSnapshot);
      onRecordCheck({
        id: `${Date.now()}-eml-phish`,
        featureName: 'Email Text Phishing Analysis',
        section: 'documents',
        outcome: 'completed',
        timestamp: data.timestamp,
        message: `Assessment: ${data.assessment} (${data.findings.length} finding(s))`,
        detectorOrProvider: `Groq (${data.model})`,
        fileInfo: emlInfo || undefined,
        reportRecord:
          (await buildPhishingReportRecord({
            featureName: 'Email Text Phishing Analysis',
            workspace: 'documents',
            fileInfo: emlInfo,
            submittedTextLength: submittedSnapshot.length,
            submittedText: emlReviewText,
            result: data,
          })) || undefined,
      });
    } catch (err: unknown) {
      if (emlSessionRef.current !== activeSession || emlPhishReqRef.current !== reqId) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error analyzing email text with Groq.';
      setEmlPhishingError(msg);
      onRecordCheck({
        id: `${Date.now()}-eml-phish-fail`,
        featureName: 'Email Text Phishing Analysis',
        section: 'documents',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Groq (/api/analyze/text/phishing)',
        fileInfo: emlInfo || undefined,
        reportRecord:
          (await buildPhishingReportRecord({
            featureName: 'Email Text Phishing Analysis',
            workspace: 'documents',
            fileInfo: emlInfo,
            submittedTextLength: submittedSnapshot.length,
            submittedText: emlReviewText,
            errorMessage: msg,
          })) || undefined,
      });
    } finally {
      if (emlSessionRef.current === activeSession && emlPhishReqRef.current === reqId) {
        setIsEmlPhishingLoading(false);
      }
    }
  };

  // PDF Handlers
  const clearPdfState = () => {
    pdfSessionRef.current += 1;
    pdfExtractReqRef.current += 1;
    pdfPhishReqRef.current += 1;
    pdfInfoPromiseRef.current = null;
    setIsPdfExtracting(false);
    setPdfResult(null);
    setPdfReviewText('');
    setIsPdfPhishingLoading(false);
    setPdfPhishingResult(null);
    setPdfPhishingSubmittedText('');
    setPdfPhishingError(null);
  };

  const resolvePdfInfo = async (): Promise<SessionFileInfo | null> => {
    if (pdfInfo) return pdfInfo;
    if (pdfInfoPromiseRef.current) {
      return pdfInfoPromiseRef.current;
    }
    return null;
  };

  const handleSelectPdf = async (file: File) => {
    setPdfValidationError(null);

    if (file.size > MAX_PDF_BYTES) {
      setPdfValidationError(
        `PDF exceeds the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB).`
      );
      return;
    }

    const isPdfExt = file.name.toLowerCase().endsWith('.pdf');
    const isPdfMime = file.type.toLowerCase() === 'application/pdf';
    if (!isPdfExt && !isPdfMime) {
      setPdfValidationError('Unsupported document format. Please upload a .pdf file.');
      return;
    }

    clearPdfState();
    const activeSession = pdfSessionRef.current;
    setPdfFile(file);
    setPdfInfo(null);
    const infoPromise = computeFileSha256(file).then((sha256): SessionFileInfo | null => {
      if (pdfSessionRef.current !== activeSession) {
        return null;
      }
      const nextInfo: SessionFileInfo = {
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || 'application/pdf',
        sha256,
      };
      setPdfInfo(nextInfo);
      return nextInfo;
    });
    pdfInfoPromiseRef.current = infoPromise;
    await infoPromise;
  };

  const handleExtractPdf = async () => {
    if (!pdfFile || isPdfExtracting) return;

    const activeSession = pdfSessionRef.current;
    const reqId = ++pdfExtractReqRef.current;
    pdfPhishReqRef.current += 1;

    setIsPdfExtracting(true);
    setPdfResult(null);
    setPdfReviewText('');
    setPdfPhishingResult(null);
    setPdfPhishingSubmittedText('');
    setPdfPhishingError(null);

    try {
      const result = await extractPdfTextAndLinksLocally(pdfFile);
      const activePdfInfo = await resolvePdfInfo();
      if (pdfSessionRef.current !== activeSession || pdfExtractReqRef.current !== reqId) {
        return;
      }

      setPdfResult(result);
      setPdfReviewText(result.extractedText);
      onRecordCheck({
        id: `${Date.now()}-pdf`,
        featureName: 'PDF Phishing Analysis',
        section: 'documents',
        outcome: result.status === 'error' ? 'failed' : 'completed',
        timestamp: result.extractedAt,
        message: result.message,
        detectorOrProvider: 'PDF.js (local browser extraction)',
        fileInfo: activePdfInfo || undefined,
        reportRecord: buildPdfExtractionReportRecord({
          fileInfo: activePdfInfo,
          result,
        }),
      });
    } finally {
      if (pdfSessionRef.current === activeSession && pdfExtractReqRef.current === reqId) {
        setIsPdfExtracting(false);
      }
    }
  };

  const handleAnalyzePdfPhishingText = async () => {
    if (isPdfPhishingLoading) return;
    const trimmed = pdfReviewText.trim();
    if (!trimmed) {
      setPdfPhishingError('No extracted PDF text is available to analyze.');
      return;
    }
    if (pdfReviewText.length > MAX_PHISHING_TEXT_LENGTH) {
      setPdfPhishingError(
        `Selected PDF text exceeds the ${MAX_PHISHING_TEXT_LENGTH.toLocaleString()}-character limit. Trim or select a bounded excerpt above.`
      );
      return;
    }

    const activeSession = pdfSessionRef.current;
    const reqId = ++pdfPhishReqRef.current;
    const submittedSnapshot = trimmed;

    setIsPdfPhishingLoading(true);
    setPdfPhishingResult(null);
    setPdfPhishingSubmittedText('');
    setPdfPhishingError(null);

    try {
      const { ok, data } = await analyzePhishingText(pdfReviewText);
      if (pdfSessionRef.current !== activeSession || pdfPhishReqRef.current !== reqId) {
        return;
      }

      if (data.status === 'not_configured' || data.status === 'unsupported_language') {
        setPdfPhishingResult(data);
        onRecordCheck({
          id: `${Date.now()}-pdf-phish-status`,
          featureName: 'PDF Text Phishing Analysis',
          section: 'documents',
          outcome: data.status === 'not_configured' ? 'unconfigured' : 'failed',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          fileInfo: pdfInfo || undefined,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'PDF Text Phishing Analysis',
              workspace: 'documents',
              fileInfo: pdfInfo,
              submittedTextLength: submittedSnapshot.length,
              submittedText: pdfReviewText,
              result: data,
            })) || undefined,
        });
        return;
      }

      if (!ok || data.status === 'error' || !data.assessment) {
        setPdfPhishingError(data.message);
        onRecordCheck({
          id: `${Date.now()}-pdf-phish-err`,
          featureName: 'PDF Text Phishing Analysis',
          section: 'documents',
          outcome: 'failed',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          fileInfo: pdfInfo || undefined,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'PDF Text Phishing Analysis',
              workspace: 'documents',
              fileInfo: pdfInfo,
              submittedTextLength: submittedSnapshot.length,
              submittedText: pdfReviewText,
              result: data,
              errorMessage: data.message,
            })) || undefined,
        });
        return;
      }

      setPdfPhishingResult(data);
      setPdfPhishingSubmittedText(submittedSnapshot);
      onRecordCheck({
        id: `${Date.now()}-pdf-phish`,
        featureName: 'PDF Text Phishing Analysis',
        section: 'documents',
        outcome: 'completed',
        timestamp: data.timestamp,
        message: `Assessment: ${data.assessment} (${data.findings.length} finding(s))`,
        detectorOrProvider: `Groq (${data.model})`,
        fileInfo: pdfInfo || undefined,
        reportRecord:
          (await buildPhishingReportRecord({
            featureName: 'PDF Text Phishing Analysis',
            workspace: 'documents',
            fileInfo: pdfInfo,
            submittedTextLength: submittedSnapshot.length,
            submittedText: pdfReviewText,
            result: data,
          })) || undefined,
      });
    } catch (err: unknown) {
      if (pdfSessionRef.current !== activeSession || pdfPhishReqRef.current !== reqId) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error analyzing PDF text with Groq.';
      setPdfPhishingError(msg);
      onRecordCheck({
        id: `${Date.now()}-pdf-phish-fail`,
        featureName: 'PDF Text Phishing Analysis',
        section: 'documents',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Groq (/api/analyze/text/phishing)',
        fileInfo: pdfInfo || undefined,
        reportRecord:
          (await buildPhishingReportRecord({
            featureName: 'PDF Text Phishing Analysis',
            workspace: 'documents',
            fileInfo: pdfInfo,
            submittedTextLength: submittedSnapshot.length,
            submittedText: pdfReviewText,
            errorMessage: msg,
          })) || undefined,
      });
    } finally {
      if (pdfSessionRef.current === activeSession && pdfPhishReqRef.current === reqId) {
        setIsPdfPhishingLoading(false);
      }
    }
  };

  const emlReviewOverLimit = emlReviewText.length > MAX_PHISHING_TEXT_LENGTH;
  const pdfReviewOverLimit = pdfReviewText.length > MAX_PHISHING_TEXT_LENGTH;

  return (
    <div className="max-w-5xl mx-auto space-y-6 py-2">
      <WorkspaceHeader
        title="Document Analysis"
        subtitle="Inspect .eml email files and text-based PDFs for phishing indicators and embedded links."
        onBackHome={onBackHome}
      />

      {/* Tool Selector */}
      <div
        role="tablist"
        aria-label="Document analysis tools"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-slate-900/90 border border-slate-800"
      >
        {tools.map((tool) => {
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onToolChange(tool.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                isActive
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              {tool.icon}
              <span>{tool.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tool 1: Email File Analysis (.eml) */}
      {activeTool === 'email' && (
        <section
          role="tabpanel"
          aria-label="Email File Analysis"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Email File Analysis (.eml)</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Parses RFC-822 <span className="font-mono">.eml</span> files (up to 5 MB) on the server without rendering HTML, loading remote images, or opening attachments.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Security policy: Uploaded email HTML is never executed or actively rendered. SPF, DKIM, and DMARC cryptographic authentication are not verified. External AI or Safe Browsing checks run only after your explicit click.
            </p>
          </div>

          {!emlFile ? (
            <FileUploadZone
              inputId="eml-upload-input"
              accept=".eml,message/rfc822"
              title="Select or drag and drop an .eml email file"
              formatsLabel=".eml (RFC-822)"
              maxSizeLabel="5 MB max"
              icon={<Mail className="w-6 h-6" aria-hidden="true" />}
              onFileSelected={handleSelectEml}
              validationError={emlValidationError}
            />
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-white">{emlFile.name}</div>
                <div className="text-xs font-mono tabular-nums text-slate-400">
                  {formatFileSize(emlFile.size)} (5 MB max) · {emlFile.type || 'message/rfc822'}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    clearEmlState();
                    setEmlFile(null);
                    setEmlInfo(null);
                    setEmlValidationError(null);
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-red-400"
                >
                  Remove
                </button>
                <button
                  type="button"
                  onClick={handleParseEml}
                  disabled={isEmlParsing}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {isEmlParsing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Parsing Email...</span>
                    </>
                  ) : (
                    <>
                      <MailWarning className="w-4 h-4" aria-hidden="true" />
                      <span>Parse Email File</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {emlParseError && (
            <div className="space-y-3">
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Unable to parse .eml file</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{emlParseError}</p>
                </div>
              </div>
              <DownloadReportButton
                filenamePrefix="deepguard-email-parse-error"
                buildRecord={() =>
                  buildEmlParseReportRecord({
                    fileInfo: emlInfo,
                    errorMessage: emlParseError,
                  })
                }
              />
            </div>
          )}

          {emlResult && emlResult.status === 'completed' && (
            <div className="space-y-6 pt-2 border-t border-slate-800/80">
              {/* Headers */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1">
                  <div className="font-semibold text-slate-300">Sender (From)</div>
                  <div className="font-mono text-slate-100 break-all">
                    {emlResult.headers.from || 'Not present'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1">
                  <div className="font-semibold text-slate-300">Reply-To</div>
                  <div className="font-mono text-slate-100 break-all">
                    {emlResult.headers.replyTo || 'Not present'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1">
                  <div className="font-semibold text-slate-300">Subject</div>
                  <div className="text-slate-100 break-words">
                    {emlResult.headers.subject || 'Not present'}
                  </div>
                </div>
              </div>

              {/* Local Header Domain Observation */}
              <div
                className={`rounded-xl border p-4 text-xs flex items-start gap-2.5 ${
                  emlResult.domainComparison.status === 'different_domain'
                    ? 'border-amber-500/40 bg-amber-950/20 text-amber-100'
                    : 'border-slate-700 bg-slate-900/80 text-slate-200'
                }`}
              >
                {emlResult.domainComparison.status === 'different_domain' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                ) : emlResult.domainComparison.status === 'match' ? (
                  <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <div className="space-y-1">
                  <p className="font-semibold">
                    Local Header Domain Observation (From vs. Reply-To)
                  </p>
                  <p className="leading-relaxed text-slate-200">
                    {emlResult.domainComparison.summary}
                  </p>
                </div>
              </div>

              {/* Attachments Metadata (not opened) */}
              {emlResult.attachments.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-200">
                    <Paperclip className="w-4 h-4 text-teal-400" aria-hidden="true" />
                    <span>
                      Attachments Listed as Metadata Only ({emlResult.attachments.length} — never opened)
                    </span>
                  </div>
                  <ul className="space-y-1 font-mono text-slate-300">
                    {emlResult.attachments.map((att, idx) => (
                      <li key={`${att.filename}-${idx}`} className="flex flex-wrap justify-between gap-2">
                        <span className="break-all">{att.filename}</span>
                        <span className="text-slate-400">
                          {att.contentType} · {formatFileSize(att.sizeBytes)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Extracted Plain-Text Body & Explicit Groq Phishing Review */}
              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label
                      htmlFor="eml-body-review"
                      className="block text-sm font-semibold text-white"
                    >
                      Extracted Plain-Text Body
                    </label>
                    <p className="text-xs text-slate-400">
                      Source:{' '}
                      {emlResult.body.source === 'text_part'
                        ? 'text/plain MIME part'
                        : emlResult.body.source === 'html_stripped'
                        ? 'Safely stripped plain text from text/html part (not rendered)'
                        : 'No readable body text found'}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      emlReviewOverLimit ? 'text-red-400 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {emlReviewText.length.toLocaleString()} / {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} chars for Groq
                  </span>
                </div>

                <textarea
                  id="eml-body-review"
                  value={emlReviewText}
                  onChange={(e) => {
                    emlPhishReqRef.current += 1;
                    setEmlReviewText(e.target.value);
                    setIsEmlPhishingLoading(false);
                    setEmlPhishingResult(null);
                    setEmlPhishingSubmittedText('');
                    setEmlPhishingError(null);
                  }}
                  placeholder="No plain text extracted from this .eml file."
                  rows={7}
                  className={`w-full rounded-xl bg-slate-950/90 border p-4 text-sm text-slate-100 placeholder-slate-500 focus-visible:outline-none focus-visible:ring-2 resize-y ${
                    emlReviewOverLimit
                      ? 'border-red-500/80 focus-visible:ring-red-400'
                      : 'border-slate-700/80 focus-visible:border-teal-400 focus-visible:ring-teal-400/40'
                  }`}
                />

                {emlReviewOverLimit && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      Extracted email text exceeds {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters. Edit or select an excerpt of up to {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters before submitting to Groq.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEmlReviewText(emlReviewText.slice(0, MAX_PHISHING_TEXT_LENGTH))
                      }
                      className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-100 font-medium shrink-0"
                    >
                      Use First 5,000 Chars Excerpt
                    </button>
                  </div>
                )}

                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>
                    Explicit confirmation required: Clicking &quot;Analyze Email Text for Phishing&quot; sends the text excerpt above (up to 5,000 characters) to Groq via the DeepGuard backend.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleAnalyzeEmlPhishingText}
                  disabled={!emlReviewText.trim() || emlReviewOverLimit || isEmlPhishingLoading}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-teal-500/40 bg-teal-500/15 hover:bg-teal-500/25 text-teal-200 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {isEmlPhishingLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Analyzing Email Text...</span>
                    </>
                  ) : (
                    <>
                      <Cpu className="w-4 h-4" aria-hidden="true" />
                      <span>Analyze Email Text for Phishing</span>
                    </>
                  )}
                </button>

                <PhishingResultPanel
                  result={emlPhishingResult}
                  error={emlPhishingError}
                  submittedText={emlPhishingSubmittedText}
                  emptyPrompt='Review the plain-text body above and click "Analyze Email Text for Phishing" to run Groq indicator analysis.'
                />

                {(emlPhishingResult || emlPhishingError) && (
                  <div>
                    <DownloadReportButton
                      filenamePrefix="deepguard-email-phishing"
                      label="Download Email Phishing Report"
                      buildRecord={() =>
                        buildPhishingReportRecord({
                          featureName: 'Email Text Phishing Analysis',
                          workspace: 'documents',
                          fileInfo: emlInfo,
                          submittedTextLength: (emlPhishingSubmittedText || emlReviewText.trim()).length,
                          submittedText: emlReviewText,
                          result: emlPhishingResult,
                          errorMessage: emlPhishingError,
                        })
                      }
                    />
                  </div>
                )}
              </div>

              {/* Extracted Links */}
              <div className="space-y-3 pt-4 border-t border-slate-800/80">
                <h3 className="text-sm font-semibold text-white">
                  Extracted Links ({emlResult.links.length})
                </h3>
                <ExtractedLinksChecker
                  links={emlResult.links.map((l) => ({
                    url: l.url,
                    label: l.label,
                    labelHostMismatch: l.labelHostMismatch,
                    meta:
                      l.source === 'html_anchor'
                        ? 'Extracted from HTML <a href> attribute (not rendered)'
                        : 'Extracted from plain-text message body',
                  }))}
                  totalFound={emlResult.totalLinksFound}
                  linksTruncated={emlResult.linksTruncated}
                  sourceName=".eml email"
                  emptyMessage="No HTTP or HTTPS links were found in this email."
                  onUrlChecked={async (url, result) =>
                    onRecordCheck({
                      id: `${Date.now()}-eml-url`,
                      featureName: 'Email Extracted URL Check',
                      section: 'documents',
                      outcome:
                        result.status === 'not_configured'
                          ? 'unconfigured'
                          : result.status === 'error'
                          ? 'failed'
                          : 'completed',
                      timestamp: result.checkedAt,
                      message: result.message,
                      detectorOrProvider: 'Google Safe Browsing v4 (/api/url/check)',
                      fileInfo: emlInfo || undefined,
                      inputSummary: url,
                      reportRecord:
                        (await buildUrlCheckReportRecord({
                          url,
                          result,
                          fileInfo: emlInfo,
                          featureName: 'Email Extracted URL Check',
                          workspace: 'documents',
                        })) || undefined,
                    })
                  }
                />
              </div>

              {/* Honest Limitations */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5 text-xs text-slate-400">
                <div className="font-semibold text-slate-300">Scope &amp; Limitations</div>
                <ul className="list-disc pl-5 space-y-1">
                  {emlResult.limitations.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <DownloadReportButton
                  filenamePrefix="deepguard-email-parse"
                  label="Download Email Parse Report"
                  buildRecord={() =>
                    buildEmlParseReportRecord({
                      fileInfo: emlInfo,
                      result: emlResult,
                    })
                  }
                />
              </div>
            </div>
          )}
        </section>
      )}

      {/* Tool 3: PDF Phishing Analysis */}
      {activeTool === 'pdf' && (
        <section
          role="tabpanel"
          aria-label="PDF Phishing Analysis"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">PDF Phishing Analysis</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Extracts text and URI link annotations from text-based PDFs (up to 10 MB) locally in your browser via <span className="font-mono">PDF.js</span> without executing embedded JavaScript or opening links.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Scope limitation: Targets text-based PDFs only. Scanned or image-only PDFs require OCR, and text or link extraction can be incomplete for some PDFs. External phishing or Safe Browsing checks run only after your explicit click.
            </p>
          </div>

          {!pdfFile ? (
            <FileUploadZone
              inputId="pdf-upload-input"
              accept=".pdf,application/pdf"
              title="Select or drag and drop a text-based PDF file"
              formatsLabel=".pdf"
              maxSizeLabel="10 MB max"
              icon={<FileText className="w-6 h-6" aria-hidden="true" />}
              onFileSelected={handleSelectPdf}
              validationError={pdfValidationError}
            />
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-white">{pdfFile.name}</div>
                <div className="text-xs font-mono tabular-nums text-slate-400">
                  {formatFileSize(pdfFile.size)} (10 MB max) · {pdfFile.type || 'application/pdf'}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    clearPdfState();
                    setPdfFile(null);
                    setPdfInfo(null);
                    setPdfValidationError(null);
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-red-400"
                >
                  Remove
                </button>
                <button
                  type="button"
                  onClick={handleExtractPdf}
                  disabled={isPdfExtracting}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {isPdfExtracting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Extracting PDF...</span>
                    </>
                  ) : (
                    <>
                      <FileSearch className="w-4 h-4" aria-hidden="true" />
                      <span>Extract PDF Text &amp; Links</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {pdfResult?.status === 'error' && (
            <div className="space-y-3">
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Unable to extract PDF content</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{pdfResult.message}</p>
                </div>
              </div>
              <DownloadReportButton
                filenamePrefix="deepguard-pdf-extraction-error"
                buildRecord={() =>
                  buildPdfExtractionReportRecord({
                    fileInfo: pdfInfo,
                    result: pdfResult,
                  })
                }
              />
            </div>
          )}

          {pdfResult?.status === 'no_text' && (
            <div className="space-y-3">
              <div
                role="status"
                className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">No selectable text or links found in this PDF</p>
                  <p className="text-xs text-amber-200/90">{pdfResult.message}</p>
                </div>
              </div>
              <DownloadReportButton
                filenamePrefix="deepguard-pdf-extraction"
                buildRecord={() =>
                  buildPdfExtractionReportRecord({
                    fileInfo: pdfInfo,
                    result: pdfResult,
                  })
                }
              />
            </div>
          )}

          {pdfResult && pdfResult.status === 'ok' && (
            <div className="space-y-6 pt-2 border-t border-slate-800/80">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                  <div className="text-slate-400">Pages Scanned</div>
                  <div className="font-mono tabular-nums text-white font-semibold">
                    {pdfResult.pagesScanned} of {pdfResult.totalPages}
                    {pdfResult.pagesTruncated ? ' (capped)' : ''}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                  <div className="text-slate-400">Extracted Text</div>
                  <div className="font-mono tabular-nums text-teal-300 font-semibold">
                    {pdfResult.charCount.toLocaleString()} chars
                    {pdfResult.textTruncated ? ' (capped)' : ''}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                  <div className="text-slate-400">Extracted Links</div>
                  <div className="font-mono tabular-nums text-white font-semibold">
                    {pdfResult.totalLinksFound} unique URL(s)
                  </div>
                </div>
              </div>

              {(pdfResult.pagesTruncated || pdfResult.textTruncated) && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3.5 text-xs text-amber-100 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>{pdfResult.message}</p>
                </div>
              )}

              {/* Extracted Text Review & Groq Phishing Analysis */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="pdf-text-review"
                    className="block text-sm font-semibold text-white"
                  >
                    Extracted PDF Text (Editable excerpt for Groq analysis)
                  </label>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      pdfReviewOverLimit ? 'text-red-400 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {pdfReviewText.length.toLocaleString()} / {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} chars for Groq
                  </span>
                </div>

                <textarea
                  id="pdf-text-review"
                  value={pdfReviewText}
                  onChange={(e) => {
                    pdfPhishReqRef.current += 1;
                    setPdfReviewText(e.target.value);
                    setIsPdfPhishingLoading(false);
                    setPdfPhishingResult(null);
                    setPdfPhishingSubmittedText('');
                    setPdfPhishingError(null);
                  }}
                  placeholder="Extracted PDF text appears here..."
                  rows={7}
                  className={`w-full rounded-xl bg-slate-950/90 border p-4 text-sm text-slate-100 placeholder-slate-500 focus-visible:outline-none focus-visible:ring-2 resize-y ${
                    pdfReviewOverLimit
                      ? 'border-red-500/80 focus-visible:ring-red-400'
                      : 'border-slate-700/80 focus-visible:border-teal-400 focus-visible:ring-teal-400/40'
                  }`}
                />

                {pdfReviewOverLimit && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3.5 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      Extracted PDF text exceeds {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters. Edit or select an excerpt of up to {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters before submitting to Groq.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPdfReviewText(pdfReviewText.slice(0, MAX_PHISHING_TEXT_LENGTH))
                      }
                      className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-100 font-medium shrink-0"
                    >
                      Use First 5,000 Chars Excerpt
                    </button>
                  </div>
                )}

                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <p>
                    Explicit confirmation required: Clicking &quot;Analyze PDF Text for Phishing&quot; sends the text excerpt above (up to 5,000 characters) to Groq via the DeepGuard backend.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleAnalyzePdfPhishingText}
                  disabled={!pdfReviewText.trim() || pdfReviewOverLimit || isPdfPhishingLoading}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-teal-500/40 bg-teal-500/15 hover:bg-teal-500/25 text-teal-200 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {isPdfPhishingLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Analyzing PDF Text...</span>
                    </>
                  ) : (
                    <>
                      <Cpu className="w-4 h-4" aria-hidden="true" />
                      <span>Analyze PDF Text for Phishing</span>
                    </>
                  )}
                </button>

                <PhishingResultPanel
                  result={pdfPhishingResult}
                  error={pdfPhishingError}
                  submittedText={pdfPhishingSubmittedText}
                  emptyPrompt='Review the extracted PDF text above and click "Analyze PDF Text for Phishing" to run Groq indicator analysis.'
                />

                {(pdfPhishingResult || pdfPhishingError) && (
                  <div>
                    <DownloadReportButton
                      filenamePrefix="deepguard-pdf-phishing"
                      label="Download PDF Phishing Report"
                      buildRecord={() =>
                        buildPhishingReportRecord({
                          featureName: 'PDF Text Phishing Analysis',
                          workspace: 'documents',
                          fileInfo: pdfInfo,
                          submittedTextLength: (pdfPhishingSubmittedText || pdfReviewText.trim()).length,
                          submittedText: pdfReviewText,
                          result: pdfPhishingResult,
                          errorMessage: pdfPhishingError,
                        })
                      }
                    />
                  </div>
                )}
              </div>

              {/* Extracted Links */}
              <div className="space-y-3 pt-4 border-t border-slate-800/80">
                <h3 className="text-sm font-semibold text-white">
                  Extracted PDF Links ({pdfResult.links.length})
                </h3>
                <ExtractedLinksChecker
                  links={pdfResult.links.map((l) => ({
                    url: l.url,
                    meta:
                      l.source === 'annotation'
                        ? `URI Link Annotation (Page ${l.pageNumber ?? '?'})`
                        : 'Extracted from plain-text content',
                  }))}
                  totalFound={pdfResult.totalLinksFound}
                  linksTruncated={pdfResult.linksTruncated}
                  sourceName="PDF document"
                  emptyMessage="No HTTP or HTTPS URI annotations or plain-text URLs were extracted from this PDF."
                  onUrlChecked={async (url, result) =>
                    onRecordCheck({
                      id: `${Date.now()}-pdf-url`,
                      featureName: 'PDF Extracted URL Check',
                      section: 'documents',
                      outcome:
                        result.status === 'not_configured'
                          ? 'unconfigured'
                          : result.status === 'error'
                          ? 'failed'
                          : 'completed',
                      timestamp: result.checkedAt,
                      message: result.message,
                      detectorOrProvider: 'Google Safe Browsing v4 (/api/url/check)',
                      fileInfo: pdfInfo || undefined,
                      inputSummary: url,
                      reportRecord:
                        (await buildUrlCheckReportRecord({
                          url,
                          result,
                          fileInfo: pdfInfo,
                          featureName: 'PDF Extracted URL Check',
                          workspace: 'documents',
                        })) || undefined,
                    })
                  }
                />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5 text-xs text-slate-400">
                <div className="font-semibold text-slate-300">Scope &amp; Limitations</div>
                <ul className="list-disc pl-5 space-y-1">
                  {pdfResult.limitations.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <DownloadReportButton
                  filenamePrefix="deepguard-pdf-extraction"
                  label="Download PDF Extraction Report"
                  buildRecord={() =>
                    buildPdfExtractionReportRecord({
                      fileInfo: pdfInfo,
                      result: pdfResult,
                    })
                  }
                />
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
