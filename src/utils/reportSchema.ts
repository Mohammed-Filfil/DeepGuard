export type ReportSemanticCategory =
  | 'model_estimate'
  | 'sampled_frame_aggregate'
  | 'local_heuristic'
  | 'extraction_result'
  | 'threat_list_match'
  | 'provenance_verification'
  | 'local_processing'
  | 'unavailable_or_error';

export type ReportEntryStatus =
  | 'completed'
  | 'partial'
  | 'failed'
  | 'unconfigured'
  | 'skipped';

export interface ReportFileInputMetadata {
  kind: 'file';
  filename: string;
  sizeBytes: number;
  mimeType: string;
  /** SHA-256 hex digest of the exact original uploaded file bytes. Never substitute modified/derived output hashes. */
  originalSha256: string;
  dimensions?: { width: number; height: number };
}

export interface ReportNonFileInputMetadata {
  kind: 'text' | 'url' | 'domain_comparison';
  /** Concise non-secret label (e.g. hostname or character count). Full submitted text is omitted by default. */
  summaryLabel: string;
  charCount?: number;
  /** Separately computed SHA-256 of the submitted text/URL string (explicitly distinct from a file hash). */
  inputSha256?: string;
}

export interface ReportEntryRecord {
  id: string;
  featureName: string;
  workspace: 'image' | 'video' | 'text' | 'url' | 'documents';
  status: ReportEntryStatus;
  semanticCategory: ReportSemanticCategory;
  semanticLabel: string;
  analysisTimestampUtc: string;
  provider?: string;
  model?: string;
  input: ReportFileInputMetadata | ReportNonFileInputMetadata;
  summary: string;
  findings: string[];
  evidence: string[];
  limitations: string[];
  nonRunReasons?: string[];
}

export interface ReportNotRunCheck {
  featureName: string;
  reason: string;
}

export interface DeepGuardReportDocument {
  reportTitle: string;
  reportScope: 'single_check' | 'session_summary';
  reportGeneratedAtUtc: string;
  entries: ReportEntryRecord[];
  notRunChecks: ReportNotRunCheck[];
  globalNotices: string[];
}

export const ALL_DEEPGUARD_CAPABILITY_NAMES: string[] = [
  'AI-Generated Image Detection',
  'Metadata & EXIF Inspection',
  'QR Code Threat Analysis',
  'Screenshot Phishing Analysis',
  'Privacy Redaction',
  'C2PA Content Credentials Verification',
  'Image Quality Assessment',
  'Video Frame Detection',
  'Sentiment Analysis',
  'Toxic Language Detection',
  'Text Comparison',
  'Phishing Text Analysis',
  'Hidden Character Inspection',
  'Malicious URL Checking',
  'Suspicious URL Structure Analysis',
  'Brand Impersonation Check',
  'Email File Analysis (.eml)',
  'PDF Phishing Analysis',
];

export const REPORT_GLOBAL_NOTICES: string[] = [
  'Informational Technical Report: This PDF summarizes tool outputs from the current DeepGuard session and is not a certified audit or official forensic determination.',
  'File Integrity Note: Any Original File SHA-256 hash shown identifies the exact uploaded file bytes analyzed by DeepGuard; it does not establish authenticity, origin, or legal chain of custody.',
  'Privacy Redactions: Precise GPS coordinates, API credentials, raw provider diagnostic dumps, and full submitted message bodies are omitted by default.',
  'Distinct Interpretation: AI model scores are probabilistic estimates, local heuristics are rule-based indicators, and missing threats or missing Content Credentials do not prove safety or authenticity.',
];

export function formatUtcTimestamp(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return `${isoTimestamp} (UTC)`;
  }
  return parsed.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export function getSemanticCategoryLabel(cat: ReportSemanticCategory): string {
  switch (cat) {
    case 'model_estimate':
      return 'Model Estimate (AI / Probabilistic)';
    case 'sampled_frame_aggregate':
      return 'Sampled-Frame Aggregate (Model Estimate)';
    case 'local_heuristic':
      return 'Local Heuristic / Structural Observation';
    case 'extraction_result':
      return 'Local / Parser Extraction Result';
    case 'threat_list_match':
      return 'Threat-List Lookup (Google Safe Browsing)';
    case 'provenance_verification':
      return 'Provenance / Cryptographic Verification';
    case 'local_processing':
      return 'Local Processing Output';
    case 'unavailable_or_error':
      return 'Unavailable / Error State';
  }
}

export function sanitizeReportText(value: string, maxLen = 500): string {
  // Strip control characters except newlines/tabs, and avoid leaking key=value bearer tokens
  const cleaned = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/\b(gsk_|AIza)[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_CREDENTIAL]')
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 3)}...`;
}

export async function computeTextSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('Web Crypto SHA-256 is unavailable in this environment.');
}

export function collectRecordedCapabilityNames(
  featureNames: Array<string | undefined>
): Set<string> {
  const executed = new Set<string>();
  for (const name of featureNames) {
    if (!name) continue;
    executed.add(name);
    if (name === 'PDF Text & Link Extraction' || name === 'PDF Text Phishing Analysis' || name === 'PDF Extracted URL Check') {
      executed.add('PDF Phishing Analysis');
    }
    if (name === 'Email Text Phishing Analysis' || name === 'Email Extracted URL Check') {
      executed.add('Email File Analysis (.eml)');
    }
  }
  return executed;
}

export function buildDeepGuardReportDocument(options: {
  scope: 'single_check' | 'session_summary';
  entries: ReportEntryRecord[];
  additionalNotRunChecks?: ReportNotRunCheck[];
  generatedAtIso?: string;
}): DeepGuardReportDocument {
  const reportGeneratedAtUtc = options.generatedAtIso || new Date().toISOString();
  const recordedFeatureNames = collectRecordedCapabilityNames(
    options.entries.map((e) => e.featureName)
  );

  const notRunChecks: ReportNotRunCheck[] = [...(options.additionalNotRunChecks || [])];
  for (const entry of options.entries) {
    if (entry.status === 'unconfigured' || entry.status === 'failed' || entry.status === 'skipped') {
      notRunChecks.push({
        featureName: entry.featureName,
        reason:
          entry.nonRunReasons && entry.nonRunReasons.length > 0
            ? entry.nonRunReasons.join(' ')
            : entry.summary,
      });
    } else if (entry.nonRunReasons && entry.nonRunReasons.length > 0) {
      notRunChecks.push({
        featureName: entry.featureName,
        reason: entry.nonRunReasons.join(' '),
      });
    }
  }

  if (options.scope === 'session_summary') {
    for (const cap of ALL_DEEPGUARD_CAPABILITY_NAMES) {
      if (!recordedFeatureNames.has(cap)) {
        notRunChecks.push({
          featureName: cap,
          reason: 'Not executed by the user during this session.',
        });
      }
    }
  } else {
    notRunChecks.push({
      featureName: 'Other DeepGuard Workspace Tools',
      reason:
        'Single-check report exported directly from this tool; other checks were not included in this single-check export.',
    });
  }

  return {
    reportTitle:
      options.scope === 'single_check' && options.entries.length === 1
        ? `DeepGuard Analysis Report — ${options.entries[0].featureName}`
        : 'DeepGuard Session Analysis Report',
    reportScope: options.scope,
    reportGeneratedAtUtc,
    entries: options.entries.map((entry) => ({
      ...entry,
      input:
        entry.input.kind === 'file'
          ? {
              ...entry.input,
              filename: sanitizeReportText(entry.input.filename, 200),
            }
          : {
              ...entry.input,
              summaryLabel: sanitizeReportText(entry.input.summaryLabel, 300),
            },
      summary: sanitizeReportText(entry.summary, 600),
      findings: entry.findings.map((f) => sanitizeReportText(f, 500)),
      evidence: entry.evidence.map((ev) => sanitizeReportText(ev, 350)),
      limitations: entry.limitations.map((l) => sanitizeReportText(l, 400)),
      nonRunReasons: entry.nonRunReasons?.map((r) => sanitizeReportText(r, 350)),
    })),
    notRunChecks: notRunChecks.map((check) => ({
      featureName: check.featureName,
      reason: sanitizeReportText(check.reason, 400),
    })),
    globalNotices: REPORT_GLOBAL_NOTICES,
  };
}
