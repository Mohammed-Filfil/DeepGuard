export interface SafeBrowsingMatchItem {
  threatType: string;
  platformType: string;
  threatEntryType: string;
  cacheDuration?: string;
}

export type UrlCheckApiStatus =
  | 'threat_detected'
  | 'no_match'
  | 'not_configured'
  | 'error';

export interface UrlCheckApiResponse {
  status: UrlCheckApiStatus;
  message: string;
  disclaimer?: string;
  errorCode?: string;
  provider?: string;
  threatTypes: string[];
  matches: SafeBrowsingMatchItem[];
  advisoryAttribution?: {
    text: string;
    url: string;
  };
  checkedAt: string;
}

export async function checkUrlSafety(
  url: string,
  signal?: AbortSignal
): Promise<UrlCheckApiResponse> {
  const response = await fetch('/api/url/check', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ url }),
    signal,
  });

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const textPreview = await response.text();
    throw new Error(
      `Server returned unexpected response (status ${response.status}): ${textPreview.slice(0, 120)}...`
    );
  }

  const data = (await response.json()) as Partial<UrlCheckApiResponse>;
  return {
    status: data.status || (response.ok ? 'error' : 'error'),
    message:
      data.message ||
      `URL check request returned status ${response.status}.`,
    disclaimer: data.disclaimer,
    errorCode: data.errorCode,
    provider: data.provider || 'Google Safe Browsing v4',
    threatTypes: Array.isArray(data.threatTypes) ? data.threatTypes : [],
    matches: Array.isArray(data.matches) ? data.matches : [],
    advisoryAttribution: data.advisoryAttribution,
    checkedAt: data.checkedAt || new Date().toISOString(),
  };
}
