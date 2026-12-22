/**
 * Server-side Sightengine AI-Generated Image Detection Adapter (genai model).
 *
 * Reads SIGHTENGINE_API_USER and SIGHTENGINE_API_SECRET exclusively from process.env.
 * Designed as a reusable adapter for single-image checks and future frame-based analysis.
 */

const SIGHTENGINE_CHECK_ENDPOINT = 'https://api.sightengine.com/1.0/check.json';
const SIGHTENGINE_MODEL = 'genai' as const;
const DEFAULT_TIMEOUT_MS = 15000;

export interface SightengineDetectionInput {
  buffer: Buffer;
  mimeType: string;
  filename: string;
}

export interface SightengineDetectionOptions {
  apiUser?: string;
  apiSecret?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export type SightengineDetectionStatus = 'completed' | 'not_configured' | 'error';

export interface SightengineDetectionResult {
  status: SightengineDetectionStatus;
  httpStatus: number;
  provider: 'Sightengine';
  model: 'genai';
  aiGeneratedScore?: number;
  requestId?: string;
  message: string;
  errorCode?: string;
  analyzedAt: string;
}

function sanitizeFilename(rawName: string, mimeType: string): string {
  const fallbackExt =
    mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const base = rawName.split(/[\\/]/).pop() || '';
  const cleaned = base.replace(/[^\w.-]/g, '_').slice(0, 100);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return `upload.${fallbackExt}`;
  }
  return cleaned;
}

function redactSecrets(rawText: string, apiUser: string, apiSecret: string): string {
  let clean = rawText;
  for (const secret of [apiUser, apiSecret]) {
    if (secret) {
      clean = clean.split(secret).join('[REDACTED]');
      clean = clean.split(encodeURIComponent(secret)).join('[REDACTED]');
    }
  }
  clean = clean.replace(/(api_user|api_secret)=([^&\s]+)/gi, '$1=[REDACTED]');
  return clean;
}

function classifyProviderFailure(
  httpStatus: number,
  parsedBody: unknown,
  apiUser: string,
  apiSecret: string
): { httpStatus: number; errorCode: string; message: string } {
  const errObj =
    typeof parsedBody === 'object' && parsedBody !== null && 'error' in parsedBody
      ? (parsedBody as { error?: { type?: unknown; code?: unknown; message?: unknown } }).error
      : undefined;

  const errorType = typeof errObj?.type === 'string' ? errObj.type.toLowerCase() : '';
  const rawMessage =
    typeof errObj?.message === 'string'
      ? redactSecrets(errObj.message.trim(), apiUser, apiSecret)
      : '';

  if (
    httpStatus === 401 ||
    errorType === 'credentials_error' ||
    /credential|api_user|api_secret|unauthorized|invalid user|invalid secret|authentication/i.test(
      rawMessage
    )
  ) {
    return {
      httpStatus: 502,
      errorCode: 'INVALID_CREDENTIALS',
      message: 'Sightengine rejected the configured server credentials.',
    };
  }

  if (
    httpStatus === 429 ||
    errorType === 'usage_limit' ||
    /quota|rate limit|usage limit|limit reached|limit exceeded|free plan|subscription|daily|monthly|operations/i.test(
      rawMessage
    )
  ) {
    return {
      httpStatus: 429,
      errorCode: 'QUOTA_EXCEEDED',
      message: 'Sightengine free-plan restriction or usage quota reached. Please try again later.',
    };
  }

  if (
    httpStatus === 400 ||
    httpStatus === 413 ||
    httpStatus === 415 ||
    errorType === 'media_error' ||
    errorType === 'argument_error'
  ) {
    return {
      httpStatus: 400,
      errorCode: 'PROVIDER_MEDIA_REJECTED',
      message: rawMessage || 'Sightengine could not process this image (unsupported or invalid media).',
    };
  }

  return {
    httpStatus: 502,
    errorCode: 'PROVIDER_ERROR',
    message:
      rawMessage ||
      `Sightengine returned an unexpected error${httpStatus ? ` (HTTP ${httpStatus})` : ''}.`,
  };
}

export async function detectAiGeneratedImageWithSightengine(
  input: SightengineDetectionInput,
  options: SightengineDetectionOptions = {}
): Promise<SightengineDetectionResult> {
  const analyzedAt = new Date().toISOString();
  const apiUser = (options.apiUser ?? process.env.SIGHTENGINE_API_USER ?? '').trim();
  const apiSecret = (options.apiSecret ?? process.env.SIGHTENGINE_API_SECRET ?? '').trim();

  if (!apiUser || !apiSecret) {
    return {
      status: 'not_configured',
      httpStatus: 503,
      provider: 'Sightengine',
      model: SIGHTENGINE_MODEL,
      errorCode: 'NOT_CONFIGURED',
      message: 'AI-generated image detection is not configured on the server.',
      analyzedAt,
    };
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const safeFilename = sanitizeFilename(input.filename, input.mimeType);
  const formData = new FormData();
  const blob = new Blob([new Uint8Array(input.buffer)], { type: input.mimeType });
  formData.append('media', blob, safeFilename);
  formData.append('models', SIGHTENGINE_MODEL);
  formData.append('api_user', apiUser);
  formData.append('api_secret', apiSecret);

  let response: Response;
  try {
    response = await fetchFn(SIGHTENGINE_CHECK_ENDPOINT, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      (typeof err === 'object' &&
        err !== null &&
        'name' in err &&
        (err as { name: string }).name === 'AbortError');

    if (isAbort) {
      return {
        status: 'error',
        httpStatus: 504,
        provider: 'Sightengine',
        model: SIGHTENGINE_MODEL,
        errorCode: 'TIMEOUT',
        message: 'Sightengine request timed out before receiving a response.',
        analyzedAt,
      };
    }

    return {
      status: 'error',
      httpStatus: 502,
      provider: 'Sightengine',
      model: SIGHTENGINE_MODEL,
      errorCode: 'NETWORK_ERROR',
      message: 'Network error while contacting Sightengine.',
      analyzedAt,
    };
  } finally {
    clearTimeout(timeoutId);
  }

  let parsedBody: unknown;
  try {
    parsedBody = await response.json();
  } catch {
    return {
      status: 'error',
      httpStatus: 502,
      provider: 'Sightengine',
      model: SIGHTENGINE_MODEL,
      errorCode: response.ok ? 'MALFORMED_RESPONSE' : 'PROVIDER_HTTP_ERROR',
      message: response.ok
        ? 'Sightengine returned a non-JSON response.'
        : `Sightengine returned HTTP ${response.status} with an unreadable response.`,
      analyzedAt,
    };
  }

  if (typeof parsedBody !== 'object' || parsedBody === null || Array.isArray(parsedBody)) {
    return {
      status: 'error',
      httpStatus: 502,
      provider: 'Sightengine',
      model: SIGHTENGINE_MODEL,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Sightengine returned an unexpected response structure.',
      analyzedAt,
    };
  }

  const bodyObj = parsedBody as {
    status?: unknown;
    request?: { id?: unknown };
    type?: { ai_generated?: unknown };
    error?: unknown;
  };

  if (!response.ok || bodyObj.status !== 'success') {
    const failure = classifyProviderFailure(response.status, parsedBody, apiUser, apiSecret);
    return {
      status: 'error',
      httpStatus: failure.httpStatus,
      provider: 'Sightengine',
      model: SIGHTENGINE_MODEL,
      errorCode: failure.errorCode,
      message: failure.message,
      analyzedAt,
    };
  }

  const rawScore = bodyObj.type?.ai_generated;
  if (
    typeof rawScore !== 'number' ||
    !Number.isFinite(rawScore) ||
    rawScore < 0 ||
    rawScore > 1
  ) {
    return {
      status: 'error',
      httpStatus: 502,
      provider: 'Sightengine',
      model: SIGHTENGINE_MODEL,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Sightengine returned a missing or invalid AI-generation score.',
      analyzedAt,
    };
  }

  const requestId =
    typeof bodyObj.request?.id === 'string' && bodyObj.request.id.trim()
      ? bodyObj.request.id.trim()
      : undefined;

  return {
    status: 'completed',
    httpStatus: 200,
    provider: 'Sightengine',
    model: SIGHTENGINE_MODEL,
    aiGeneratedScore: rawScore,
    requestId,
    message: 'AI-generated image analysis completed via Sightengine.',
    analyzedAt,
  };
}
