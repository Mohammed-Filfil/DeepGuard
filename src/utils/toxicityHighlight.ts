import { ToxicityCategory, ToxicityFinding } from '../types';

export interface HighlightedTextSegment {
  text: string;
  highlighted: boolean;
  categories: ToxicityCategory[];
}

/**
 * Splits plain text into ordered segments marking exact verbatim occurrences
 * of toxicity finding quotes. Pure plain-text slicing; never interprets HTML.
 */
export function buildHighlightedTextSegments(
  sourceText: string,
  findings: ToxicityFinding[]
): HighlightedTextSegment[] {
  if (!sourceText) return [];
  if (findings.length === 0) {
    return [{ text: sourceText, highlighted: false, categories: [] }];
  }

  interface Span {
    start: number;
    end: number;
    category: ToxicityCategory;
  }

  const rawSpans: Span[] = [];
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

  const merged: Array<{ start: number; end: number; categories: ToxicityCategory[] }> = [];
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

  const segments: HighlightedTextSegment[] = [];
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
