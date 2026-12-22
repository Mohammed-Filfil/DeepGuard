import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import multer from 'multer';
import { MAX_IMAGE_SIZE_BYTES, processImageAnalysis } from '../detectors/imageDetector';
import { MAX_VIDEO_SIZE_BYTES, processVideoAnalysis } from '../detectors/videoDetector';
import { processAudioAnalysis } from '../detectors/audioDetector';
import { processAiTextAnalysis } from '../detectors/aiTextDetector';
import {
  checkUrlWithSafeBrowsing,
  validateSubmittedUrl,
} from '../services/safeBrowsingService';
import {
  analyzeEnglishSentimentWithGroq,
  DEFAULT_GROQ_MODEL,
  validateSentimentInput,
} from '../services/groqSentimentService';
import {
  analyzeEnglishToxicityWithGroq,
  validateToxicityInput,
} from '../services/groqToxicityService';
import {
  analyzeEnglishPhishingWithGroq,
  validatePhishingInput,
} from '../services/groqPhishingService';
import {
  MAX_EML_SIZE_BYTES,
  parseEmlFileBuffer,
} from '../services/emlParserService';
import {
  C2PA_SDK_LABEL,
  verifyImageC2paBuffer,
} from '../services/c2paService';

export const analysisRouter = Router();

const URL_RATE_WINDOW_MS = 60 * 1000;
const URL_RATE_MAX_REQUESTS = 20;
const URL_DUPLICATE_COOLDOWN_MS = 3000;
const urlRateBuckets = new Map<string, number[]>();
const urlDuplicateCooldowns = new Map<string, number>();

const SENTIMENT_RATE_WINDOW_MS = 60 * 1000;
const SENTIMENT_RATE_MAX_REQUESTS = 20;
const SENTIMENT_DUPLICATE_COOLDOWN_MS = 2000;
const sentimentRateBuckets = new Map<string, number[]>();
const sentimentDuplicateCooldowns = new Map<string, number>();

const toxicityRateBuckets = new Map<string, number[]>();
const toxicityDuplicateCooldowns = new Map<string, number>();

const phishingRateBuckets = new Map<string, number[]>();
const phishingDuplicateCooldowns = new Map<string, number>();

function getClientIdentifier(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function pruneRateState(now: number) {
  if (urlRateBuckets.size > 500) {
    for (const [key, timestamps] of urlRateBuckets.entries()) {
      const recent = timestamps.filter((t) => now - t < URL_RATE_WINDOW_MS);
      if (recent.length === 0) urlRateBuckets.delete(key);
      else urlRateBuckets.set(key, recent);
    }
  }
  if (urlDuplicateCooldowns.size > 1000) {
    for (const [key, ts] of urlDuplicateCooldowns.entries()) {
      if (now - ts >= URL_DUPLICATE_COOLDOWN_MS) {
        urlDuplicateCooldowns.delete(key);
      }
    }
  }
  if (sentimentRateBuckets.size > 500) {
    for (const [key, timestamps] of sentimentRateBuckets.entries()) {
      const recent = timestamps.filter((t) => now - t < SENTIMENT_RATE_WINDOW_MS);
      if (recent.length === 0) sentimentRateBuckets.delete(key);
      else sentimentRateBuckets.set(key, recent);
    }
  }
  if (sentimentDuplicateCooldowns.size > 1000) {
    for (const [key, ts] of sentimentDuplicateCooldowns.entries()) {
      if (now - ts >= SENTIMENT_DUPLICATE_COOLDOWN_MS) {
        sentimentDuplicateCooldowns.delete(key);
      }
    }
  }
  if (toxicityRateBuckets.size > 500) {
    for (const [key, timestamps] of toxicityRateBuckets.entries()) {
      const recent = timestamps.filter((t) => now - t < SENTIMENT_RATE_WINDOW_MS);
      if (recent.length === 0) toxicityRateBuckets.delete(key);
      else toxicityRateBuckets.set(key, recent);
    }
  }
  if (toxicityDuplicateCooldowns.size > 1000) {
    for (const [key, ts] of toxicityDuplicateCooldowns.entries()) {
      if (now - ts >= SENTIMENT_DUPLICATE_COOLDOWN_MS) {
        toxicityDuplicateCooldowns.delete(key);
      }
    }
  }
  if (phishingRateBuckets.size > 500) {
    for (const [key, timestamps] of phishingRateBuckets.entries()) {
      const recent = timestamps.filter((t) => now - t < SENTIMENT_RATE_WINDOW_MS);
      if (recent.length === 0) phishingRateBuckets.delete(key);
      else phishingRateBuckets.set(key, recent);
    }
  }
  if (phishingDuplicateCooldowns.size > 1000) {
    for (const [key, ts] of phishingDuplicateCooldowns.entries()) {
      if (now - ts >= SENTIMENT_DUPLICATE_COOLDOWN_MS) {
        phishingDuplicateCooldowns.delete(key);
      }
    }
  }
}

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES // Strict 10 MB server-side image limit
  }
});

const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_VIDEO_SIZE_BYTES // Strict 25 MB server-side video limit
  }
});

const emlUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_EML_SIZE_BYTES // Strict 5 MB server-side .eml limit
  }
});

// In-memory file storage only (files are never written or persisted to disk)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 30 * 1024 * 1024 // Upper bound for incoming stream before specific detector limits
  }
});

// GET /api/status - Health & Configuration check
analysisRouter.get('/status', (_req: Request, res: Response) => {
  const sightengineConfigured = Boolean(
    process.env.SIGHTENGINE_API_USER?.trim() &&
      process.env.SIGHTENGINE_API_SECRET?.trim()
  );

  const groqConfigured = Boolean(process.env.GROQ_API_KEY?.trim());

  res.json({
    platform: 'DeepGuard',
    status: 'operational',
    modelsConnected: sightengineConfigured || groqConfigured,
    limits: {
      imageMaxMB: 10,
      videoMaxMB: 25,
      videoMaxSeconds: 120,
      audioMaxMB: 15,
      emlMaxMB: 5,
      pdfMaxMB: 10,
      textMaxChars: 10000,
      sentimentMaxChars: 5000,
      toxicityMaxChars: 5000,
      phishingMaxChars: 5000
    },
    routes: [
      '/api/analyze/image',
      '/api/analyze/image/c2pa',
      '/api/analyze/video',
      '/api/analyze/audio',
      '/api/analyze/text/ai-generated',
      '/api/analyze/text/phishing',
      '/api/text/sentiment',
      '/api/text/toxicity',
      '/api/documents/eml/parse',
      '/api/url/check'
    ]
  });
});

// POST /api/analyze/image
analysisRouter.post('/analyze/image', imageUpload.single('image'), async (req: Request, res: Response) => {
  try {
    const result = await processImageAnalysis(req.file);
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal error processing image';
    res.status(500).json({
      status: 'error',
      message: 'Failed to process image analysis request',
      errorCode: 'INTERNAL_ERROR',
      error: message,
      analysisType: 'image',
      provider: 'Sightengine',
      model: 'genai',
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/analyze/image/c2pa - Offline C2PA Content Credentials verification
analysisRouter.post('/analyze/image/c2pa', imageUpload.single('image'), async (req: Request, res: Response) => {
  try {
    const result = await verifyImageC2paBuffer(req.file);
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch {
    res.status(500).json({
      status: 'validation_unavailable',
      analysisType: 'c2pa',
      sdk: C2PA_SDK_LABEL,
      verifiedAt: new Date().toISOString(),
      message: 'Failed to process Content Credentials verification request.',
      cryptographicIntegrity: 'unavailable',
      cryptographicIntegrityNote: 'Server-side verification error occurred.',
      signerTrust: 'unknown',
      signerTrustNote: 'Unknown.',
      aiDeclaration: {
        present: false,
        summary: 'Not evaluated due to a server-side C2PA verification error.',
      },
      activeManifest: null,
      validationFailures: [],
      validationInformational: [],
      validationSuccesses: [],
      disclosures: [
        'Missing Content Credentials do not prove an image is AI-generated, edited, or inauthentic.',
        'Valid cryptographic Content Credentials establish manifest integrity only—not that depicted scenes or events are factually true.',
      ],
      errorCode: 'INTERNAL_ERROR',
    });
  }
});

// POST /api/analyze/video
analysisRouter.post('/analyze/video', videoUpload.single('video'), async (req: Request, res: Response) => {
  try {
    const result = await processVideoAnalysis(req.file);
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal error processing video';
    res.status(500).json({
      status: 'error',
      message: 'Failed to process video analysis request',
      errorCode: 'INTERNAL_ERROR',
      error: message,
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      timestamp: new Date().toISOString(),
      frames: []
    });
  }
});

// POST /api/analyze/audio
analysisRouter.post('/analyze/audio', upload.single('audio'), async (req: Request, res: Response) => {
  try {
    const result = await processAudioAnalysis(req.file);
    if (result.status === 'error') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal error processing audio';
    res.status(500).json({
      status: 'error',
      message: 'Failed to process audio analysis request',
      error: message,
      analysisType: 'audio',
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/analyze/text/ai-generated
analysisRouter.post('/analyze/text/ai-generated', async (req: Request, res: Response) => {
  try {
    const { text } = req.body || {};
    const result = await processAiTextAnalysis(text);
    if (result.status === 'error') {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal error processing AI text analysis';
    res.status(500).json({
      status: 'error',
      message: 'Failed to process AI text analysis request',
      error: message,
      analysisType: 'ai_text',
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/analyze/text/phishing - Groq English phishing indicator analysis
analysisRouter.post('/analyze/text/phishing', async (req: Request, res: Response) => {
  const configuredModel = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;

  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        status: 'error',
        analysisType: 'phishing',
        provider: 'Groq',
        model: configuredModel,
        assessment: null,
        findings: [],
        errorCode: 'BAD_REQUEST',
        message: 'Expected a JSON object body with a "text" field.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const rawText = (req.body as { text?: unknown }).text;
    const validation = validatePhishingInput(rawText);
    if (!validation.valid || !validation.normalizedText) {
      res.status(validation.httpStatus || 400).json({
        status: validation.status || 'error',
        analysisType: 'phishing',
        provider: 'Groq',
        model: configuredModel,
        isEnglish: validation.status === 'unsupported_language' ? false : undefined,
        assessment: null,
        findings: [],
        errorCode: validation.errorCode || 'INVALID_INPUT',
        message: validation.message || 'Invalid text provided.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const now = Date.now();
    pruneRateState(now);
    const clientId = getClientIdentifier(req);

    const recentTimestamps = (phishingRateBuckets.get(clientId) || []).filter(
      (t) => now - t < SENTIMENT_RATE_WINDOW_MS
    );
    if (recentTimestamps.length >= SENTIMENT_RATE_MAX_REQUESTS) {
      res.status(429).json({
        status: 'error',
        analysisType: 'phishing',
        provider: 'Groq',
        model: configuredModel,
        assessment: null,
        findings: [],
        errorCode: 'RATE_LIMITED',
        message: 'Too many phishing analysis requests. Please wait a minute before trying again.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const textHash = crypto
      .createHash('sha256')
      .update(validation.normalizedText)
      .digest('hex');
    const dedupKey = `${clientId}:${textHash}`;
    const lastCheckedAt = phishingDuplicateCooldowns.get(dedupKey);
    if (lastCheckedAt !== undefined && now - lastCheckedAt < SENTIMENT_DUPLICATE_COOLDOWN_MS) {
      res.status(429).json({
        status: 'error',
        analysisType: 'phishing',
        provider: 'Groq',
        model: configuredModel,
        assessment: null,
        findings: [],
        errorCode: 'DUPLICATE_REQUEST',
        message: 'This text was just analyzed. Please wait a couple of seconds before resubmitting.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    recentTimestamps.push(now);
    phishingRateBuckets.set(clientId, recentTimestamps);
    phishingDuplicateCooldowns.set(dedupKey, now);

    const result = await analyzeEnglishPhishingWithGroq(rawText);
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch {
    res.status(500).json({
      status: 'error',
      analysisType: 'phishing',
      provider: 'Groq',
      model: configuredModel,
      assessment: null,
      findings: [],
      errorCode: 'INTERNAL_ERROR',
      message: 'Failed to process phishing analysis request.',
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/documents/eml/parse - Parse RFC-822 .eml files safely without rendering HTML
analysisRouter.post('/documents/eml/parse', emlUpload.single('eml'), async (req: Request, res: Response) => {
  try {
    const result = await parseEmlFileBuffer(req.file);
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch {
    res.status(500).json({
      status: 'error',
      errorCode: 'INTERNAL_ERROR',
      message: 'Failed to parse the uploaded .eml file.',
      parsedAt: new Date().toISOString(),
      headers: {
        from: null,
        replyTo: null,
        subject: null,
        date: null,
        fromAddresses: [],
        replyToAddresses: [],
      },
      domainComparison: {
        status: 'unparseable',
        fromDomains: [],
        replyToDomains: [],
        summary: 'Internal parsing failure.',
      },
      body: { plainText: '', source: 'none', charCount: 0 },
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      attachments: [],
      limitations: [],
    });
  }
});

// POST /api/url/check - Google Safe Browsing v4 URL threat lookup
analysisRouter.post('/url/check', async (req: Request, res: Response) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        status: 'error',
        errorCode: 'BAD_REQUEST',
        message: 'Expected a JSON object body with a "url" field.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt: new Date().toISOString()
      });
      return;
    }

    const validation = validateSubmittedUrl((req.body as { url?: unknown }).url);
    if (!validation.valid || !validation.normalizedUrl) {
      res.status(400).json({
        status: 'error',
        errorCode: 'INVALID_URL',
        message: validation.error || 'Invalid URL provided.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt: new Date().toISOString()
      });
      return;
    }

    const now = Date.now();
    pruneRateState(now);
    const clientId = getClientIdentifier(req);

    // Modest per-client rate limit
    const recentTimestamps = (urlRateBuckets.get(clientId) || []).filter(
      (t) => now - t < URL_RATE_WINDOW_MS
    );
    if (recentTimestamps.length >= URL_RATE_MAX_REQUESTS) {
      res.status(429).json({
        status: 'error',
        errorCode: 'RATE_LIMITED',
        message: 'Too many URL check requests. Please wait a minute before trying again.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt: new Date().toISOString()
      });
      return;
    }

    // Prevent rapid duplicate submissions for the same URL (keyed by SHA-256 digest, never raw URL)
    const urlHash = crypto
      .createHash('sha256')
      .update(validation.normalizedUrl)
      .digest('hex');
    const dedupKey = `${clientId}:${urlHash}`;
    const lastCheckedAt = urlDuplicateCooldowns.get(dedupKey);
    if (lastCheckedAt !== undefined && now - lastCheckedAt < URL_DUPLICATE_COOLDOWN_MS) {
      res.status(429).json({
        status: 'error',
        errorCode: 'DUPLICATE_REQUEST',
        message: 'This URL was just checked. Please wait a few seconds before submitting it again.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt: new Date().toISOString()
      });
      return;
    }

    recentTimestamps.push(now);
    urlRateBuckets.set(clientId, recentTimestamps);
    urlDuplicateCooldowns.set(dedupKey, now);

    const result = await checkUrlWithSafeBrowsing(validation.normalizedUrl);
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch {
    res.status(500).json({
      status: 'error',
      errorCode: 'INTERNAL_ERROR',
      message: 'Failed to process URL safety check request.',
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt: new Date().toISOString()
    });
  }
});

// POST /api/text/sentiment - Groq English sentiment analysis
analysisRouter.post('/text/sentiment', async (req: Request, res: Response) => {
  const configuredModel = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;

  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        status: 'error',
        analysisType: 'sentiment',
        provider: 'Groq',
        model: configuredModel,
        sentiment: null,
        errorCode: 'BAD_REQUEST',
        message: 'Expected a JSON object body with a "text" field.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const rawText = (req.body as { text?: unknown }).text;
    const validation = validateSentimentInput(rawText);
    if (!validation.valid || !validation.normalizedText) {
      res.status(validation.httpStatus || 400).json({
        status: validation.status || 'error',
        analysisType: 'sentiment',
        provider: 'Groq',
        model: configuredModel,
        isEnglish: validation.status === 'unsupported_language' ? false : undefined,
        sentiment: null,
        errorCode: validation.errorCode || 'INVALID_INPUT',
        message: validation.message || 'Invalid text provided.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const now = Date.now();
    pruneRateState(now);
    const clientId = getClientIdentifier(req);

    const recentTimestamps = (sentimentRateBuckets.get(clientId) || []).filter(
      (t) => now - t < SENTIMENT_RATE_WINDOW_MS
    );
    if (recentTimestamps.length >= SENTIMENT_RATE_MAX_REQUESTS) {
      res.status(429).json({
        status: 'error',
        analysisType: 'sentiment',
        provider: 'Groq',
        model: configuredModel,
        sentiment: null,
        errorCode: 'RATE_LIMITED',
        message: 'Too many sentiment analysis requests. Please wait a minute before trying again.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    // Deduplicate identical rapid resubmissions using SHA-256 digest (never store or log raw text)
    const textHash = crypto
      .createHash('sha256')
      .update(validation.normalizedText)
      .digest('hex');
    const dedupKey = `${clientId}:${textHash}`;
    const lastCheckedAt = sentimentDuplicateCooldowns.get(dedupKey);
    if (lastCheckedAt !== undefined && now - lastCheckedAt < SENTIMENT_DUPLICATE_COOLDOWN_MS) {
      res.status(429).json({
        status: 'error',
        analysisType: 'sentiment',
        provider: 'Groq',
        model: configuredModel,
        sentiment: null,
        errorCode: 'DUPLICATE_REQUEST',
        message: 'This text was just analyzed. Please wait a couple of seconds before resubmitting.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    recentTimestamps.push(now);
    sentimentRateBuckets.set(clientId, recentTimestamps);
    sentimentDuplicateCooldowns.set(dedupKey, now);

    const result = await analyzeEnglishSentimentWithGroq(rawText);
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch {
    res.status(500).json({
      status: 'error',
      analysisType: 'sentiment',
      provider: 'Groq',
      model: configuredModel,
      sentiment: null,
      errorCode: 'INTERNAL_ERROR',
      message: 'Failed to process sentiment analysis request.',
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/text/toxicity - Groq English toxic language detection
analysisRouter.post('/text/toxicity', async (req: Request, res: Response) => {
  const configuredModel = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;

  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        status: 'error',
        analysisType: 'toxicity',
        provider: 'Groq',
        model: configuredModel,
        assessment: null,
        severity: null,
        findings: [],
        errorCode: 'BAD_REQUEST',
        message: 'Expected a JSON object body with a "text" field.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const rawText = (req.body as { text?: unknown }).text;
    const validation = validateToxicityInput(rawText);
    if (!validation.valid || !validation.normalizedText) {
      res.status(validation.httpStatus || 400).json({
        status: validation.status || 'error',
        analysisType: 'toxicity',
        provider: 'Groq',
        model: configuredModel,
        isEnglish: validation.status === 'unsupported_language' ? false : undefined,
        assessment: null,
        severity: null,
        findings: [],
        errorCode: validation.errorCode || 'INVALID_INPUT',
        message: validation.message || 'Invalid text provided.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    const now = Date.now();
    pruneRateState(now);
    const clientId = getClientIdentifier(req);

    const recentTimestamps = (toxicityRateBuckets.get(clientId) || []).filter(
      (t) => now - t < SENTIMENT_RATE_WINDOW_MS
    );
    if (recentTimestamps.length >= SENTIMENT_RATE_MAX_REQUESTS) {
      res.status(429).json({
        status: 'error',
        analysisType: 'toxicity',
        provider: 'Groq',
        model: configuredModel,
        assessment: null,
        severity: null,
        findings: [],
        errorCode: 'RATE_LIMITED',
        message: 'Too many toxic language analysis requests. Please wait a minute before trying again.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    // Deduplicate identical rapid resubmissions using SHA-256 digest (never store or log raw text)
    const textHash = crypto
      .createHash('sha256')
      .update(validation.normalizedText)
      .digest('hex');
    const dedupKey = `${clientId}:${textHash}`;
    const lastCheckedAt = toxicityDuplicateCooldowns.get(dedupKey);
    if (lastCheckedAt !== undefined && now - lastCheckedAt < SENTIMENT_DUPLICATE_COOLDOWN_MS) {
      res.status(429).json({
        status: 'error',
        analysisType: 'toxicity',
        provider: 'Groq',
        model: configuredModel,
        assessment: null,
        severity: null,
        findings: [],
        errorCode: 'DUPLICATE_REQUEST',
        message: 'This text was just analyzed. Please wait a couple of seconds before resubmitting.',
        timestamp: new Date().toISOString()
      });
      return;
    }

    recentTimestamps.push(now);
    toxicityRateBuckets.set(clientId, recentTimestamps);
    toxicityDuplicateCooldowns.set(dedupKey, now);

    const result = await analyzeEnglishToxicityWithGroq(rawText);
    const { httpStatus, ...payload } = result;
    res.status(httpStatus).json(payload);
  } catch {
    res.status(500).json({
      status: 'error',
      analysisType: 'toxicity',
      provider: 'Groq',
      model: configuredModel,
      assessment: null,
      severity: null,
      findings: [],
      errorCode: 'INTERNAL_ERROR',
      message: 'Failed to process toxic language analysis request.',
      timestamp: new Date().toISOString()
    });
  }
});
