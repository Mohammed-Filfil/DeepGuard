import {
  C2paVerificationResponse,
  EmlParseResponse,
  ImageDetectionResponse,
  PhishingAnalysisResponse,
  SentimentAnalysisResponse,
  SessionFileInfo,
  ToxicityAnalysisResponse,
  VideoDetectionResponse,
} from '../types';
import { BrandImpersonationResult } from './brandImpersonation';
import { ExtractedImageMetadata } from './exifMetadata';
import { HiddenCharInspectionResult } from './hiddenCharacters';
import { ImageQualityAssessmentResult } from './imageQuality';
import { RedactionExportSummary } from './imageRedaction';
import { PdfExtractionResult } from './pdfPhishing';
import { QrDecodeResult } from './qrDecoder';
import {
  computeTextSha256Hex,
  getSemanticCategoryLabel,
  ReportEntryRecord,
  ReportEntryStatus,
  ReportFileInputMetadata,
  ReportNonFileInputMetadata,
  ReportSemanticCategory,
} from './reportSchema';
import { TextComparisonResult } from './textComparison';
import { UrlCheckApiResponse } from './urlCheckClient';
import { UrlStructureAnalysisResult } from './urlStructure';
import { computeVideoFrameSummary, isValidFrameScore } from './videoSummary';

function toFileInput(fileInfo?: SessionFileInfo | null, fallbackName = 'uploaded-file'): ReportFileInputMetadata {
  return {
    kind: 'file',
    filename: fileInfo?.name || fallbackName,
    sizeBytes: fileInfo?.sizeBytes ?? 0,
    mimeType: fileInfo?.mimeType || 'application/octet-stream',
    originalSha256: fileInfo?.sha256 || 'Unavailable (file hash not computed)',
    dimensions: fileInfo?.dimensions,
  };
}

function makeRecord(params: {
  id: string;
  featureName: string;
  workspace: ReportEntryRecord['workspace'];
  status: ReportEntryStatus;
  semanticCategory: ReportSemanticCategory;
  analysisTimestampUtc: string;
  provider?: string;
  model?: string;
  input: ReportFileInputMetadata | ReportNonFileInputMetadata;
  summary: string;
  findings?: string[];
  evidence?: string[];
  limitations: string[];
  nonRunReasons?: string[];
}): ReportEntryRecord {
  return {
    ...params,
    semanticLabel: getSemanticCategoryLabel(params.semanticCategory),
    findings: params.findings || [],
    evidence: params.evidence || [],
  };
}

export function buildImageDetectionReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  result?: ImageDetectionResponse | null;
  errorMessage?: string | null;
}): ReportEntryRecord | null {
  const { fileInfo, result, errorMessage } = options;
  if (!result && !errorMessage) return null;

  const input = toFileInput(fileInfo, result?.details?.filename || 'image');
  const limitations = [
    'AI-generated image score is a probabilistic model estimate, not proof of authenticity or measured accuracy.',
    'Evaluates Sightengine genai synthesis cues only; does not establish provenance, factual truth, or face-swap tampering.',
  ];

  if (errorMessage || result?.status === 'error') {
    const msg = errorMessage || result?.message || 'Image AI-generation detection failed.';
    return makeRecord({
      id: `img-det-${Date.now()}`,
      featureName: 'AI-Generated Image Detection',
      workspace: 'image',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
      provider: 'Sightengine',
      model: 'genai',
      input,
      summary: msg,
      findings: [`Error: ${msg}`],
      limitations,
      nonRunReasons: [msg],
    });
  }

  if (result?.status === 'not_configured') {
    return makeRecord({
      id: `img-det-${Date.now()}`,
      featureName: 'AI-Generated Image Detection',
      workspace: 'image',
      status: 'unconfigured',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.timestamp,
      provider: result.provider,
      model: result.model,
      input,
      summary: result.message,
      findings: ['Check did not complete because the Sightengine API is not configured.'],
      limitations,
      nonRunReasons: [result.message],
    });
  }

  const score = result?.aiGeneratedScore;
  return makeRecord({
    id: `img-det-${Date.now()}`,
    featureName: 'AI-Generated Image Detection',
    workspace: 'image',
    status: 'completed',
    semanticCategory: 'model_estimate',
    analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
    provider: result?.provider || 'Sightengine',
    model: result?.model || 'genai',
    input,
    summary:
      typeof score === 'number'
        ? `Sightengine genai model returned an AI-generation estimate score of ${(score * 100).toFixed(1)}%.`
        : result?.message || 'Completed.',
    findings: [
      typeof score === 'number'
        ? `Estimated AI-generation score: ${(score * 100).toFixed(1)}% (raw score: ${score.toFixed(4)}).`
        : 'Score unavailable.',
      ...(result?.details?.detectedMimeType
        ? [`Server-validated image format: ${result.details.detectedMimeType}`]
        : []),
    ],
    evidence: result?.requestId ? [`Provider request reference: ${result.requestId}`] : [],
    limitations,
  });
}

export function buildExifMetadataReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  result: ExtractedImageMetadata;
}): ReportEntryRecord {
  const { fileInfo, result } = options;
  const input = toFileInput(fileInfo, result.fileDetails.name);
  const limitations = [
    'EXIF, XMP, IPTC, and ICC metadata can be stripped, absent, or edited by cameras and software.',
    'Missing camera metadata does not prove an image is AI-generated or manipulated.',
    'Privacy policy: Precise GPS latitude/longitude coordinates are omitted from this exported report.',
  ];

  if (result.status === 'error') {
    return makeRecord({
      id: `exif-${Date.now()}`,
      featureName: 'Metadata & EXIF Inspection',
      workspace: 'image',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.inspectedAt,
      provider: 'exifr (local browser processing)',
      input,
      summary: result.statusMessage || 'Metadata parsing failed.',
      findings: [result.statusMessage || 'Unable to parse embedded image metadata.'],
      limitations,
      nonRunReasons: [result.statusMessage || 'Metadata parsing error.'],
    });
  }

  const findings: string[] = [];
  if (result.status === 'no_metadata') {
    findings.push('No readable embedded EXIF/XMP/IPTC/ICC metadata tags were found.');
  } else if (result.status === 'unsupported_format') {
    findings.push(result.statusMessage || 'Format limitation for embedded metadata parsing.');
  } else {
    findings.push(
      `Camera: ${result.cameraDetails.manufacturer} / ${result.cameraDetails.model} (Lens: ${result.cameraDetails.lens})`
    );
    findings.push(
      `Capture Date: ${result.dates.captureDate} · Modification Date: ${result.dates.modificationDate}`
    );
    findings.push(
      `Software: ${result.software.software} · Editing Tools: ${result.software.editingTools}`
    );
    findings.push(
      `GPS Metadata Present: ${result.gps.present ? 'Yes (exact coordinates omitted for privacy)' : 'No'}`
    );
    findings.push(`Additional non-GPS metadata tags extracted: ${result.additionalMetadata.length}`);
  }

  return makeRecord({
    id: `exif-${Date.now()}`,
    featureName: 'Metadata & EXIF Inspection',
    workspace: 'image',
    status: 'completed',
    semanticCategory: 'extraction_result',
    analysisTimestampUtc: result.inspectedAt,
    provider: 'exifr (local browser processing)',
    input,
    summary:
      result.status === 'ok'
        ? 'Embedded metadata extracted locally in the browser.'
        : result.statusMessage || 'Metadata inspection completed.',
    findings,
    evidence: result.parseWarnings.length > 0 ? [`Parser warnings: ${result.parseWarnings.join('; ')}`] : [],
    limitations,
  });
}

export function buildQrReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  qrResult: QrDecodeResult;
  urlCheckResult?: UrlCheckApiResponse | null;
}): ReportEntryRecord {
  const { fileInfo, qrResult, urlCheckResult } = options;
  const input = toFileInput(fileInfo, 'image');
  const limitations = [
    'QR decoding scans image pixels locally without visiting or executing any decoded payload.',
    'Decoded text is plain extracted content and is not independently verified as safe unless explicitly checked.',
  ];

  if (qrResult.status === 'error') {
    return makeRecord({
      id: `qr-${Date.now()}`,
      featureName: 'QR Code Threat Analysis',
      workspace: 'image',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: qrResult.decodedAt,
      provider: 'jsQR (local browser processing)',
      input,
      summary: qrResult.message,
      findings: [qrResult.message],
      limitations,
      nonRunReasons: [qrResult.message],
    });
  }

  const findings: string[] = [qrResult.message];
  const evidence: string[] = [];
  if (qrResult.status === 'decoded' && qrResult.rawText) {
    evidence.push(`Decoded QR content (${qrResult.rawText.length} chars): ${qrResult.rawText.slice(0, 200)}`);
    if (qrResult.isHttpUrl && qrResult.parsedHostname) {
      findings.push(`Extracted HTTP/HTTPS target host: ${qrResult.parsedHostname}`);
    }
  }
  if (urlCheckResult) {
    findings.push(`Safe Browsing URL check status (${urlCheckResult.status}): ${urlCheckResult.message}`);
  }

  return makeRecord({
    id: `qr-${Date.now()}`,
    featureName: 'QR Code Threat Analysis',
    workspace: 'image',
    status: 'completed',
    semanticCategory: urlCheckResult ? 'threat_list_match' : 'extraction_result',
    analysisTimestampUtc: qrResult.decodedAt,
    provider: urlCheckResult
      ? 'jsQR (local) + Google Safe Browsing v4'
      : 'jsQR (local browser processing)',
    input,
    summary: qrResult.message,
    findings,
    evidence,
    limitations,
  });
}

export function buildRedactionReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  exportSummary: RedactionExportSummary;
}): ReportEntryRecord {
  const { fileInfo, exportSummary } = options;
  // Critical: keep the exact original uploaded file SHA-256; never replace it with the exported PNG's bytes.
  const input = toFileInput(fileInfo, 'original-image');
  return makeRecord({
    id: `redact-${Date.now()}`,
    featureName: 'Privacy Redaction',
    workspace: 'image',
    status: 'completed',
    semanticCategory: 'local_processing',
    analysisTimestampUtc: exportSummary.exportedAt,
    provider: 'Browser Canvas (local processing)',
    input,
    summary: `Exported flattened PNG (${exportSummary.filename}) covering ${exportSummary.regionCount} manually selected region(s) at ${exportSummary.width} × ${exportSummary.height} px.`,
    findings: [
      `Covered rectangular regions: ${exportSummary.regionCount} opaque black box(es).`,
      `Exported PNG filename: ${exportSummary.filename} (${exportSummary.sizeBytes.toLocaleString()} bytes, EXIF metadata omitted).`,
      'Original uploaded file SHA-256 above identifies the unredacted input bytes.',
    ],
    limitations: [
      'Manual redaction covers only the rectangles drawn by the user; review the exported PNG visually before sharing.',
      'Original File SHA-256 reflects the input image bytes, not the newly exported PNG bytes.',
    ],
  });
}

export function buildC2paReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  result?: C2paVerificationResponse | null;
  errorMessage?: string | null;
}): ReportEntryRecord | null {
  const { fileInfo, result, errorMessage } = options;
  if (!result && !errorMessage) return null;

  const input = toFileInput(fileInfo, 'image');
  const defaultDisclosures = [
    'Missing Content Credentials do not prove an image is AI-generated, edited, or inauthentic.',
    'Valid cryptographic Content Credentials establish manifest integrity only—not that depicted scenes or events are factually true.',
    'DeepGuard checks embedded C2PA manifests only and does not claim detection of arbitrary AI watermarks.',
    'Remote manifests, remote ingredients, and external URLs are never fetched automatically.',
  ];

  if (errorMessage) {
    return makeRecord({
      id: `c2pa-${Date.now()}`,
      featureName: 'C2PA Content Credentials Verification',
      workspace: 'image',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: new Date().toISOString(),
      provider: '@contentauth/c2pa-node',
      input,
      summary: errorMessage,
      findings: [errorMessage],
      limitations: defaultDisclosures,
      nonRunReasons: [errorMessage],
    });
  }

  if (!result) return null;

  const status: ReportEntryStatus =
    result.status === 'validation_completed' || result.status === 'no_credentials'
      ? 'completed'
      : result.status === 'validation_unavailable'
      ? 'partial'
      : 'failed';

  const findings: string[] = [
    `Verification Outcome State: ${result.status}`,
    `Cryptographic Integrity: ${result.cryptographicIntegrity} — ${result.cryptographicIntegrityNote}`,
    `Signer Trust Status: ${result.signerTrust} — ${result.signerTrustNote}`,
    `AI-Generation Declaration: ${result.aiDeclaration.summary}`,
  ];

  const evidence: string[] = [];
  if (result.activeManifest) {
    const m = result.activeManifest;
    findings.push(`Active Manifest Label: ${m.label} (Embedded: ${m.isEmbedded ? 'Yes' : 'No'})`);
    if (m.issuer || m.signerCommonName) {
      findings.push(
        `Signer / Issuer: ${m.signerCommonName || 'Unspecified'} · Issuer: ${m.issuer || 'Unspecified'}`
      );
    }
    if (m.claimGenerator) {
      findings.push(`Claim Generator: ${m.claimGenerator}`);
    }
    if (m.signingTime || m.signingAlgorithm) {
      findings.push(
        `Signature Metadata: Alg=${m.signingAlgorithm || 'Unknown'}${m.signingTime ? `, Time=${m.signingTime}` : ''}`
      );
    }
    if (m.actions.length > 0) {
      evidence.push(
        `Actions (${m.actions.length}): ${m.actions
          .map((a) => `${a.action}${a.digitalSourceType ? ` [${a.digitalSourceType}]` : ''}`)
          .join('; ')}`
      );
    }
    if (m.assertions.length > 0) {
      evidence.push(
        `Assertions (${m.assertions.length}): ${m.assertions
          .map((as) => `${as.label} (${as.summary})`)
          .join('; ')}`
      );
    }
    if (m.ingredients.length > 0) {
      evidence.push(
        `Ingredients (${m.ingredients.length}): ${m.ingredients
          .map((ing) => `${ing.title}${ing.relationship ? ` [${ing.relationship}]` : ''}`)
          .join('; ')}`
      );
    }
  }

  if (result.aiDeclaration.present && result.aiDeclaration.supportingAssertionLabel) {
    evidence.push(
      `AI Declaration Assertion (${result.aiDeclaration.supportingAssertionLabel}): ${result.aiDeclaration.supportingDetails || result.aiDeclaration.digitalSourceType || ''}`
    );
  }

  for (const f of result.validationFailures) {
    evidence.push(`Validation Failure [${f.code}]: ${f.explanation}`);
  }

  const nonRunReasons =
    result.status === 'validation_unavailable' ||
    result.status === 'unsupported_format' ||
    result.status === 'validation_failed'
      ? [result.message]
      : undefined;

  return makeRecord({
    id: `c2pa-${Date.now()}`,
    featureName: 'C2PA Content Credentials Verification',
    workspace: 'image',
    status,
    semanticCategory:
      status === 'failed' ? 'unavailable_or_error' : 'provenance_verification',
    analysisTimestampUtc: result.verifiedAt,
    provider: result.sdk,
    input,
    summary: result.message,
    findings,
    evidence,
    limitations: result.disclosures.length > 0 ? result.disclosures : defaultDisclosures,
    nonRunReasons,
  });
}

export function buildImageQualityReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  result?: ImageQualityAssessmentResult | null;
  errorMessage?: string | null;
}): ReportEntryRecord | null {
  const { fileInfo, result, errorMessage } = options;
  if (!result && !errorMessage) return null;

  const input = toFileInput(fileInfo, 'image');
  const limitations = [
    'Technical input quality indicators only; does not detect AI generation, tampering, or authenticity.',
    'Sharpness and exposure thresholds are experimental, content-dependent heuristics.',
  ];

  if (errorMessage || !result) {
    const msg = errorMessage || 'Unable to measure image quality.';
    return makeRecord({
      id: `quality-${Date.now()}`,
      featureName: 'Image Quality Assessment',
      workspace: 'image',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: new Date().toISOString(),
      provider: 'Browser Canvas (local processing)',
      input,
      summary: msg,
      findings: [msg],
      limitations,
      nonRunReasons: [msg],
    });
  }

  const findings = [
    `Decoded dimensions: ${result.originalWidth} × ${result.originalHeight} px (measured at ${result.measuredWidth} × ${result.measuredHeight} px${result.wasDownscaled ? ', downscaled' : ''}).`,
    `Sharpness (Laplacian variance): ${result.laplacianVariance.toFixed(1)}.`,
    `Mean luminance: ${result.meanLuminance.toFixed(1)} / 255 (${((result.meanLuminance / 255) * 100).toFixed(1)}%).`,
    `Clipping indicators: Near-black ${result.nearBlackPercent.toFixed(1)}%, Near-white ${result.nearWhitePercent.toFixed(1)}%.`,
    ...(result.notices.length > 0
      ? result.notices.map((n) => `Notice (${n.label}): ${n.message}`)
      : ['No experimental low-resolution, blur, or exposure clipping notices triggered.']),
  ];

  return makeRecord({
    id: `quality-${Date.now()}`,
    featureName: 'Image Quality Assessment',
    workspace: 'image',
    status: 'completed',
    semanticCategory: 'local_heuristic',
    analysisTimestampUtc: result.inspectedAt,
    provider: 'Browser Canvas (local processing)',
    input,
    summary: `${result.originalWidth}×${result.originalHeight} px · Laplacian variance ${result.laplacianVariance.toFixed(1)} · Mean luminance ${result.meanLuminance.toFixed(1)}/255.`,
    findings,
    limitations,
  });
}

export function buildVideoDetectionReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  result?: VideoDetectionResponse | null;
  errorMessage?: string | null;
}): ReportEntryRecord | null {
  const { fileInfo, result, errorMessage } = options;
  if (!result && !errorMessage) return null;

  const input = toFileInput(fileInfo, result?.videoMetadata?.filename || 'video');
  const limitations = [
    'Analyzes up to 3 sampled frames (near 10%, 50%, and 90% duration) only.',
    'Does not verify every frame, audio track authenticity, or lip synchronization.',
    'Frame scores and averages are prototype Sightengine model estimates, not validated video-level verdicts.',
  ];

  if (errorMessage && (!result || result.frames.length === 0)) {
    return makeRecord({
      id: `vid-${Date.now()}`,
      featureName: 'Video Frame Detection',
      workspace: 'video',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
      provider: 'Sightengine',
      model: 'genai',
      input,
      summary: errorMessage,
      findings: [errorMessage],
      limitations,
      nonRunReasons: [errorMessage],
    });
  }

  if (result?.status === 'not_configured') {
    return makeRecord({
      id: `vid-${Date.now()}`,
      featureName: 'Video Frame Detection',
      workspace: 'video',
      status: 'unconfigured',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.timestamp,
      provider: result.provider,
      model: result.model,
      input,
      summary: result.message,
      findings: ['Video frame analysis could not run because Sightengine credentials are not configured.'],
      limitations,
      nonRunReasons: [result.message],
    });
  }

  if (!result) return null;

  const summary = computeVideoFrameSummary(result.frames);
  const nonRunReasons: string[] = [];
  const findings: string[] = [];
  const evidence: string[] = [];

  if (summary.meanScore !== null && summary.averageLabel) {
    findings.push(
      `${summary.averageLabel}: ${(summary.meanScore * 100).toFixed(1)}% across ${summary.successfulCount} analyzed frame(s).`
    );
    if (summary.isComplete && summary.interpretation) {
      findings.push(`Prototype interpretation: ${summary.interpretation}`);
    }
  } else {
    findings.push('No sampled frames completed analysis; no aggregate score is reported.');
  }

  findings.push(
    `Sampled frame counts — Completed: ${summary.successfulCount}, Failed: ${summary.failedCount}, Skipped: ${summary.skippedCount}.`
  );

  for (const frame of result.frames) {
    if (frame.status === 'completed' && isValidFrameScore(frame.aiGeneratedScore)) {
      evidence.push(
        `Frame ${frame.frameNumber} (~${frame.targetPercent}% at ${frame.timestampSeconds.toFixed(2)}s): AI-generation estimate ${(frame.aiGeneratedScore * 100).toFixed(1)}%`
      );
    } else {
      const reason = frame.message || `Frame ${frame.frameNumber} ${frame.status}.`;
      evidence.push(
        `Frame ${frame.frameNumber} (~${frame.targetPercent}% at ${frame.timestampSeconds.toFixed(2)}s) [${frame.status.toUpperCase()}]: ${reason}`
      );
      nonRunReasons.push(`Frame ${frame.frameNumber} (${frame.status}): ${reason}`);
    }
  }

  const entryStatus: ReportEntryStatus =
    errorMessage || result.status === 'error'
      ? 'failed'
      : result.status === 'partial' || summary.isPartial
      ? 'partial'
      : 'completed';

  return makeRecord({
    id: `vid-${Date.now()}`,
    featureName: 'Video Frame Detection',
    workspace: 'video',
    status: entryStatus,
    semanticCategory:
      entryStatus === 'failed' && summary.successfulCount === 0
        ? 'unavailable_or_error'
        : 'sampled_frame_aggregate',
    analysisTimestampUtc: result.timestamp,
    provider: result.provider,
    model: result.model,
    input,
    summary: errorMessage || result.message,
    findings,
    evidence,
    limitations,
    nonRunReasons: nonRunReasons.length > 0 ? nonRunReasons : undefined,
  });
}

export async function buildSentimentReportRecord(options: {
  submittedTextLength: number;
  submittedText?: string;
  result?: SentimentAnalysisResponse | null;
  errorMessage?: string | null;
}): Promise<ReportEntryRecord | null> {
  const { submittedTextLength, submittedText, result, errorMessage } = options;
  if (!result && !errorMessage) return null;

  const inputSha256 = submittedText ? await computeTextSha256Hex(submittedText) : undefined;
  const input: ReportNonFileInputMetadata = {
    kind: 'text',
    summaryLabel: 'Submitted English text excerpt (full text omitted by default)',
    charCount: submittedTextLength,
    inputSha256,
  };
  const limitations = [
    'Sentiment classification is an AI model estimate on English text up to 5,000 characters.',
    'Full submitted text body is omitted from this report for privacy.',
  ];

  if (errorMessage || result?.status === 'error') {
    const msg = errorMessage || result?.message || 'Sentiment analysis failed.';
    return makeRecord({
      id: `sent-${Date.now()}`,
      featureName: 'Sentiment Analysis',
      workspace: 'text',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
      provider: result?.provider || 'Groq',
      model: result?.model,
      input,
      summary: msg,
      findings: [msg],
      limitations,
      nonRunReasons: [msg],
    });
  }

  if (result?.status === 'not_configured') {
    return makeRecord({
      id: `sent-${Date.now()}`,
      featureName: 'Sentiment Analysis',
      workspace: 'text',
      status: 'unconfigured',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.timestamp,
      provider: result.provider,
      model: result.model,
      input,
      summary: result.message,
      findings: [result.message],
      limitations,
      nonRunReasons: [result.message],
    });
  }

  if (result?.status === 'unsupported_language') {
    return makeRecord({
      id: `sent-${Date.now()}`,
      featureName: 'Sentiment Analysis',
      workspace: 'text',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.timestamp,
      provider: result.provider,
      model: result.model,
      input,
      summary: result.message,
      findings: [result.message],
      limitations,
      nonRunReasons: [result.message],
    });
  }

  return makeRecord({
    id: `sent-${Date.now()}`,
    featureName: 'Sentiment Analysis',
    workspace: 'text',
    status: 'completed',
    semanticCategory: 'model_estimate',
    analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
    provider: result?.provider || 'Groq',
    model: result?.model,
    input,
    summary: `Sentiment assessment: ${result?.sentiment || 'Unavailable'}.${result?.explanation ? ` ${result.explanation}` : ''}`,
    findings: [
      `Predicted sentiment label: ${result?.sentiment || 'Unavailable'}`,
      ...(result?.explanation ? [`Model explanation: ${result.explanation}`] : []),
    ],
    limitations,
  });
}

export async function buildToxicityReportRecord(options: {
  submittedTextLength: number;
  submittedText?: string;
  result?: ToxicityAnalysisResponse | null;
  errorMessage?: string | null;
}): Promise<ReportEntryRecord | null> {
  const { submittedTextLength, submittedText, result, errorMessage } = options;
  if (!result && !errorMessage) return null;

  const inputSha256 = submittedText ? await computeTextSha256Hex(submittedText) : undefined;
  const input: ReportNonFileInputMetadata = {
    kind: 'text',
    summaryLabel: 'Submitted English text excerpt (full text omitted; only quoted findings included)',
    charCount: submittedTextLength,
    inputSha256,
  };
  const limitations = [
    'Toxic language detection is an AI model assessment considering context, negation, and quotation.',
    'Full submitted text body is omitted from this report; only verbatim evidence quotes from findings are shown.',
  ];

  if (errorMessage || result?.status === 'error' || result?.status === 'unsupported_language') {
    const msg = errorMessage || result?.message || 'Toxic language analysis failed.';
    return makeRecord({
      id: `tox-${Date.now()}`,
      featureName: 'Toxic Language Detection',
      workspace: 'text',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
      provider: result?.provider || 'Groq',
      model: result?.model,
      input,
      summary: msg,
      findings: [msg],
      limitations,
      nonRunReasons: [msg],
    });
  }

  if (result?.status === 'not_configured') {
    return makeRecord({
      id: `tox-${Date.now()}`,
      featureName: 'Toxic Language Detection',
      workspace: 'text',
      status: 'unconfigured',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.timestamp,
      provider: result.provider,
      model: result.model,
      input,
      summary: result.message,
      findings: [result.message],
      limitations,
      nonRunReasons: [result.message],
    });
  }

  return makeRecord({
    id: `tox-${Date.now()}`,
    featureName: 'Toxic Language Detection',
    workspace: 'text',
    status: 'completed',
    semanticCategory: 'model_estimate',
    analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
    provider: result?.provider || 'Groq',
    model: result?.model,
    input,
    summary: `Assessment: ${result?.assessment || 'uncertain'} · Severity: ${result?.severity || 'Uncertain'}.${result?.explanation ? ` ${result.explanation}` : ''}`,
    findings: [
      `Assessment: ${result?.assessment} (Severity: ${result?.severity})`,
      ...(result?.findings.map((f) => `[${f.category}] ${f.explanation}`) || []),
    ],
    evidence: result?.findings.map((f) => `[${f.category}] Quote: "${f.quote}"`) || [],
    limitations,
  });
}

export async function buildPhishingReportRecord(options: {
  featureName: string;
  workspace: ReportEntryRecord['workspace'];
  fileInfo?: SessionFileInfo | null;
  submittedTextLength: number;
  submittedText?: string;
  result?: PhishingAnalysisResponse | null;
  errorMessage?: string | null;
}): Promise<ReportEntryRecord | null> {
  const {
    featureName,
    workspace,
    fileInfo,
    submittedTextLength,
    submittedText,
    result,
    errorMessage,
  } = options;
  if (!result && !errorMessage) return null;

  const input: ReportFileInputMetadata | ReportNonFileInputMetadata = fileInfo
    ? toFileInput(fileInfo, fileInfo.name)
    : {
        kind: 'text',
        summaryLabel: 'Submitted English text excerpt (full text omitted by default)',
        charCount: submittedTextLength,
        inputSha256: submittedText ? await computeTextSha256Hex(submittedText) : undefined,
      };

  const limitations = [
    'Phishing assessment is a model-based indicator review, not a definitive fraud or authenticity verdict.',
    'Absence of detected phishing indicators does not guarantee that a message, email, screenshot, or PDF is safe.',
    'Full submitted text is omitted from this report by default; only short verbatim finding quotes are included.',
  ];

  if (errorMessage || result?.status === 'error' || result?.status === 'unsupported_language') {
    const msg = errorMessage || result?.message || 'Phishing text analysis failed.';
    return makeRecord({
      id: `phish-${Date.now()}`,
      featureName,
      workspace,
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
      provider: result?.provider || 'Groq',
      model: result?.model,
      input,
      summary: msg,
      findings: [msg],
      limitations,
      nonRunReasons: [msg],
    });
  }

  if (result?.status === 'not_configured') {
    return makeRecord({
      id: `phish-${Date.now()}`,
      featureName,
      workspace,
      status: 'unconfigured',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.timestamp,
      provider: result.provider,
      model: result.model,
      input,
      summary: result.message,
      findings: [result.message],
      limitations,
      nonRunReasons: [result.message],
    });
  }

  return makeRecord({
    id: `phish-${Date.now()}`,
    featureName,
    workspace,
    status: 'completed',
    semanticCategory: 'model_estimate',
    analysisTimestampUtc: result?.timestamp || new Date().toISOString(),
    provider: result?.provider || 'Groq',
    model: result?.model,
    input,
    summary: `Phishing indicator assessment: ${result?.assessment}.${result?.explanation ? ` ${result.explanation}` : ''}`,
    findings: [
      `Assessment: ${result?.assessment}`,
      ...(result?.findings.map((f) => `[${f.category}] ${f.explanation}`) || []),
    ],
    evidence: result?.findings.map((f) => `[${f.category}] Quote: "${f.quote}"`) || [],
    limitations,
  });
}

export function buildTextComparisonReportRecord(
  result: TextComparisonResult
): ReportEntryRecord {
  const evidence =
    result.status === 'identical'
      ? []
      : result.parts
          .filter((p) => p.added || p.removed)
          .slice(0, 12)
          .map((p) => `${p.added ? '[ADDED]' : '[REMOVED]'} "${p.value.slice(0, 120)}"`);

  return makeRecord({
    id: `cmp-${Date.now()}`,
    featureName: 'Text Comparison',
    workspace: 'text',
    status: 'completed',
    semanticCategory: 'local_heuristic',
    analysisTimestampUtc: result.comparedAt,
    provider: 'Local Word-Level Diff (In-Browser)',
    input: {
      kind: 'text',
      summaryLabel: `Original (${result.originalLength.toLocaleString()} chars) vs. Modified (${result.modifiedLength.toLocaleString()} chars); full texts omitted`,
      charCount: result.originalLength + result.modifiedLength,
    },
    summary: result.message,
    findings: [
      result.status === 'identical'
        ? 'The texts are identical.'
        : `Detected ${result.addedSegments} added segment(s) and ${result.removedSegments} removed segment(s).`,
    ],
    evidence,
    limitations: [
      'Local lexical diff highlights surface edits only; textual differences do not establish fraud or manipulation.',
      'Full original and modified text bodies are omitted by default.',
    ],
  });
}

export async function buildHiddenCharsReportRecord(
  result: HiddenCharInspectionResult,
  submittedText?: string
): Promise<ReportEntryRecord> {
  const inputSha256 = submittedText ? await computeTextSha256Hex(submittedText) : undefined;
  return makeRecord({
    id: `hid-${Date.now()}`,
    featureName: 'Hidden Character Inspection',
    workspace: 'text',
    status: 'completed',
    semanticCategory: 'local_heuristic',
    analysisTimestampUtc: result.inspectedAt,
    provider: 'Local Unicode Inspector (In-Browser)',
    input: {
      kind: 'text',
      summaryLabel: `${result.totalCodePoints.toLocaleString()} Unicode code point(s) inspected (full text omitted)`,
      charCount: result.totalCodePoints,
      inputSha256,
    },
    summary:
      result.totalDetected === 0
        ? 'No tracked invisible formatting or bidirectional control characters were detected.'
        : `Detected ${result.totalDetected} hidden or bidirectional control character(s) across ${result.findings.length} code point(s).`,
    findings:
      result.findings.length > 0
        ? result.findings.map(
            (f) => `${f.hex} (${f.name}, ${f.category}): ${f.count} occurrence(s)`
          )
        : ['Zero tracked invisible or bidirectional control code points detected.'],
    evidence: result.findings.map(
      (f) =>
        `${f.hex} at index/position(s): ${f.positions.slice(0, 8).join(', ')}${f.positions.length > 8 ? '...' : ''}`
    ),
    limitations: [
      'Inspects specific invisible formatting and bidirectional control characters; presence can occur benignly from copy-paste or localization.',
    ],
  });
}

export async function buildUrlCheckReportRecord(options: {
  url: string;
  result?: UrlCheckApiResponse | null;
  errorMessage?: string | null;
  fileInfo?: SessionFileInfo | null;
  featureName?: string;
  workspace?: ReportEntryRecord['workspace'];
}): Promise<ReportEntryRecord | null> {
  const {
    url,
    result,
    errorMessage,
    fileInfo,
    featureName = 'Malicious URL Checking',
    workspace = 'url',
  } = options;
  if (!result && !errorMessage) return null;

  let hostnameSummary = url;
  try {
    hostnameSummary = new URL(url).hostname || url;
  } catch {
    hostnameSummary = url;
  }

  const input: ReportFileInputMetadata | ReportNonFileInputMetadata = fileInfo
    ? toFileInput(fileInfo, fileInfo.name)
    : {
        kind: 'url',
        summaryLabel: `${hostnameSummary} (URL hash computed separately)`,
        charCount: url.length,
        inputSha256: await computeTextSha256Hex(url),
      };

  const limitations = [
    'Google Safe Browsing checks known threat lists only without visiting the target webpage.',
    'A "no_match" result does not guarantee that a URL is safe or free from phishing or malware.',
  ];

  if (errorMessage || result?.status === 'error') {
    const msg = errorMessage || result?.message || 'Safe Browsing URL check failed.';
    return makeRecord({
      id: `url-${Date.now()}`,
      featureName,
      workspace,
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result?.checkedAt || new Date().toISOString(),
      provider: result?.provider || 'Google Safe Browsing v4',
      input,
      summary: msg,
      findings: [msg],
      limitations,
      nonRunReasons: [msg],
    });
  }

  if (result?.status === 'not_configured') {
    return makeRecord({
      id: `url-${Date.now()}`,
      featureName,
      workspace,
      status: 'unconfigured',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.checkedAt,
      provider: result.provider || 'Google Safe Browsing v4',
      input,
      summary: result.message,
      findings: [result.message],
      limitations,
      nonRunReasons: [result.message],
    });
  }

  return makeRecord({
    id: `url-${Date.now()}`,
    featureName,
    workspace,
    status: 'completed',
    semanticCategory: 'threat_list_match',
    analysisTimestampUtc: result?.checkedAt || new Date().toISOString(),
    provider: result?.provider || 'Google Safe Browsing v4',
    input,
    summary: result?.message || 'URL check completed.',
    findings: [
      `Threat-list lookup status: ${result?.status}`,
      ...(result?.matches.map(
        (m) => `Match: ${m.threatType} (Platform: ${m.platformType}, Entry: ${m.threatEntryType})`
      ) || []),
    ],
    evidence: [`Checked URL: ${url}`],
    limitations,
  });
}

export async function buildUrlStructureReportRecord(
  rawUrl: string,
  result: UrlStructureAnalysisResult
): Promise<ReportEntryRecord> {
  return makeRecord({
    id: `url-struct-${Date.now()}`,
    featureName: 'Suspicious URL Structure Analysis',
    workspace: 'url',
    status: 'completed',
    semanticCategory: 'local_heuristic',
    analysisTimestampUtc: result.inspectedAt,
    provider: 'Local URL Structure Analyzer (URL API + tldts)',
    input: {
      kind: 'url',
      summaryLabel: `${result.asciiHostname} (registrable domain: ${result.registrableDomain || 'N/A'})`,
      charCount: result.rawUrlLength,
      inputSha256: await computeTextSha256Hex(rawUrl.trim()),
    },
    summary:
      result.triggeredCount === 0
        ? 'No monitored structural indicators triggered.'
        : `${result.triggeredCount} structural indicator(s) triggered for review.`,
    findings: result.rules.map(
      (r) => `[${r.triggered ? 'TRIGGERED' : 'CLEAR'}] ${r.label}: ${r.observed} — ${r.explanation}`
    ),
    evidence: [
      `ASCII Hostname: ${result.asciiHostname}`,
      `Unicode Hostname: ${result.unicodeHostname}`,
      `Registrable Domain: ${result.registrableDomain || 'Unavailable'}`,
    ],
    limitations: [
      'Inspects URL syntax locally without visiting the link, resolving DNS, or following redirects.',
      'Triggered structural rules are indicators for review, not proof of phishing or malicious intent.',
    ],
  });
}

export function buildBrandCheckReportRecord(
  result: BrandImpersonationResult
): ReportEntryRecord {
  return makeRecord({
    id: `brand-${Date.now()}`,
    featureName: 'Brand Impersonation Check',
    workspace: 'url',
    status: 'completed',
    semanticCategory: 'local_heuristic',
    analysisTimestampUtc: result.checkedAt,
    provider: 'Local Domain Comparison (tldts + Levenshtein)',
    input: {
      kind: 'domain_comparison',
      summaryLabel: `Candidate ${result.candidate.asciiHostname} vs. Official ${result.official.asciiHostname}`,
    },
    summary: `${result.relationshipLabel}: ${result.relationshipSummary}`,
    findings: [
      `Domain Relationship: ${result.relationshipLabel}`,
      `Primary Label Edit Distance: ${result.editDistance.primaryLabelDistance ?? 'N/A'}`,
      `Registrable Domain Edit Distance: ${result.editDistance.registrableDistance ?? 'N/A'}`,
      `Brand text in unrelated host/path: ${result.brandTextInUnrelatedLocation.detected ? 'Indicator Found' : 'None found'} (${result.brandTextInUnrelatedLocation.note})`,
    ],
    evidence: [
      `Candidate ASCII/Unicode: ${result.candidate.asciiHostname} / ${result.candidate.unicodeHostname}`,
      `Official ASCII/Unicode: ${result.official.asciiHostname} / ${result.official.unicodeHostname}`,
    ],
    limitations: [
      'Compares candidate URL against a user-supplied official domain locally without network requests.',
      'Does not perform full Unicode homoglyph/confusable mapping beyond ASCII edit distance and Punycode decoding.',
    ],
  });
}

export function buildEmlParseReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  result?: EmlParseResponse | null;
  errorMessage?: string | null;
}): ReportEntryRecord | null {
  const { fileInfo, result, errorMessage } = options;
  if (!result && !errorMessage) return null;

  const input = toFileInput(fileInfo, result?.filename || 'email.eml');
  const limitations =
    result?.limitations && result.limitations.length > 0
      ? result.limitations
      : [
          'HTML parts were not executed or rendered; SPF/DKIM/DMARC authentication is not verified.',
          'Full email body text is omitted from this report by default.',
        ];

  if (errorMessage || !result || result.status === 'error') {
    const msg = errorMessage || result?.message || 'Unable to parse .eml file.';
    return makeRecord({
      id: `eml-${Date.now()}`,
      featureName: 'Email File Analysis (.eml)',
      workspace: 'documents',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result?.parsedAt || new Date().toISOString(),
      provider: 'mailparser (/api/documents/eml/parse)',
      input,
      summary: msg,
      findings: [msg],
      limitations,
      nonRunReasons: [msg],
    });
  }

  return makeRecord({
    id: `eml-${Date.now()}`,
    featureName: 'Email File Analysis (.eml)',
    workspace: 'documents',
    status: 'completed',
    semanticCategory: 'extraction_result',
    analysisTimestampUtc: result.parsedAt,
    provider: 'mailparser (/api/documents/eml/parse)',
    input,
    summary: `Parsed headers, ${result.links.length} extracted link(s), and ${result.attachments.length} attachment metadata item(s). ${result.domainComparison.summary}`,
    findings: [
      `From Header: ${result.headers.from || 'Not present'}`,
      `Reply-To Header: ${result.headers.replyTo || 'Not present'}`,
      `Subject: ${result.headers.subject || 'Not present'}`,
      `Header Domain Observation (${result.domainComparison.status}): ${result.domainComparison.summary}`,
      `Body extraction source: ${result.body.source} (${result.body.charCount.toLocaleString()} chars; body omitted from PDF)`,
      `Attachments listed as metadata only: ${result.attachments.length}`,
    ],
    evidence: result.links.slice(0, 10).map(
      (l) => `${l.url}${l.labelHostMismatch ? ' [Display label host mismatch]' : ''}`
    ),
    limitations,
  });
}

export function buildPdfExtractionReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  result: PdfExtractionResult;
}): ReportEntryRecord {
  const { fileInfo, result } = options;
  const input = toFileInput(fileInfo, 'document.pdf');
  const limitations =
    result.limitations.length > 0
      ? result.limitations
      : [
          'Extracts selectable text and URI annotations locally via PDF.js without executing scripts.',
          'Full extracted PDF text is omitted from this report by default.',
        ];

  if (result.status === 'error') {
    return makeRecord({
      id: `pdf-${Date.now()}`,
      featureName: 'PDF Phishing Analysis',
      workspace: 'documents',
      status: 'failed',
      semanticCategory: 'unavailable_or_error',
      analysisTimestampUtc: result.extractedAt,
      provider: 'PDF.js (local browser extraction)',
      input,
      summary: result.message,
      findings: [result.message],
      limitations,
      nonRunReasons: [result.message],
    });
  }

  const partialReasons: string[] = [];
  if (result.pagesTruncated) {
    partialReasons.push(
      `PDF extraction scanned only the first ${result.pagesScanned} of ${result.totalPages} pages.`
    );
  }
  if (result.textTruncated) {
    partialReasons.push(
      `Extracted PDF text was truncated at ${result.charCount.toLocaleString()} characters.`
    );
  }

  return makeRecord({
    id: `pdf-${Date.now()}`,
    featureName: 'PDF Phishing Analysis',
    workspace: 'documents',
    status: result.pagesTruncated || result.textTruncated ? 'partial' : 'completed',
    semanticCategory: 'extraction_result',
    analysisTimestampUtc: result.extractedAt,
    provider: 'PDF.js (local browser extraction)',
    input,
    summary: result.message,
    findings: [
      `Pages scanned: ${result.pagesScanned} of ${result.totalPages}${result.pagesTruncated ? ' (capped)' : ''}`,
      `Extracted text characters: ${result.charCount.toLocaleString()}${result.textTruncated ? ' (capped)' : ''} (text omitted from PDF)`,
      `Extracted unique HTTP/HTTPS links: ${result.totalLinksFound}`,
    ],
    evidence: result.links.slice(0, 10).map((l) => `${l.url} (${l.source})`),
    limitations,
    nonRunReasons: partialReasons.length > 0 ? partialReasons : undefined,
  });
}

export function buildOcrExtractionReportRecord(options: {
  fileInfo?: SessionFileInfo | null;
  workspace: 'image' | 'documents';
  status: 'ok' | 'empty' | 'error';
  message: string;
  extractedAt: string;
  charCount: number;
}): ReportEntryRecord {
  const { fileInfo, workspace, status, message, extractedAt, charCount } = options;
  return makeRecord({
    id: `ocr-${Date.now()}`,
    featureName: 'Screenshot OCR Extraction',
    workspace,
    status: status === 'error' ? 'failed' : 'completed',
    semanticCategory: status === 'error' ? 'unavailable_or_error' : 'extraction_result',
    analysisTimestampUtc: extractedAt,
    provider: 'Tesseract.js (local browser English OCR)',
    input: toFileInput(fileInfo, 'screenshot'),
    summary: message,
    findings: [
      status === 'ok'
        ? `Extracted ${charCount.toLocaleString()} characters of text locally (full OCR text omitted from PDF).`
        : message,
    ],
    limitations: [
      'OCR accuracy depends on screenshot resolution, contrast, and font clarity.',
      'Full extracted OCR text is omitted from this report by default.',
    ],
    nonRunReasons: status === 'error' ? [message] : undefined,
  });
}
