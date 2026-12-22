/**
 * Server-side Google Safe Browsing v4 Lookup Adapter
 * Reads GOOGLE_SAFE_BROWSING_API_KEY exclusively from process.env.
 */

export const MAX_URL_LENGTH = 2048;
const SAFE_BROWSING_ENDPOINT = 'https://safebrowsing.googleapis.com/v4/threatMatches:find';
const SAFE_BROWSING_CLIENT_ID = 'deepguard';
const SAFE_BROWSING_CLIENT_VERSION = '1.0';
const DEFAULT_TIMEOUT_MS = 8000;

export const SUPPORTED_THREAT_TYPES = [
  'MALWARE',
  'SOCIAL_ENGINEERING',
  'UNWANTED_SOFTWARE',
  'POTENTIALLY_HARMFUL_APPLICATION',
] as const;

export type SafeBrowsingThreatType = (typeof SUPPORTED_THREAT_TYPES)[number] | string;

export interface SafeBrowsingMatch {
  threatType: SafeBrowsingThreatType;
  platformType: string;
  threatEntryType: string;
  cacheDuration?: string;
}

export type UrlCheckResultStatus =
  | 'threat_detected'
  | 'no_match'
  | 'not_configured'
  | 'error';

export interface UrlCheckResult {
  status: UrlCheckResultStatus;
  httpStatus: number;
  message: string;
  disclaimer?: string;
  errorCode?: string;
  provider: 'Google Safe Browsing v4';
  threatTypes: string[];
  matches: SafeBrowsingMatch[];
  advisoryAttribution?: {
    text: string;
    url: string;
  };
  checkedAt: string;
}

export interface ValidatedUrlResult {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
}

export function validateSubmittedUrl(rawInput: unknown): ValidatedUrlResult {
  if (typeof rawInput !== 'string') {
    return { valid: false, error: 'A URL string is required.' };
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please provide a URL to check.' };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      valid: false,
      error: `URL exceeds the maximum supported length of ${MAX_URL_LENGTH} characters.`,
    };
  }

  if (/[\s\u0000-\u001F\u007F]/.test(trimmed)) {
    return {
      valid: false,
      error: 'URL must not contain whitespace or control characters.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Invalid URL format. Provide an absolute URL starting with http:// or https://.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: `Unsupported URL protocol "${parsed.protocol}". Only http:// and https:// URLs are accepted.`,
    };
  }

  if (!parsed.hostname) {
    return { valid: false, error: 'The URL must include a valid hostname.' };
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return {
      valid: false,
      error: 'URLs containing embedded usernames or passwords are not permitted.',
    };
  }

  return { valid: true, normalizedUrl: parsed.href };
}

function sanitizeProviderErrorMessage(rawMessage: string, apiKey: string): string {
  let clean = rawMessage;
  if (apiKey) {
    clean = clean.split(apiKey).join('[REDACTED]');
    clean = clean.split(encodeURIComponent(apiKey)).join('[REDACTED]');
  }
  clean = clean.replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
  return clean;
}

export interface SafeBrowsingLookupOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function checkUrlWithSafeBrowsing(
  rawUrl: unknown,
  options: SafeBrowsingLookupOptions = {}
): Promise<UrlCheckResult> {
  const checkedAt = new Date().toISOString();
  const validation = validateSubmittedUrl(rawUrl);

  if (!validation.valid || !validation.normalizedUrl) {
    return {
      status: 'error',
      httpStatus: 400,
      errorCode: 'INVALID_URL',
      message: validation.error || 'Invalid URL provided.',
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt,
    };
  }

  const apiKey = (options.apiKey ?? process.env.GOOGLE_SAFE_BROWSING_API_KEY ?? '').trim();
  if (!apiKey) {
    return {
      status: 'not_configured',
      httpStatus: 503,
      errorCode: 'NOT_CONFIGURED',
      message: 'Google Safe Browsing service is not configured on the server.',
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt,
    };
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const requestBody = {
    client: {
      clientId: SAFE_BROWSING_CLIENT_ID,
      clientVersion: SAFE_BROWSING_CLIENT_VERSION,
    },
    threatInfo: {
      threatTypes: [...SUPPORTED_THREAT_TYPES],
      platformTypes: ['ANY_PLATFORM'],
      threatEntryTypes: ['URL'],
      threatEntries: [{ url: validation.normalizedUrl }],
    },
  };

  let response: Response;
  try {
    const providerEndpoint = `${SAFE_BROWSING_ENDPOINT}?key=${encodeURIComponent(apiKey)}`;
    response = await fetchFn(providerEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      (typeof err === 'object' && err !== null && 'name' in err && (err as { name: string }).name === 'AbortError');

    if (isAbort) {
      return {
        status: 'error',
        httpStatus: 504,
        errorCode: 'TIMEOUT',
        message: 'Google Safe Browsing lookup timed out before receiving a response.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt,
      };
    }

    return {
      status: 'error',
      httpStatus: 502,
      errorCode: 'NETWORK_ERROR',
      message: 'Network error while contacting Google Safe Browsing.',
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt,
    };
  } finally {
    clearTimeout(timeoutId);
  }

  let parsedBody: unknown;
  try {
    parsedBody = await response.json();
  } catch {
    if (!response.ok) {
      return {
        status: 'error',
        httpStatus: 502,
        errorCode: 'PROVIDER_HTTP_ERROR',
        message: `Google Safe Browsing returned HTTP ${response.status} with an unreadable response.`,
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt,
      };
    }
    return {
      status: 'error',
      httpStatus: 502,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Malformed non-JSON response received from Google Safe Browsing.',
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt,
    };
  }

  if (!response.ok) {
    const providerErrObj =
      typeof parsedBody === 'object' && parsedBody !== null && 'error' in parsedBody
        ? (parsedBody as { error?: { status?: string; message?: string } }).error
        : undefined;
    const providerReason = providerErrObj?.status || '';
    const providerMsg = providerErrObj?.message
      ? sanitizeProviderErrorMessage(String(providerErrObj.message), apiKey)
      : '';

    if (response.status === 429 || providerReason === 'RESOURCE_EXHAUSTED') {
      return {
        status: 'error',
        httpStatus: 429,
        errorCode: 'QUOTA_EXCEEDED',
        message: 'Google Safe Browsing quota or rate limit exceeded. Please try again later.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt,
      };
    }

    if (response.status === 401 || response.status === 403 || providerReason === 'PERMISSION_DENIED') {
      const apiDisabled = /disabled|not been used|activation/i.test(providerMsg);
      return {
        status: 'error',
        httpStatus: 502,
        errorCode: apiDisabled ? 'API_DISABLED' : 'INVALID_CREDENTIALS',
        message: apiDisabled
          ? 'Google Safe Browsing API is disabled for the configured project.'
          : 'Google Safe Browsing rejected the configured server credentials.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt,
      };
    }

    if (response.status === 400) {
      const keyInvalid = /api key not valid|invalid api key/i.test(providerMsg);
      return {
        status: 'error',
        httpStatus: keyInvalid ? 502 : 400,
        errorCode: keyInvalid ? 'INVALID_CREDENTIALS' : 'PROVIDER_BAD_REQUEST',
        message: keyInvalid
          ? 'Google Safe Browsing rejected the configured API key as invalid.'
          : 'Google Safe Browsing could not process this URL lookup request.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt,
      };
    }

    return {
      status: 'error',
      httpStatus: 502,
      errorCode: 'PROVIDER_ERROR',
      message: `Google Safe Browsing returned an error (HTTP ${response.status}).`,
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt,
    };
  }

  // Validate successful provider JSON shape strictly
  if (typeof parsedBody !== 'object' || parsedBody === null || Array.isArray(parsedBody)) {
    return {
      status: 'error',
      httpStatus: 502,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Malformed response object received from Google Safe Browsing.',
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt,
    };
  }

  const rawMatches = (parsedBody as { matches?: unknown }).matches;
  if (rawMatches !== undefined && !Array.isArray(rawMatches)) {
    return {
      status: 'error',
      httpStatus: 502,
      errorCode: 'MALFORMED_RESPONSE',
      message: 'Malformed threat matches field received from Google Safe Browsing.',
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt,
    };
  }

  if (!rawMatches || rawMatches.length === 0) {
    return {
      status: 'no_match',
      httpStatus: 200,
      message: 'No known threat found',
      disclaimer: 'This does not guarantee that the URL is safe.',
      provider: 'Google Safe Browsing v4',
      threatTypes: [],
      matches: [],
      checkedAt,
    };
  }

  const normalizedMatches: SafeBrowsingMatch[] = [];
  for (const item of rawMatches) {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof (item as { threatType?: unknown }).threatType !== 'string' ||
      !(item as { threatType: string }).threatType.trim()
    ) {
      return {
        status: 'error',
        httpStatus: 502,
        errorCode: 'MALFORMED_RESPONSE',
        message: 'Malformed threat match entry received from Google Safe Browsing.',
        provider: 'Google Safe Browsing v4',
        threatTypes: [],
        matches: [],
        checkedAt,
      };
    }

    const matchObj = item as {
      threatType: string;
      platformType?: unknown;
      threatEntryType?: unknown;
      cacheDuration?: unknown;
    };

    normalizedMatches.push({
      threatType: matchObj.threatType,
      platformType: typeof matchObj.platformType === 'string' ? matchObj.platformType : 'ANY_PLATFORM',
      threatEntryType:
        typeof matchObj.threatEntryType === 'string' ? matchObj.threatEntryType : 'URL',
      cacheDuration: typeof matchObj.cacheDuration === 'string' ? matchObj.cacheDuration : undefined,
    });
  }

  const uniqueThreatTypes = Array.from(new Set(normalizedMatches.map((m) => m.threatType)));

  return {
    status: 'threat_detected',
    httpStatus: 200,
    message: 'Potential threat detected',
    provider: 'Google Safe Browsing v4',
    threatTypes: uniqueThreatTypes,
    matches: normalizedMatches,
    advisoryAttribution: {
      text: 'Advisory provided by Google',
      url: 'https://developers.google.com/safe-browsing/v4/advisory',
    },
    checkedAt,
  };
}
