import React, { useEffect, useRef, useState } from 'react';
import {
  Smile,
  MessageSquareWarning,
  EyeOff,
  Trash2,
  Cpu,
  AlertCircle,
  Loader2,
  BookOpen,
  AlertTriangle,
  Info,
  ThumbsUp,
  ThumbsDown,
  MinusCircle,
  Scale,
  GitCompareArrows,
  ArrowLeftRight,
  CheckCircle2,
  Plus,
  Minus,
  ShieldAlert,
  ShieldCheck,
  HelpCircle,
} from 'lucide-react';
import {
  PhishingAnalysisResponse,
  SentimentAnalysisResponse,
  SentimentLabel,
  SessionCheckEntry,
  TextToolId,
  ToxicityAnalysisResponse,
  ToxicityAssessment,
  ToxicitySeverity,
} from '../types';
import {
  compareTextsLocally,
  MAX_COMPARISON_LENGTH,
  TextComparisonResult,
} from '../utils/textComparison';
import {
  HiddenCharInspectionResult,
  inspectHiddenCharacters,
  MAX_HIDDEN_CHAR_TEXT_LENGTH,
} from '../utils/hiddenCharacters';
import { buildHighlightedTextSegments } from '../utils/toxicityHighlight';
import {
  analyzePhishingText,
  MAX_PHISHING_TEXT_LENGTH,
} from '../utils/phishingClient';
import { PhishingResultPanel } from './shared/PhishingResultPanel';
import { StatusBadge } from './shared/StatusBadge';
import { WorkspaceHeader } from './shared/WorkspaceHeader';
import { DownloadReportButton } from './shared/DownloadReportButton';
import {
  buildHiddenCharsReportRecord,
  buildPhishingReportRecord,
  buildSentimentReportRecord,
  buildTextComparisonReportRecord,
  buildToxicityReportRecord,
} from '../utils/reportBuilders';

const MAX_TEXT_LENGTH = 10000;
const MAX_SENTIMENT_LENGTH = 5000;
const MAX_TOXICITY_LENGTH = 5000;

const SAMPLE_TEXTS = {
  phishingSample: `URGENT SECURITY ALERT: We have detected suspicious unauthorized sign-in attempts on your primary university academic account from an unfamiliar IP address. Your access privileges will be suspended within 24 hours unless you verify your security credentials immediately. Click the secure verification portal below to confirm your password: http://university-portal-auth-verification-check.com/login?token=urgent`,
  benignSample: `Reminder: The Computer Science capstone milestone review is scheduled for Thursday at 2:00 PM in Room 304. Please bring your architecture notes and be ready to walk through input validation checks.`,
};

interface TextAnalysisProps {
  activeTool: TextToolId;
  onToolChange: (tool: TextToolId) => void;
  onBackHome: () => void;
  onRecordCheck: (entry: SessionCheckEntry) => void;
}

export const TextAnalysis: React.FC<TextAnalysisProps> = ({
  activeTool,
  onToolChange,
  onBackHome,
  onRecordCheck,
}) => {
  const [text, setText] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  // Separate preserved results for each text tool
  const [isSentimentLoading, setIsSentimentLoading] = useState<boolean>(false);
  const [sentimentResult, setSentimentResult] = useState<SentimentAnalysisResponse | null>(null);
  const [sentimentError, setSentimentError] = useState<string | null>(null);

  const [isPhishingLoading, setIsPhishingLoading] = useState<boolean>(false);
  const [phishingResult, setPhishingResult] = useState<PhishingAnalysisResponse | null>(null);
  const [phishingAnalyzedText, setPhishingAnalyzedText] = useState<string>('');
  const [phishingError, setPhishingError] = useState<string | null>(null);

  const [hiddenCharResult, setHiddenCharResult] = useState<HiddenCharInspectionResult | null>(null);
  const [hiddenCharError, setHiddenCharError] = useState<string | null>(null);

  const [modifiedText, setModifiedText] = useState<string>('');
  const [comparisonResult, setComparisonResult] = useState<TextComparisonResult | null>(null);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  const [isToxicityLoading, setIsToxicityLoading] = useState<boolean>(false);
  const [toxicityResult, setToxicityResult] = useState<ToxicityAnalysisResponse | null>(null);
  const [toxicityAnalyzedText, setToxicityAnalyzedText] = useState<string>('');
  const [toxicityError, setToxicityError] = useState<string | null>(null);

  const textSessionIdRef = useRef<number>(0);
  const sentimentRequestIdRef = useRef<number>(0);
  const toxicityRequestIdRef = useRef<number>(0);
  const phishingRequestIdRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      textSessionIdRef.current += 1;
      sentimentRequestIdRef.current += 1;
      toxicityRequestIdRef.current += 1;
      phishingRequestIdRef.current += 1;
    };
  }, []);

  const charCount = text.length;
  const modifiedCharCount = modifiedText.length;
  const activeMaxLength =
    activeTool === 'sentiment'
      ? MAX_SENTIMENT_LENGTH
      : activeTool === 'toxicity'
      ? MAX_TOXICITY_LENGTH
      : activeTool === 'phishing-text'
      ? MAX_PHISHING_TEXT_LENGTH
      : activeTool === 'comparison'
      ? MAX_COMPARISON_LENGTH
      : MAX_TEXT_LENGTH;
  const isOverLimit = charCount > activeMaxLength;
  const isModifiedOverLimit = modifiedCharCount > MAX_COMPARISON_LENGTH;

  const tools: { id: TextToolId; label: string; icon: React.ReactNode }[] = [
    {
      id: 'sentiment',
      label: 'Sentiment Analysis',
      icon: <Smile className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'toxicity',
      label: 'Toxic Language Detection',
      icon: <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'comparison',
      label: 'Text Comparison',
      icon: <GitCompareArrows className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'phishing-text',
      label: 'Phishing Text Analysis',
      icon: <MessageSquareWarning className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'hidden-chars',
      label: 'Hidden Character Inspection',
      icon: <EyeOff className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  ];

  const clearResults = () => {
    textSessionIdRef.current += 1;
    sentimentRequestIdRef.current += 1;
    toxicityRequestIdRef.current += 1;
    phishingRequestIdRef.current += 1;
    setIsSentimentLoading(false);
    setSentimentResult(null);
    setSentimentError(null);
    setIsToxicityLoading(false);
    setToxicityResult(null);
    setToxicityAnalyzedText('');
    setToxicityError(null);
    setIsPhishingLoading(false);
    setPhishingResult(null);
    setPhishingAnalyzedText('');
    setPhishingError(null);
    setHiddenCharResult(null);
    setHiddenCharError(null);
    setComparisonResult(null);
    setComparisonError(null);
  };

  const handleTextChange = (nextText: string) => {
    setText(nextText);
    if (validationError) setValidationError(null);
    clearResults();
  };

  const handleClearText = () => {
    setText('');
    setValidationError(null);
    clearResults();
  };

  const handleModifiedTextChange = (nextText: string) => {
    setModifiedText(nextText);
    setComparisonResult(null);
    setComparisonError(null);
  };

  const handleSwapTexts = () => {
    const previousOriginal = text;
    const previousModified = modifiedText;
    setText(previousModified);
    setModifiedText(previousOriginal);
    setValidationError(null);
    clearResults();
  };

  const handleClearComparison = () => {
    setText('');
    setModifiedText('');
    setValidationError(null);
    clearResults();
  };

  const validateTextNotEmptyAndWithinLimit = (maxLen: number = MAX_TEXT_LENGTH): string | null => {
    const trimmed = text.trim();
    if (!trimmed) {
      setValidationError('Please enter or paste text in the input area above.');
      return null;
    }
    if (text.length > maxLen) {
      setValidationError(
        `Text exceeds the maximum length of ${maxLen.toLocaleString()} characters.`
      );
      return null;
    }
    setValidationError(null);
    return trimmed;
  };

  const handleAnalyzeSentiment = async () => {
    if (isSentimentLoading) return;
    const trimmed = validateTextNotEmptyAndWithinLimit(MAX_SENTIMENT_LENGTH);
    if (!trimmed) return;

    const activeSessionId = textSessionIdRef.current;
    const activeRequestId = ++sentimentRequestIdRef.current;

    setIsSentimentLoading(true);
    setSentimentResult(null);
    setSentimentError(null);

    try {
      const response = await fetch('/api/text/sentiment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const textPreview = await response.text();
        throw new Error(
          `Server returned unexpected response (status ${response.status}): ${textPreview.slice(0, 120)}...`
        );
      }

      const data = (await response.json()) as Partial<SentimentAnalysisResponse>;

      if (
        textSessionIdRef.current !== activeSessionId ||
        sentimentRequestIdRef.current !== activeRequestId
      ) {
        return;
      }

      const normalized: SentimentAnalysisResponse = {
        status: data.status || 'error',
        analysisType: 'sentiment',
        provider: 'Groq',
        model: data.model || 'openai/gpt-oss-20b',
        isEnglish: data.isEnglish,
        sentiment: data.sentiment ?? null,
        explanation: data.explanation,
        message: data.message || `Server responded with status code ${response.status}.`,
        disclaimer: data.disclaimer,
        errorCode: data.errorCode,
        timestamp: data.timestamp || new Date().toISOString(),
      };

      if (normalized.status === 'not_configured') {
        setSentimentResult(normalized);
        onRecordCheck({
          id: `${Date.now()}-sentiment-unconfigured`,
          featureName: 'Sentiment Analysis',
          section: 'text',
          outcome: 'unconfigured',
          timestamp: normalized.timestamp,
          message: normalized.message,
          detectorOrProvider: `Groq (${normalized.model})`,
          inputSummary: `${trimmed.length.toLocaleString()} characters`,
          reportRecord:
            (await buildSentimentReportRecord({
              submittedTextLength: trimmed.length,
              submittedText: text,
              result: normalized,
            })) || undefined,
        });
        return;
      }

      if (normalized.status === 'unsupported_language') {
        setSentimentResult(normalized);
        onRecordCheck({
          id: `${Date.now()}-sentiment-lang`,
          featureName: 'Sentiment Analysis',
          section: 'text',
          outcome: 'failed',
          timestamp: normalized.timestamp,
          message: normalized.message,
          detectorOrProvider: `Groq (${normalized.model})`,
          inputSummary: `${trimmed.length.toLocaleString()} characters`,
          reportRecord:
            (await buildSentimentReportRecord({
              submittedTextLength: trimmed.length,
              submittedText: text,
              result: normalized,
            })) || undefined,
        });
        return;
      }

      if (!response.ok || normalized.status === 'error' || !normalized.sentiment) {
        const errMsg = normalized.message;
        setSentimentError(errMsg);
        onRecordCheck({
          id: `${Date.now()}-sentiment-err`,
          featureName: 'Sentiment Analysis',
          section: 'text',
          outcome: 'failed',
          timestamp: normalized.timestamp,
          message: errMsg,
          detectorOrProvider: `Groq (${normalized.model})`,
          inputSummary: `${trimmed.length.toLocaleString()} characters`,
          reportRecord:
            (await buildSentimentReportRecord({
              submittedTextLength: trimmed.length,
              submittedText: text,
              result: normalized,
              errorMessage: errMsg,
            })) || undefined,
        });
        return;
      }

      setSentimentResult(normalized);
      onRecordCheck({
        id: `${Date.now()}-sentiment`,
        featureName: 'Sentiment Analysis',
        section: 'text',
        outcome: 'completed',
        timestamp: normalized.timestamp,
        message: `Sentiment: ${normalized.sentiment}`,
        detectorOrProvider: `Groq (${normalized.model})`,
        inputSummary: `${trimmed.length.toLocaleString()} characters`,
        reportRecord:
          (await buildSentimentReportRecord({
            submittedTextLength: trimmed.length,
            submittedText: text,
            result: normalized,
          })) || undefined,
      });
    } catch (err: unknown) {
      if (
        textSessionIdRef.current !== activeSessionId ||
        sentimentRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error communicating with sentiment analyzer.';
      setSentimentError(msg);
      onRecordCheck({
        id: `${Date.now()}-sentiment-fail`,
        featureName: 'Sentiment Analysis',
        section: 'text',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Groq (/api/text/sentiment)',
        inputSummary: `${trimmed.length.toLocaleString()} characters`,
        reportRecord:
          (await buildSentimentReportRecord({
            submittedTextLength: trimmed.length,
            submittedText: text,
            errorMessage: msg,
          })) || undefined,
      });
    } finally {
      if (
        textSessionIdRef.current === activeSessionId &&
        sentimentRequestIdRef.current === activeRequestId
      ) {
        setIsSentimentLoading(false);
      }
    }
  };

  const handleAnalyzePhishing = async () => {
    if (isPhishingLoading) return;
    const trimmed = validateTextNotEmptyAndWithinLimit(MAX_PHISHING_TEXT_LENGTH);
    if (!trimmed) return;

    const activeSessionId = textSessionIdRef.current;
    const activeRequestId = ++phishingRequestIdRef.current;
    const submittedSnapshot = trimmed;

    setIsPhishingLoading(true);
    setPhishingResult(null);
    setPhishingAnalyzedText('');
    setPhishingError(null);

    try {
      const { ok, data } = await analyzePhishingText(text);

      if (
        textSessionIdRef.current !== activeSessionId ||
        phishingRequestIdRef.current !== activeRequestId
      ) {
        return;
      }

      if (data.status === 'not_configured') {
        setPhishingResult(data);
        onRecordCheck({
          id: `${Date.now()}-phish-unconfigured`,
          featureName: 'Phishing Text Analysis',
          section: 'text',
          outcome: 'unconfigured',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'Phishing Text Analysis',
              workspace: 'text',
              submittedTextLength: submittedSnapshot.length,
              submittedText: text,
              result: data,
            })) || undefined,
        });
        return;
      }

      if (data.status === 'unsupported_language') {
        setPhishingResult(data);
        onRecordCheck({
          id: `${Date.now()}-phish-lang`,
          featureName: 'Phishing Text Analysis',
          section: 'text',
          outcome: 'failed',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'Phishing Text Analysis',
              workspace: 'text',
              submittedTextLength: submittedSnapshot.length,
              submittedText: text,
              result: data,
            })) || undefined,
        });
        return;
      }

      if (!ok || data.status === 'error' || !data.assessment) {
        setPhishingError(data.message);
        onRecordCheck({
          id: `${Date.now()}-phish-err`,
          featureName: 'Phishing Text Analysis',
          section: 'text',
          outcome: 'failed',
          timestamp: data.timestamp,
          message: data.message,
          detectorOrProvider: `Groq (${data.model})`,
          inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
          reportRecord:
            (await buildPhishingReportRecord({
              featureName: 'Phishing Text Analysis',
              workspace: 'text',
              submittedTextLength: submittedSnapshot.length,
              submittedText: text,
              result: data,
              errorMessage: data.message,
            })) || undefined,
        });
        return;
      }

      setPhishingResult(data);
      setPhishingAnalyzedText(submittedSnapshot);
      onRecordCheck({
        id: `${Date.now()}-phish`,
        featureName: 'Phishing Text Analysis',
        section: 'text',
        outcome: 'completed',
        timestamp: data.timestamp,
        message: `Assessment: ${data.assessment} (${data.findings.length} finding(s))`,
        detectorOrProvider: `Groq (${data.model})`,
        inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
        reportRecord:
          (await buildPhishingReportRecord({
            featureName: 'Phishing Text Analysis',
            workspace: 'text',
            submittedTextLength: submittedSnapshot.length,
            submittedText: text,
            result: data,
          })) || undefined,
      });
    } catch (err: unknown) {
      if (
        textSessionIdRef.current !== activeSessionId ||
        phishingRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error communicating with phishing analyzer.';
      setPhishingError(msg);
      onRecordCheck({
        id: `${Date.now()}-phish-fail`,
        featureName: 'Phishing Text Analysis',
        section: 'text',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Groq (/api/analyze/text/phishing)',
        inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
        reportRecord:
          (await buildPhishingReportRecord({
            featureName: 'Phishing Text Analysis',
            workspace: 'text',
            submittedTextLength: submittedSnapshot.length,
            submittedText: text,
            errorMessage: msg,
          })) || undefined,
      });
    } finally {
      if (
        textSessionIdRef.current === activeSessionId &&
        phishingRequestIdRef.current === activeRequestId
      ) {
        setIsPhishingLoading(false);
      }
    }
  };

  const handleInspectHiddenChars = async () => {
    setValidationError(null);
    const outcome = inspectHiddenCharacters(text, MAX_HIDDEN_CHAR_TEXT_LENGTH);
    if (outcome.status === 'error') {
      setHiddenCharResult(null);
      setHiddenCharError(outcome.message);
      return;
    }

    setHiddenCharError(null);
    setHiddenCharResult(outcome);
    onRecordCheck({
      id: `${Date.now()}-hidden-chars`,
      featureName: 'Hidden Character Inspection',
      section: 'text',
      outcome: 'completed',
      timestamp: outcome.inspectedAt,
      message:
        outcome.totalDetected === 0
          ? 'No tracked invisible or bidirectional control characters detected.'
          : `Detected ${outcome.totalDetected} hidden/control character(s) across ${outcome.findings.length} distinct code point(s).`,
      detectorOrProvider: 'Local Unicode Inspector (In-Browser)',
      inputSummary: `${outcome.totalCodePoints.toLocaleString()} code points`,
      reportRecord: await buildHiddenCharsReportRecord(outcome, text),
    });
  };

  const handleCompareTexts = () => {
    setValidationError(null);
    const outcome = compareTextsLocally(text, modifiedText, MAX_COMPARISON_LENGTH);
    if (outcome.status === 'error') {
      setComparisonResult(null);
      setComparisonError(outcome.message);
      return;
    }

    setComparisonError(null);
    setComparisonResult(outcome);
    onRecordCheck({
      id: `${Date.now()}-comparison`,
      featureName: 'Text Comparison',
      section: 'text',
      outcome: 'completed',
      timestamp: outcome.comparedAt,
      message:
        outcome.status === 'identical'
          ? 'The texts are identical.'
          : `${outcome.addedSegments} added, ${outcome.removedSegments} removed segment(s).`,
      detectorOrProvider: 'Local Word-Level Diff (In-Browser)',
      inputSummary: `${outcome.originalLength.toLocaleString()} vs ${outcome.modifiedLength.toLocaleString()} characters`,
      reportRecord: buildTextComparisonReportRecord(outcome),
    });
  };

  const handleAnalyzeToxicity = async () => {
    if (isToxicityLoading) return;
    const trimmed = validateTextNotEmptyAndWithinLimit(MAX_TOXICITY_LENGTH);
    if (!trimmed) return;

    const activeSessionId = textSessionIdRef.current;
    const activeRequestId = ++toxicityRequestIdRef.current;
    const submittedSnapshot = trimmed;

    setIsToxicityLoading(true);
    setToxicityResult(null);
    setToxicityAnalyzedText('');
    setToxicityError(null);

    try {
      const response = await fetch('/api/text/toxicity', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const textPreview = await response.text();
        throw new Error(
          `Server returned unexpected response (status ${response.status}): ${textPreview.slice(0, 120)}...`
        );
      }

      const data = (await response.json()) as Partial<ToxicityAnalysisResponse>;

      if (
        textSessionIdRef.current !== activeSessionId ||
        toxicityRequestIdRef.current !== activeRequestId
      ) {
        return;
      }

      const normalized: ToxicityAnalysisResponse = {
        status: data.status || 'error',
        analysisType: 'toxicity',
        provider: 'Groq',
        model: data.model || 'openai/gpt-oss-20b',
        isEnglish: data.isEnglish,
        assessment: data.assessment ?? null,
        severity: data.severity ?? null,
        explanation: data.explanation,
        findings: Array.isArray(data.findings) ? data.findings : [],
        message: data.message || `Server responded with status code ${response.status}.`,
        disclaimer: data.disclaimer,
        errorCode: data.errorCode,
        timestamp: data.timestamp || new Date().toISOString(),
      };

      if (normalized.status === 'not_configured') {
        setToxicityResult(normalized);
        onRecordCheck({
          id: `${Date.now()}-toxicity-unconfigured`,
          featureName: 'Toxic Language Detection',
          section: 'text',
          outcome: 'unconfigured',
          timestamp: normalized.timestamp,
          message: normalized.message,
          detectorOrProvider: `Groq (${normalized.model})`,
          inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
          reportRecord:
            (await buildToxicityReportRecord({
              submittedTextLength: submittedSnapshot.length,
              submittedText: text,
              result: normalized,
            })) || undefined,
        });
        return;
      }

      if (normalized.status === 'unsupported_language') {
        setToxicityResult(normalized);
        onRecordCheck({
          id: `${Date.now()}-toxicity-lang`,
          featureName: 'Toxic Language Detection',
          section: 'text',
          outcome: 'failed',
          timestamp: normalized.timestamp,
          message: normalized.message,
          detectorOrProvider: `Groq (${normalized.model})`,
          inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
          reportRecord:
            (await buildToxicityReportRecord({
              submittedTextLength: submittedSnapshot.length,
              submittedText: text,
              result: normalized,
            })) || undefined,
        });
        return;
      }

      if (
        !response.ok ||
        normalized.status === 'error' ||
        !normalized.assessment ||
        !normalized.severity
      ) {
        const errMsg = normalized.message;
        setToxicityError(errMsg);
        onRecordCheck({
          id: `${Date.now()}-toxicity-err`,
          featureName: 'Toxic Language Detection',
          section: 'text',
          outcome: 'failed',
          timestamp: normalized.timestamp,
          message: errMsg,
          detectorOrProvider: `Groq (${normalized.model})`,
          inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
          reportRecord:
            (await buildToxicityReportRecord({
              submittedTextLength: submittedSnapshot.length,
              submittedText: text,
              result: normalized,
              errorMessage: errMsg,
            })) || undefined,
        });
        return;
      }

      setToxicityResult(normalized);
      setToxicityAnalyzedText(submittedSnapshot);
      onRecordCheck({
        id: `${Date.now()}-toxicity`,
        featureName: 'Toxic Language Detection',
        section: 'text',
        outcome: 'completed',
        timestamp: normalized.timestamp,
        message: `Assessment: ${normalized.assessment} · Severity: ${normalized.severity}`,
        detectorOrProvider: `Groq (${normalized.model})`,
        inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
        reportRecord:
          (await buildToxicityReportRecord({
            submittedTextLength: submittedSnapshot.length,
            submittedText: text,
            result: normalized,
          })) || undefined,
      });
    } catch (err: unknown) {
      if (
        textSessionIdRef.current !== activeSessionId ||
        toxicityRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error communicating with toxicity analyzer.';
      setToxicityError(msg);
      onRecordCheck({
        id: `${Date.now()}-toxicity-fail`,
        featureName: 'Toxic Language Detection',
        section: 'text',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Groq (/api/text/toxicity)',
        inputSummary: `${submittedSnapshot.length.toLocaleString()} characters`,
        reportRecord:
          (await buildToxicityReportRecord({
            submittedTextLength: submittedSnapshot.length,
            submittedText: text,
            errorMessage: msg,
          })) || undefined,
      });
    } finally {
      if (
        textSessionIdRef.current === activeSessionId &&
        toxicityRequestIdRef.current === activeRequestId
      ) {
        setIsToxicityLoading(false);
      }
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 py-2">
      {/* 1. Title & Back to Home */}
      <WorkspaceHeader
        title="Text Analysis"
        subtitle="Enter text once and switch between sentiment, toxic language, comparison, phishing, and hidden-character inspection tools."
        onBackHome={onBackHome}
      />

      {/* 2. Shared Text Input Area */}
      <section aria-label="Shared text input" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Load sample:</span>
            <button
              type="button"
              onClick={() => handleTextChange(SAMPLE_TEXTS.phishingSample)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Phishing Email Sample</span>
            </button>
            <button
              type="button"
              onClick={() => handleTextChange(SAMPLE_TEXTS.benignSample)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Campus Notice Sample</span>
            </button>
          </div>

          {text && (
            <button
              type="button"
              onClick={handleClearText}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-red-400 border border-slate-800 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <label htmlFor="shared-text-input" className="block text-xs font-medium text-slate-300">
              {activeTool === 'comparison' ? 'Original Text' : 'Text Input'}
            </label>
            {(activeTool === 'sentiment' ||
              activeTool === 'toxicity' ||
              activeTool === 'phishing-text') && (
              <span className="text-xs font-medium text-teal-300">
                English text only
              </span>
            )}
            {activeTool === 'comparison' && (
              <span className="text-xs font-medium text-teal-300">
                Original baseline for comparison
              </span>
            )}
          </div>
          <textarea
            id="shared-text-input"
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder={
              activeTool === 'comparison'
                ? 'Type or paste the original text to compare (optional if testing a complete addition)...'
                : 'Type or paste text to analyze (messages, emails, notices, or Unicode snippets)...'
            }
            rows={6}
            className={`w-full rounded-xl bg-slate-950/90 border p-4 text-sm text-slate-100 placeholder-slate-500 focus-visible:outline-none focus-visible:ring-2 transition-colors resize-y min-h-[150px] ${
              isOverLimit
                ? 'border-red-500/80 focus-visible:ring-red-400'
                : 'border-slate-700/80 focus-visible:border-teal-400 focus-visible:ring-teal-400/40'
            }`}
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <span className={isOverLimit ? 'text-red-400 font-semibold' : 'text-slate-400'}>
              {charCount.toLocaleString()} / {activeMaxLength.toLocaleString()} characters
            </span>
            {activeTool === 'sentiment' && (
              <span className="font-sans text-slate-400">
                English text only · up to {MAX_SENTIMENT_LENGTH.toLocaleString()} characters
              </span>
            )}
            {activeTool === 'toxicity' && (
              <span className="font-sans text-slate-400">
                English text only · up to {MAX_TOXICITY_LENGTH.toLocaleString()} characters
              </span>
            )}
            {activeTool === 'phishing-text' && (
              <span className="font-sans text-slate-400">
                English text only · up to {MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters
              </span>
            )}
            {activeTool === 'comparison' && (
              <span className="font-sans text-slate-400">
                Up to {MAX_COMPARISON_LENGTH.toLocaleString()} characters per text area
              </span>
            )}
          </div>
        </div>

        {validationError && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-950/20 p-3.5 text-xs text-red-200 flex items-center gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" aria-hidden="true" />
            <span>{validationError}</span>
          </div>
        )}
      </section>

      {/* 3. Compact Tool Selector */}
      <div
        role="tablist"
        aria-label="Text analysis tools"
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
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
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

      {/* 4 & 5. Selected Tool Action & Results */}
      {activeTool === 'sentiment' && (
        <section
          role="tabpanel"
          aria-label="Sentiment Analysis"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Sentiment Analysis</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                English text only (up to 5,000 characters). Evaluates expressed tone rather than factual truth or phishing risk.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              English text only. Clicking &quot;Analyze Sentiment&quot; sends the submitted text to Groq via the DeepGuard backend for tone classification.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={handleAnalyzeSentiment}
              disabled={isSentimentLoading || charCount > MAX_SENTIMENT_LENGTH || !text.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isSentimentLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing Sentiment...</span>
                </>
              ) : (
                <>
                  <Smile className="w-4 h-4" aria-hidden="true" />
                  <span>Analyze Sentiment</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {!sentimentResult && !sentimentError && !isSentimentLoading && (
              <p className="text-xs text-slate-400">
                Click &quot;Analyze Sentiment&quot; to evaluate expressed English tone.
              </p>
            )}

            {sentimentError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Sentiment analysis failed</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{sentimentError}</p>
                </div>
              </div>
            )}

            {sentimentResult?.status === 'not_configured' && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
              >
                <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Not configured</p>
                  <p className="text-xs text-amber-200/90 mt-0.5">{sentimentResult.message}</p>
                </div>
              </div>
            )}

            {sentimentResult?.status === 'unsupported_language' && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{sentimentResult.message}</p>
                  <p className="text-xs text-amber-200/85 mt-0.5">
                    Sentiment classification is limited to predominantly English text.
                  </p>
                </div>
              </div>
            )}

            {sentimentResult?.status === 'completed' &&
              sentimentResult.sentiment &&
              (() => {
                const styleMap: Record<
                  SentimentLabel,
                  {
                    container: string;
                    badge: string;
                    icon: React.ReactNode;
                    label: string;
                  }
                > = {
                  Positive: {
                    container: 'border-emerald-500/40 bg-emerald-950/20',
                    badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
                    icon: <ThumbsUp className="w-4 h-4 text-emerald-300" aria-hidden="true" />,
                    label: 'Positive',
                  },
                  Negative: {
                    container: 'border-red-500/40 bg-red-950/20',
                    badge: 'border-red-500/40 bg-red-500/15 text-red-200',
                    icon: <ThumbsDown className="w-4 h-4 text-red-300" aria-hidden="true" />,
                    label: 'Negative',
                  },
                  Neutral: {
                    container: 'border-sky-500/35 bg-slate-900/80',
                    badge: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
                    icon: <MinusCircle className="w-4 h-4 text-sky-300" aria-hidden="true" />,
                    label: 'Neutral',
                  },
                  Mixed: {
                    container: 'border-amber-500/40 bg-amber-950/20',
                    badge: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
                    icon: <Scale className="w-4 h-4 text-amber-300" aria-hidden="true" />,
                    label: 'Mixed',
                  },
                };

                const style = styleMap[sentimentResult.sentiment];

                return (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`rounded-xl border p-5 space-y-4 ${style.container}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
                      <div className="space-y-1">
                        <span className="text-[11px] uppercase tracking-wide text-slate-400 block">
                          Detected Sentiment
                        </span>
                        <div
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-bold ${style.badge}`}
                        >
                          {style.icon}
                          <span>{style.label}</span>
                        </div>
                      </div>
                    </div>

                    {sentimentResult.explanation && (
                      <div className="space-y-1">
                        <h3 className="text-xs font-semibold text-slate-300">Explanation</h3>
                        <p className="text-sm text-slate-100 leading-relaxed">
                          {sentimentResult.explanation}
                        </p>
                      </div>
                    )}

                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-800/80">
                      <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                        <dt className="text-slate-400">Provider</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {sentimentResult.provider}
                        </dd>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                        <dt className="text-slate-400">Model</dt>
                        <dd className="font-mono text-teal-300 mt-0.5">
                          {sentimentResult.model}
                        </dd>
                      </div>
                    </dl>

                    <p className="text-xs text-slate-400 pt-1">
                      Sentiment is an estimate of the tone expressed in the text. It does not determine whether the content is true or safe.
                    </p>
                  </div>
                );
              })()}

            {(sentimentResult || sentimentError) && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-sentiment-analysis"
                  buildRecord={() =>
                    buildSentimentReportRecord({
                      submittedTextLength: text.trim().length,
                      submittedText: text,
                      result: sentimentResult,
                      errorMessage: sentimentError,
                    })
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}

      {activeTool === 'toxicity' && (
        <section
          role="tabpanel"
          aria-label="Toxic Language Detection"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Toxic Language Detection</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                English text only (up to 5,000 characters). Evaluates insults, harassment, threats, hate speech, and abusive profanity in context.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              English text only. Clicking &quot;Analyze Toxicity&quot; sends the submitted text to Groq via the DeepGuard backend for context-aware toxic language evaluation.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={handleAnalyzeToxicity}
              disabled={isToxicityLoading || charCount > MAX_TOXICITY_LENGTH || !text.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isToxicityLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing Toxicity...</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                  <span>Analyze Toxicity</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {!toxicityResult && !toxicityError && !isToxicityLoading && (
              <p className="text-xs text-slate-400">
                Click &quot;Analyze Toxicity&quot; to inspect English text for toxic language while accounting for negation, quotation, and criticism.
              </p>
            )}

            {toxicityError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Toxic language analysis failed</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{toxicityError}</p>
                </div>
              </div>
            )}

            {toxicityResult?.status === 'not_configured' && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
              >
                <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Not configured</p>
                  <p className="text-xs text-amber-200/90 mt-0.5">{toxicityResult.message}</p>
                </div>
              </div>
            )}

            {toxicityResult?.status === 'unsupported_language' && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{toxicityResult.message}</p>
                  <p className="text-xs text-amber-200/85 mt-0.5">
                    Toxic language detection is limited to predominantly English text.
                  </p>
                </div>
              </div>
            )}

            {toxicityResult?.status === 'completed' &&
              toxicityResult.assessment &&
              toxicityResult.severity &&
              (() => {
                const assessmentStyles: Record<
                  ToxicityAssessment,
                  {
                    container: string;
                    badge: string;
                    icon: React.ReactNode;
                    label: string;
                  }
                > = {
                  detected: {
                    container: 'border-red-500/40 bg-red-950/20',
                    badge: 'border-red-500/40 bg-red-500/15 text-red-200',
                    icon: <ShieldAlert className="w-4 h-4 text-red-300" aria-hidden="true" />,
                    label: 'Detected',
                  },
                  not_detected: {
                    container: 'border-emerald-500/40 bg-emerald-950/20',
                    badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
                    icon: <ShieldCheck className="w-4 h-4 text-emerald-300" aria-hidden="true" />,
                    label: 'Not Detected',
                  },
                  uncertain: {
                    container: 'border-amber-500/40 bg-amber-950/20',
                    badge: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
                    icon: <HelpCircle className="w-4 h-4 text-amber-300" aria-hidden="true" />,
                    label: 'Uncertain',
                  },
                };

                const severityBadgeMap: Record<ToxicitySeverity, string> = {
                  None: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
                  Low: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
                  Moderate: 'border-orange-500/40 bg-orange-500/15 text-orange-200',
                  High: 'border-red-500/40 bg-red-500/15 text-red-200',
                  Uncertain: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
                };

                const style = assessmentStyles[toxicityResult.assessment];
                const severityBadge = severityBadgeMap[toxicityResult.severity];
                const segments = buildHighlightedTextSegments(
                  toxicityAnalyzedText,
                  toxicityResult.findings
                );

                return (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`rounded-xl border p-5 space-y-5 ${style.container}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-800/80">
                      <div className="space-y-1">
                        <span className="text-[11px] uppercase tracking-wide text-slate-400 block">
                          Assessment
                        </span>
                        <div
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-bold ${style.badge}`}
                        >
                          {style.icon}
                          <span>{style.label}</span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[11px] uppercase tracking-wide text-slate-400 block">
                          Severity
                        </span>
                        <div
                          className={`inline-flex items-center px-3 py-1.5 rounded-lg border text-sm font-semibold ${severityBadge}`}
                        >
                          <span>{toxicityResult.severity}</span>
                        </div>
                      </div>
                    </div>

                    {toxicityResult.explanation && (
                      <div className="space-y-1">
                        <h3 className="text-xs font-semibold text-slate-300">Explanation</h3>
                        <p className="text-sm text-slate-100 leading-relaxed">
                          {toxicityResult.explanation}
                        </p>
                      </div>
                    )}

                    {/* Highlighted Text & Findings */}
                    {toxicityResult.findings.length > 0 ? (
                      <div className="space-y-4">
                        {segments.length > 0 && (
                          <div className="space-y-1.5">
                            <h3 className="text-xs font-semibold text-slate-300">
                              Submitted Text with Highlighted Quotes
                            </h3>
                            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-sm text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                              {segments.map((seg, idx) =>
                                seg.highlighted ? (
                                  <mark
                                    key={idx}
                                    className="bg-red-500/25 text-red-100 ring-1 ring-red-400/50 rounded-sm px-0.5"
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
                            Findings ({toxicityResult.findings.length})
                          </h3>
                          <div className="space-y-3">
                            {toxicityResult.findings.map((finding, idx) => (
                              <div
                                key={`${finding.category}-${idx}`}
                                className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-red-500/15 text-red-200 border border-red-500/30">
                                    {finding.category}
                                  </span>
                                </div>
                                <blockquote className="rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs font-mono text-slate-100 whitespace-pre-wrap break-words">
                                  {finding.quote}
                                </blockquote>
                                <p className="text-xs text-slate-300 leading-relaxed">
                                  {finding.explanation}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-300">
                        No toxic language findings reported.
                      </div>
                    )}

                    <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-800/80">
                      <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                        <dt className="text-slate-400">Provider</dt>
                        <dd className="font-mono text-slate-100 mt-0.5">
                          {toxicityResult.provider}
                        </dd>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                        <dt className="text-slate-400">Model</dt>
                        <dd className="font-mono text-teal-300 mt-0.5 break-all">
                          {toxicityResult.model}
                        </dd>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                        <dt className="text-slate-400">Analyzed At</dt>
                        <dd className="font-mono tabular-nums text-slate-200 mt-0.5">
                          {new Date(toxicityResult.timestamp).toLocaleString()}
                        </dd>
                      </div>
                    </dl>

                    <p className="text-xs text-slate-300 pt-1">
                      Automated assessment may misinterpret context. Review the highlighted findings.
                    </p>
                  </div>
                );
              })()}

            {(toxicityResult || toxicityError) && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-toxic-language"
                  buildRecord={() =>
                    buildToxicityReportRecord({
                      submittedTextLength: (toxicityAnalyzedText || text.trim()).length,
                      submittedText: text,
                      result: toxicityResult,
                      errorMessage: toxicityError,
                    })
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}

      {activeTool === 'comparison' && (
        <section
          role="tabpanel"
          aria-label="Text Comparison"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Text Comparison</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Compares Original Text (above) against Modified Text locally in your browser. Preserves whitespace, punctuation, and line breaks.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 whitespace-nowrap shrink-0">
              <GitCompareArrows className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Local (In-Browser)</span>
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="modified-text-input" className="block text-xs font-medium text-slate-300">
                Modified Text
              </label>
              {modifiedText && (
                <button
                  type="button"
                  onClick={() => handleModifiedTextChange('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-red-400 border border-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                  <span>Clear Modified</span>
                </button>
              )}
            </div>

            <textarea
              id="modified-text-input"
              value={modifiedText}
              onChange={(e) => handleModifiedTextChange(e.target.value)}
              placeholder="Type or paste the modified text to compare against Original Text above (optional if testing a complete deletion)..."
              rows={6}
              className={`w-full rounded-xl bg-slate-950/90 border p-4 text-sm text-slate-100 placeholder-slate-500 focus-visible:outline-none focus-visible:ring-2 transition-colors resize-y min-h-[150px] ${
                isModifiedOverLimit
                  ? 'border-red-500/80 focus-visible:ring-red-400'
                  : 'border-slate-700/80 focus-visible:border-teal-400 focus-visible:ring-teal-400/40'
              }`}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
              <span className={isModifiedOverLimit ? 'text-red-400 font-semibold' : 'text-slate-400'}>
                {modifiedCharCount.toLocaleString()} / {MAX_COMPARISON_LENGTH.toLocaleString()} characters
              </span>
              <span className="font-sans text-slate-400">
                Empty input on one side is allowed to view full additions or deletions
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleCompareTexts}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              <GitCompareArrows className="w-4 h-4" aria-hidden="true" />
              <span>Compare Texts</span>
            </button>

            <button
              type="button"
              onClick={handleSwapTexts}
              disabled={!text && !modifiedText}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
              <span>Swap Texts</span>
            </button>

            {(text || modifiedText) && (
              <button
                type="button"
                onClick={handleClearComparison}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-red-300 border border-slate-800 font-medium text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>Clear Both</span>
              </button>
            )}
          </div>

          <div className="space-y-4 pt-4 border-t border-slate-800/80">
            {/* Legend */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span className="font-medium text-slate-400">Legend:</span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 font-medium">
                <Plus className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                <span>Added</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-500/20 text-red-200 border border-red-500/40 font-medium">
                <Minus className="w-3.5 h-3.5 text-red-300" aria-hidden="true" />
                <span className="line-through decoration-red-400">Removed</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 text-slate-300 border border-slate-700 font-medium">
                <span>Unchanged</span>
              </span>
            </div>

            {comparisonError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Unable to compare texts</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{comparisonError}</p>
                </div>
              </div>
            )}

            {!comparisonResult && !comparisonError && (
              <p className="text-xs text-slate-400">
                Enter text in Original Text and/or Modified Text, then click &quot;Compare Texts&quot; to inspect literal word, punctuation, and line-break differences.
              </p>
            )}

            {comparisonResult?.status === 'identical' && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-4 space-y-2"
              >
                <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                  <span>The texts are identical.</span>
                </div>
                <p className="text-xs text-slate-300 font-mono tabular-nums">
                  {comparisonResult.originalLength.toLocaleString()} characters matched exactly.
                </p>
              </div>
            )}

            {comparisonResult?.status === 'different' && (
              <div role="status" aria-live="polite" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 font-mono tabular-nums">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-emerald-300 font-medium">
                      Added segments: {comparisonResult.addedSegments}
                    </span>
                    <span className="text-red-300 font-medium">
                      Removed segments: {comparisonResult.removedSegments}
                    </span>
                  </div>
                  <span className="text-slate-400">
                    Original: {comparisonResult.originalLength.toLocaleString()} chars · Modified:{' '}
                    {comparisonResult.modifiedLength.toLocaleString()} chars
                  </span>
                </div>

                <div
                  aria-label="Comparison diff output"
                  className="rounded-xl border border-slate-800 bg-slate-950/90 p-4 text-sm leading-relaxed text-slate-100 whitespace-pre-wrap break-words font-sans"
                >
                  {comparisonResult.parts.map((part, idx) => {
                    if (part.added) {
                      return (
                        <ins
                          key={idx}
                          className="bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40 rounded-sm no-underline"
                        >
                          <span className="sr-only">Added: </span>
                          {part.value}
                        </ins>
                      );
                    }
                    if (part.removed) {
                      return (
                        <del
                          key={idx}
                          className="bg-red-500/20 text-red-200 ring-1 ring-red-500/40 rounded-sm line-through decoration-red-400"
                        >
                          <span className="sr-only">Removed: </span>
                          {part.value}
                        </del>
                      );
                    }
                    return <span key={idx}>{part.value}</span>;
                  })}
                </div>
              </div>
            )}

            {comparisonResult && (
              <div className="pt-1">
                <DownloadReportButton
                  filenamePrefix="deepguard-text-comparison"
                  buildRecord={() => buildTextComparisonReportRecord(comparisonResult)}
                />
              </div>
            )}

            <p className="text-xs text-slate-400">
              Shows literal word, punctuation, whitespace, and line-break differences only. Differences do not establish plagiarism, AI generation, fraud, or factual accuracy.
            </p>
          </div>
        </section>
      )}

      {activeTool === 'phishing-text' && (
        <section role="tabpanel" aria-label="Phishing Text Analysis" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Phishing Text Analysis</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                English text only (up to 5,000 characters). Evaluates urgency, impersonation, credential requests, payment requests, and surrounding context.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              English text only. Clicking &quot;Analyze Text&quot; sends the submitted text to Groq via the DeepGuard backend for indicator review.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={handleAnalyzePhishing}
              disabled={isPhishingLoading || charCount > MAX_PHISHING_TEXT_LENGTH || !text.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isPhishingLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing Text...</span>
                </>
              ) : (
                <>
                  <Cpu className="w-4 h-4" aria-hidden="true" />
                  <span>Analyze Text</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            <PhishingResultPanel
              result={phishingResult}
              error={phishingError}
              submittedText={phishingAnalyzedText}
            />

            {(phishingResult || phishingError) && (
              <div className="pt-1">
                <DownloadReportButton
                  filenamePrefix="deepguard-phishing-text"
                  buildRecord={() =>
                    buildPhishingReportRecord({
                      featureName: 'Phishing Text Analysis',
                      workspace: 'text',
                      submittedTextLength: (phishingAnalyzedText || text.trim()).length,
                      submittedText: text,
                      result: phishingResult,
                      errorMessage: phishingError,
                    })
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}

      {activeTool === 'hidden-chars' && (
        <section role="tabpanel" aria-label="Hidden Character Inspection" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Hidden Character Inspection</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Runs locally in your browser on up to 10,000 characters. Inspects zero-width, non-breaking, soft-hyphen, and bidirectional control code points without altering your original text.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Invisible formatting and bidirectional control characters (such as ZWNJ, ZWJ, Arabic Letter Mark, or directional marks) have legitimate uses in multilingual typography and do not prove malicious intent.
            </p>
          </div>

          <div>
            <button
              type="button"
              onClick={handleInspectHiddenChars}
              disabled={isOverLimit}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              <EyeOff className="w-4 h-4" aria-hidden="true" />
              <span>Inspect Characters</span>
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {hiddenCharError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Unable to inspect characters</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{hiddenCharError}</p>
                </div>
              </div>
            )}

            {!hiddenCharResult && !hiddenCharError && (
              <p className="text-xs text-slate-400">
                Click &quot;Inspect Characters&quot; to scan for U+200B, U+200C, U+200D, U+2060, U+FEFF, U+00AD, U+00A0, U+061C, U+200E, U+200F, U+202A–U+202E, and U+2066–U+2069.
              </p>
            )}

            {hiddenCharResult && (
              <div role="status" aria-live="polite" className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                    <div className="text-slate-400">Detected Hidden / Control Chars</div>
                    <div className="text-base font-bold font-mono tabular-nums text-white">
                      {hiddenCharResult.totalDetected.toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                    <div className="text-slate-400">Distinct Code Points Found</div>
                    <div className="text-base font-bold font-mono tabular-nums text-teal-300">
                      {hiddenCharResult.findings.length.toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/60 space-y-1">
                    <div className="text-slate-400">Unicode Code Points Scanned</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-200">
                      {hiddenCharResult.totalCodePoints.toLocaleString()}
                    </div>
                  </div>
                </div>

                {hiddenCharResult.totalDetected === 0 ? (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4 text-xs sm:text-sm text-emerald-100 flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                    <span>
                      None of the monitored invisible or bidirectional control characters (U+200B–U+200F, U+202A–U+202E, U+2060, U+2066–U+2069, U+00AD, U+00A0, U+061C, U+FEFF) were found.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Safe plain-text preview with visible token replacements and isolated LTR rendering */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-slate-300">
                          Safe Preview (Bidirectional &amp; Invisible Controls Replaced by Labels)
                        </h3>
                        <span className="text-[11px] text-slate-400">
                          Original input above remains unchanged
                        </span>
                      </div>
                      <div
                        dir="ltr"
                        aria-label="Safe plain-text character preview"
                        className="rounded-xl border border-slate-800 bg-slate-950/90 p-4 text-sm text-slate-100 whitespace-pre-wrap break-words leading-relaxed font-mono [unicode-bidi:isolate]"
                      >
                        {hiddenCharResult.previewTokens.map((token, idx) =>
                          token.kind === 'control' ? (
                            <span
                              key={`${token.hex}-${token.position}-${idx}`}
                              dir="ltr"
                              title={`${token.name} at code-point position ${token.position}`}
                              className="inline-flex items-center mx-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40 text-xs font-mono [unicode-bidi:isolate]"
                            >
                              [{token.hex} {token.shortLabel}]
                            </span>
                          ) : (
                            <span key={`txt-${idx}`} className="[unicode-bidi:isolate]">
                              {token.value}
                            </span>
                          )
                        )}
                      </div>
                    </div>

                    {/* Findings Table */}
                    <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-800 bg-slate-900/70 text-slate-300">
                          <tr>
                            <th className="py-2.5 px-4 font-semibold">Code Point</th>
                            <th className="py-2.5 px-4 font-semibold">Character Name</th>
                            <th className="py-2.5 px-4 font-semibold">Count</th>
                            <th className="py-2.5 px-4 font-semibold">1-Based Code-Point Positions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 text-slate-200">
                          {hiddenCharResult.findings.map((finding) => (
                            <tr key={finding.hex} className="hover:bg-slate-900/40">
                              <td className="py-2.5 px-4 font-mono text-amber-300 whitespace-nowrap">
                                {finding.hex}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="font-medium text-slate-100">{finding.name}</div>
                                <div className="text-[11px] text-slate-400">{finding.category}</div>
                              </td>
                              <td className="py-2.5 px-4 font-mono tabular-nums text-slate-100">
                                {finding.count.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 font-mono tabular-nums text-slate-300 break-all">
                                {finding.positions.join(', ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {hiddenCharResult && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-hidden-characters"
                  buildRecord={() =>
                    buildHiddenCharsReportRecord(hiddenCharResult, text)
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
