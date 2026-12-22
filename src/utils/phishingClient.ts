import {
  PhishingAnalysisResponse,
  PhishingCategory,
  PhishingFinding,
} from '../types';

export const MAX_PHISHING_TEXT_LENGTH = 5000;
export const MAX_SAFE_BROWSING_BATCH_URLS = 5;

const URL_IN_TEXT_REGEX = /https?:\/\/[^\s<>"'()[\]{}]+/gi;

function stripTrailingPunctuation(raw: string): string {
  return raw.replace(/[.,;:!?'"`)\]]+$/, '');
}

export function extractHttpUrlsFromText(
  text: string,
  maxUrls: number = 50
): { urls: string[]; totalFound: number; truncated: boolean } {
  if (!text) {
    return { urls: [], totalFound: 0, truncated: false };
  }
  const matches = text.match(URL_IN_TEXT_REGEX) || [];
  const seen = new Set<string>();
  const allValid: string[] = [];

  for (const raw of matches) {
    const cleaned = stripTrailingPunctuation(raw.trim());
    if (!cleaned) continue;
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      if (!parsed.hostname || parsed.username !== '' || parsed.password !== '') continue;
      if (!seen.has(parsed.href)) {
        seen.add(parsed.href);
        allValid.push(parsed.href);
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  return {
    urls: allValid.slice(0, maxUrls),
    totalFound: allValid.length,
    truncated: allValid.length > maxUrls,
  };
}

export async function analyzePhishingText(
  text: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; httpStatus: number; data: PhishingAnalysisResponse }> {
  const response = await fetch('/api/analyze/text/phishing', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ text }),
    signal,
  });

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const textPreview = await response.text();
    throw new Error(
      `Server returned unexpected response (status ${response.status}): ${textPreview.slice(0, 120)}...`
    );
  }

  const raw = (await response.json()) as Partial<PhishingAnalysisResponse>;
  const normalized: PhishingAnalysisResponse = {
    status: raw.status || 'error',
    analysisType: 'phishing',
    provider: 'Groq',
    model: raw.model || 'openai/gpt-oss-20b',
    isEnglish: raw.isEnglish,
    assessment: raw.assessment ?? null,
    explanation: raw.explanation,
    findings: Array.isArray(raw.findings) ? raw.findings : [],
    message: raw.message || `Server responded with status code ${response.status}.`,
    disclaimer: raw.disclaimer,
    errorCode: raw.errorCode,
    timestamp: raw.timestamp || new Date().toISOString(),
  };

  return {
    ok: response.ok,
    httpStatus: response.status,
    data: normalized,
  };
}

export interface PhishingHighlightedSegment {
  text: string;
  highlighted: boolean;
  categories: PhishingCategory[];
}

export function buildPhishingHighlightSegments(
  sourceText: string,
  findings: PhishingFinding[]
): PhishingHighlightedSegment[] {
  if (!sourceText) return [];
  if (findings.length === 0) {
    return [{ text: sourceText, highlighted: false, categories: [] }];
  }

  const rawSpans: Array<{ start: number; end: number; category: PhishingCategory }> = [];
  for (const finding of findings) {
    if (!finding.quote) continue;
    let searchFrom = 0;
    while (searchFrom < sourceText.length) {
      const idx = sourceText.indexOf(finding.quote, searchFrom);
      if (idx === -1) break;
      rawSpans.push({
        start: idx,
        end: idx + finding.quote.length,
        category: finding.category,
      });
      searchFrom = idx + finding.quote.length;
    }
  }

  if (rawSpans.length === 0) {
    return [{ text: sourceText, highlighted: false, categories: [] }];
  }

  rawSpans.sort((a, b) => a.start - b.start || b.end - a.end);

  const merged: Array<{ start: number; end: number; categories: PhishingCategory[] }> = [];
  for (const span of rawSpans) {
    const prev = merged[merged.length - 1];
    if (!prev || span.start >= prev.end) {
      merged.push({
        start: span.start,
        end: span.end,
        categories: [span.category],
      });
    } else {
      prev.end = Math.max(prev.end, span.end);
      if (!prev.categories.includes(span.category)) {
        prev.categories.push(span.category);
      }
    }
  }

  const segments: PhishingHighlightedSegment[] = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      segments.push({
        text: sourceText.slice(cursor, span.start),
        highlighted: false,
        categories: [],
      });
    }
    segments.push({
      text: sourceText.slice(span.start, span.end),
      highlighted: true,
      categories: span.categories,
    });
    cursor = span.end;
  }

  if (cursor < sourceText.length) {
    segments.push({
      text: sourceText.slice(cursor),
      highlighted: false,
      categories: [],
    });
  }

  return segments;
}
