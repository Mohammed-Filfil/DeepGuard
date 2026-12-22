import { diffWordsWithSpace, Change } from 'diff';

export const MAX_COMPARISON_LENGTH = 10000;

export interface TextComparisonPart {
  value: string;
  added: boolean;
  removed: boolean;
}

export interface TextComparisonResult {
  status: 'identical' | 'different';
  message: string;
  parts: TextComparisonPart[];
  addedSegments: number;
  removedSegments: number;
  originalLength: number;
  modifiedLength: number;
  comparedAt: string;
}

export interface TextComparisonValidationError {
  status: 'error';
  message: string;
}

export type TextComparisonOutcome = TextComparisonResult | TextComparisonValidationError;

/**
 * Compares two plain-text strings locally in the browser using word-level diff
 * while preserving whitespace, punctuation, and line breaks.
 * Never executes HTML and never contacts any external service.
 */
export function compareTextsLocally(
  originalText: string,
  modifiedText: string,
  maxLength: number = MAX_COMPARISON_LENGTH
): TextComparisonOutcome {
  if (originalText.length === 0 && modifiedText.length === 0) {
    return {
      status: 'error',
      message: 'Please enter text in Original Text or Modified Text to compare.',
    };
  }

  if (originalText.length > maxLength && modifiedText.length > maxLength) {
    return {
      status: 'error',
      message: `Both Original Text and Modified Text exceed the ${maxLength.toLocaleString()}-character limit.`,
    };
  }

  if (originalText.length > maxLength) {
    return {
      status: 'error',
      message: `Original Text exceeds the maximum length of ${maxLength.toLocaleString()} characters.`,
    };
  }

  if (modifiedText.length > maxLength) {
    return {
      status: 'error',
      message: `Modified Text exceeds the maximum length of ${maxLength.toLocaleString()} characters.`,
    };
  }

  const comparedAt = new Date().toISOString();

  if (originalText === modifiedText) {
    return {
      status: 'identical',
      message: 'The texts are identical.',
      parts: [{ value: originalText, added: false, removed: false }],
      addedSegments: 0,
      removedSegments: 0,
      originalLength: originalText.length,
      modifiedLength: modifiedText.length,
      comparedAt,
    };
  }

  const rawParts: Change[] = diffWordsWithSpace(originalText, modifiedText);
  const parts: TextComparisonPart[] = rawParts.map((part) => ({
    value: part.value,
    added: Boolean(part.added),
    removed: Boolean(part.removed),
  }));

  const addedSegments = parts.filter((part) => part.added).length;
  const removedSegments = parts.filter((part) => part.removed).length;

  return {
    status: 'different',
    message: 'Differences detected between Original Text and Modified Text.',
    parts,
    addedSegments,
    removedSegments,
    originalLength: originalText.length,
    modifiedLength: modifiedText.length,
    comparedAt,
  };
}
