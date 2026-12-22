/**
 * DeepGuard Frontend Type Definitions
 */

import type { ReportEntryRecord } from './utils/reportSchema';

export type NavSection =
  | 'dashboard'
  | 'image'
  | 'video'
  | 'text'
  | 'url'
  | 'documents'
  | 'reports';

export type ImageToolId =
  | 'detection'
  | 'metadata'
  | 'qr'
  | 'screenshot-phishing'
  | 'redaction'
  | 'c2pa'
  | 'quality';
export type VideoToolId = 'frame-detection';
export type TextToolId = 'sentiment' | 'toxicity' | 'comparison' | 'phishing-text' | 'hidden-chars';
export type UrlToolId = 'url-check' | 'url-structure' | 'brand-check';
export type DocumentToolId = 'email' | 'pdf';

export interface ActiveRouteState {
  section: NavSection;
  imageTool?: ImageToolId;
  textTool?: TextToolId;
  urlTool?: UrlToolId;
  documentTool?: DocumentToolId;
  prefillUrl?: string;
}

export type FeatureStatus = 'connected' | 'not_configured' | 'deferred';

export type AnalysisStatus = 'idle' | 'loading' | 'not_configured' | 'error';

export interface DetectorMetadata {
  detectorModule: string;
  expectedIntegration: string;
  filename?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  charCount?: number;
  receivedAt: string;
}

export interface AnalysisResponse {
  status: 'not_configured' | 'error';
  message: string;
  analysisType: 'image' | 'video' | 'audio' | 'ai_text' | 'phishing';
  timestamp: string;
  details?: DetectorMetadata;
  error?: string;
}

export interface ImageDetectionResponse {
  status: 'completed' | 'not_configured' | 'error';
  analysisType: 'image';
  provider: 'Sightengine';
  model: 'genai';
  message: string;
  disclaimer?: string;
  aiGeneratedScore?: number;
  requestId?: string;
  errorCode?: string;
  timestamp: string;
  details?: {
    filename?: string;
    fileSizeBytes?: number;
    detectedMimeType?: string;
    detectedFormat?: 'jpeg' | 'png' | 'webp';
  };
}

export interface VideoFrameAnalysisItem {
  frameNumber: number;
  targetPercent: number;
  timestampSeconds: number;
  status: 'completed' | 'error' | 'skipped';
  provider: 'Sightengine';
  model: 'genai';
  aiGeneratedScore?: number;
  requestId?: string;
  errorCode?: string;
  message?: string;
  thumbnailDataUrl?: string;
}

export interface VideoDetectionResponse {
  status: 'completed' | 'partial' | 'not_configured' | 'error';
  analysisType: 'video';
  provider: 'Sightengine';
  model: 'genai';
  message: string;
  disclaimer?: string;
  errorCode?: string;
  timestamp: string;
  videoMetadata?: {
    filename?: string;
    fileSizeBytes?: number;
    containerFormat?: string;
    durationSeconds?: number;
    width?: number;
    height?: number;
  };
  frames: VideoFrameAnalysisItem[];
}

export type SentimentLabel = 'Positive' | 'Negative' | 'Neutral' | 'Mixed';

export interface SentimentAnalysisResponse {
  status: 'completed' | 'unsupported_language' | 'not_configured' | 'error';
  analysisType: 'sentiment';
  provider: 'Groq';
  model: string;
  isEnglish?: boolean;
  sentiment: SentimentLabel | null;
  explanation?: string;
  message: string;
  disclaimer?: string;
  errorCode?: string;
  timestamp: string;
}

export type ToxicityAssessment = 'detected' | 'not_detected' | 'uncertain';
export type ToxicitySeverity = 'None' | 'Low' | 'Moderate' | 'High' | 'Uncertain';
export type ToxicityCategory =
  | 'Insult'
  | 'Harassment'
  | 'Threat'
  | 'Hate speech'
  | 'Abusive profanity';

export interface ToxicityFinding {
  category: ToxicityCategory;
  quote: string;
  explanation: string;
}

export interface ToxicityAnalysisResponse {
  status: 'completed' | 'unsupported_language' | 'not_configured' | 'error';
  analysisType: 'toxicity';
  provider: 'Groq';
  model: string;
  isEnglish?: boolean;
  assessment: ToxicityAssessment | null;
  severity: ToxicitySeverity | null;
  explanation?: string;
  findings: ToxicityFinding[];
  message: string;
  disclaimer?: string;
  errorCode?: string;
  timestamp: string;
}

export interface SessionFileInfo {
  name: string;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  dimensions?: { width: number; height: number };
}

export type ReportCheckOutcome = 'completed' | 'unconfigured' | 'failed' | 'skipped';

export interface SessionCheckEntry {
  id: string;
  featureName: string;
  section: NavSection;
  outcome: ReportCheckOutcome;
  timestamp: string;
  message: string;
  detectorOrProvider?: string;
  fileInfo?: SessionFileInfo;
  inputSummary?: string;
  reportRecord?: ReportEntryRecord;
}

export type PhishingAssessment =
  | 'indicators_detected'
  | 'no_indicators_detected'
  | 'uncertain';

export type PhishingCategory =
  | 'Urgency'
  | 'Impersonation'
  | 'Credential request'
  | 'Payment request'
  | 'Suspicious call to action';

export interface PhishingFinding {
  category: PhishingCategory;
  quote: string;
  explanation: string;
}

export interface PhishingAnalysisResponse {
  status: 'completed' | 'unsupported_language' | 'not_configured' | 'error';
  analysisType: 'phishing';
  provider: 'Groq';
  model: string;
  isEnglish?: boolean;
  assessment: PhishingAssessment | null;
  explanation?: string;
  findings: PhishingFinding[];
  message: string;
  disclaimer?: string;
  errorCode?: string;
  timestamp: string;
}

export interface EmlExtractedLink {
  url: string;
  label: string | null;
  source: 'html_anchor' | 'plain_text';
  labelHostMismatch?: boolean;
}

export type EmlDomainComparisonStatus =
  | 'match'
  | 'different_domain'
  | 'no_reply_to'
  | 'unparseable';

export interface EmlParseResponse {
  status: 'completed' | 'error';
  errorCode?: string;
  message: string;
  parsedAt: string;
  filename?: string;
  fileSizeBytes?: number;
  headers: {
    from: string | null;
    replyTo: string | null;
    subject: string | null;
    date: string | null;
    fromAddresses: string[];
    replyToAddresses: string[];
  };
  domainComparison: {
    status: EmlDomainComparisonStatus;
    fromDomains: string[];
    replyToDomains: string[];
    summary: string;
  };
  body: {
    plainText: string;
    source: 'text_part' | 'html_stripped' | 'none';
    charCount: number;
  };
  links: EmlExtractedLink[];
  totalLinksFound: number;
  linksTruncated: boolean;
  attachments: Array<{
    filename: string;
    contentType: string;
    sizeBytes: number;
  }>;
  limitations: string[];
}

export type C2paVerificationState =
  | 'no_credentials'
  | 'validation_completed'
  | 'validation_failed'
  | 'unsupported_format'
  | 'validation_unavailable';

export type C2paCryptographicIntegrity =
  | 'verified'
  | 'failed'
  | 'unavailable'
  | 'not_applicable';

export type C2paSignerTrustStatus =
  | 'unknown'
  | 'untrusted'
  | 'not_applicable';

export interface C2paValidationIssue {
  code: string;
  explanation: string;
}

export interface C2paActionItem {
  action: string;
  when?: string;
  softwareAgent?: string;
  digitalSourceType?: string;
  description?: string;
}

export interface C2paAssertionSummary {
  label: string;
  kind?: string;
  summary: string;
  rawPreview?: string;
}

export interface C2paIngredientSummary {
  title: string;
  format?: string;
  relationship?: string;
  hasEmbeddedManifestData: boolean;
  hasRemoteReference: boolean;
}

export interface C2paAiDeclaration {
  present: boolean;
  summary: string;
  supportingAssertionLabel?: string;
  digitalSourceType?: string;
  supportingDetails?: string;
}

export interface C2paManifestSummary {
  label: string;
  title?: string;
  claimGenerator?: string;
  issuer?: string;
  signerCommonName?: string;
  signingAlgorithm?: string;
  signingTime?: string;
  certSerialNumber?: string;
  isEmbedded: boolean;
  remoteManifestUrlPresent: boolean;
  actions: C2paActionItem[];
  assertions: C2paAssertionSummary[];
  ingredients: C2paIngredientSummary[];
  redactionsCount: number;
  manifestCountInStore: number;
}

export interface C2paVerificationResponse {
  status: C2paVerificationState;
  analysisType: 'c2pa';
  sdk: string;
  verifiedAt: string;
  message: string;
  detectedFormat?: string;
  cryptographicIntegrity: C2paCryptographicIntegrity;
  cryptographicIntegrityNote: string;
  signerTrust: C2paSignerTrustStatus;
  signerTrustNote: string;
  aiDeclaration: C2paAiDeclaration;
  activeManifest: C2paManifestSummary | null;
  validationFailures: C2paValidationIssue[];
  validationInformational: C2paValidationIssue[];
  validationSuccesses: C2paValidationIssue[];
  disclosures: string[];
  errorCode?: string;
}

