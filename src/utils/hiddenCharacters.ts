export const MAX_HIDDEN_CHAR_TEXT_LENGTH = 10000;

export interface HiddenCharDefinition {
  codePoint: number;
  hex: string;
  name: string;
  shortLabel: string;
  category: 'Invisible / Formatting' | 'Bidirectional Control';
}

const HIDDEN_CHAR_CATALOG: Record<number, HiddenCharDefinition> = {
  0x200b: {
    codePoint: 0x200b,
    hex: 'U+200B',
    name: 'Zero Width Space',
    shortLabel: 'ZWSP',
    category: 'Invisible / Formatting',
  },
  0x200c: {
    codePoint: 0x200c,
    hex: 'U+200C',
    name: 'Zero Width Non-Joiner',
    shortLabel: 'ZWNJ',
    category: 'Invisible / Formatting',
  },
  0x200d: {
    codePoint: 0x200d,
    hex: 'U+200D',
    name: 'Zero Width Joiner',
    shortLabel: 'ZWJ',
    category: 'Invisible / Formatting',
  },
  0x2060: {
    codePoint: 0x2060,
    hex: 'U+2060',
    name: 'Word Joiner',
    shortLabel: 'WJ',
    category: 'Invisible / Formatting',
  },
  0xfeff: {
    codePoint: 0xfeff,
    hex: 'U+FEFF',
    name: 'Zero Width No-Break Space (BOM)',
    shortLabel: 'BOM/ZWNBSP',
    category: 'Invisible / Formatting',
  },
  0x00ad: {
    codePoint: 0x00ad,
    hex: 'U+00AD',
    name: 'Soft Hyphen',
    shortLabel: 'SHY',
    category: 'Invisible / Formatting',
  },
  0x00a0: {
    codePoint: 0x00a0,
    hex: 'U+00A0',
    name: 'No-Break Space',
    shortLabel: 'NBSP',
    category: 'Invisible / Formatting',
  },
  0x061c: {
    codePoint: 0x061c,
    hex: 'U+061C',
    name: 'Arabic Letter Mark',
    shortLabel: 'ALM',
    category: 'Bidirectional Control',
  },
  0x200e: {
    codePoint: 0x200e,
    hex: 'U+200E',
    name: 'Left-to-Right Mark',
    shortLabel: 'LRM',
    category: 'Bidirectional Control',
  },
  0x200f: {
    codePoint: 0x200f,
    hex: 'U+200F',
    name: 'Right-to-Left Mark',
    shortLabel: 'RLM',
    category: 'Bidirectional Control',
  },
  0x202a: {
    codePoint: 0x202a,
    hex: 'U+202A',
    name: 'Left-to-Right Embedding',
    shortLabel: 'LRE',
    category: 'Bidirectional Control',
  },
  0x202b: {
    codePoint: 0x202b,
    hex: 'U+202B',
    name: 'Right-to-Left Embedding',
    shortLabel: 'RLE',
    category: 'Bidirectional Control',
  },
  0x202c: {
    codePoint: 0x202c,
    hex: 'U+202C',
    name: 'Pop Directional Formatting',
    shortLabel: 'PDF',
    category: 'Bidirectional Control',
  },
  0x202d: {
    codePoint: 0x202d,
    hex: 'U+202D',
    name: 'Left-to-Right Override',
    shortLabel: 'LRO',
    category: 'Bidirectional Control',
  },
  0x202e: {
    codePoint: 0x202e,
    hex: 'U+202E',
    name: 'Right-to-Left Override',
    shortLabel: 'RLO',
    category: 'Bidirectional Control',
  },
  0x2066: {
    codePoint: 0x2066,
    hex: 'U+2066',
    name: 'Left-to-Right Isolate',
    shortLabel: 'LRI',
    category: 'Bidirectional Control',
  },
  0x2067: {
    codePoint: 0x2067,
    hex: 'U+2067',
    name: 'Right-to-Left Isolate',
    shortLabel: 'RLI',
    category: 'Bidirectional Control',
  },
  0x2068: {
    codePoint: 0x2068,
    hex: 'U+2068',
    name: 'First Strong Isolate',
    shortLabel: 'FSI',
    category: 'Bidirectional Control',
  },
  0x2069: {
    codePoint: 0x2069,
    hex: 'U+2069',
    name: 'Pop Directional Isolate',
    shortLabel: 'PDI',
    category: 'Bidirectional Control',
  },
};

export interface HiddenCharFinding {
  codePoint: number;
  hex: string;
  name: string;
  shortLabel: string;
  category: 'Invisible / Formatting' | 'Bidirectional Control';
  count: number;
  positions: number[];
}

export type SafePreviewToken =
  | {
      kind: 'text';
      value: string;
    }
  | {
      kind: 'control';
      hex: string;
      shortLabel: string;
      name: string;
      position: number;
    };

export interface HiddenCharInspectionResult {
  status: 'ok';
  totalCodePoints: number;
  totalUtf16Units: number;
  totalDetected: number;
  findings: HiddenCharDefinitionSummary[];
  previewTokens: SafePreviewToken[];
  safePreviewString: string;
  inspectedAt: string;
}

export type HiddenCharDefinitionSummary = HiddenCharFinding;

export type HiddenCharInspectionOutcome =
  | HiddenCharInspectionResult
  | {
      status: 'error';
      message: string;
    };

/**
 * Inspects plain text locally for invisible formatting and bidirectional control characters.
 * Iterates strictly by Unicode code points (handling surrogate pairs properly) and
 * constructs a safe preview with visible token replacements so bidi controls cannot reorder output.
 */
export function inspectHiddenCharacters(
  text: string,
  maxLength: number = MAX_HIDDEN_CHAR_TEXT_LENGTH
): HiddenCharInspectionOutcome {
  if (!text) {
    return {
      status: 'error',
      message: 'Please enter text in the input area above to inspect.',
    };
  }

  if (text.length > maxLength) {
    return {
      status: 'error',
      message: `Text exceeds the maximum length of ${maxLength.toLocaleString()} characters.`,
    };
  }

  const findingsMap = new Map<number, HiddenCharFinding>();
  const previewTokens: SafePreviewToken[] = [];
  const safeParts: string[] = [];
  let textBuffer = '';
  let codePointPos = 0;
  let totalDetected = 0;

  const flushTextBuffer = () => {
    if (textBuffer) {
      previewTokens.push({ kind: 'text', value: textBuffer });
      safeParts.push(textBuffer);
      textBuffer = '';
    }
  };

  // Iterating a string with for..of walks Unicode code points (surrogate pairs count as 1)
  for (const char of text) {
    codePointPos += 1;
    const cp = char.codePointAt(0);
    const def = cp !== undefined ? HIDDEN_CHAR_CATALOG[cp] : undefined;

    if (def) {
      flushTextBuffer();
      totalDetected += 1;

      const labelText = `[${def.hex} ${def.shortLabel}]`;
      previewTokens.push({
        kind: 'control',
        hex: def.hex,
        shortLabel: def.shortLabel,
        name: def.name,
        position: codePointPos,
      });
      safeParts.push(labelText);

      const existing = findingsMap.get(def.codePoint);
      if (existing) {
        existing.count += 1;
        existing.positions.push(codePointPos);
      } else {
        findingsMap.set(def.codePoint, {
          ...def,
          count: 1,
          positions: [codePointPos],
        });
      }
    } else {
      textBuffer += char;
    }
  }

  flushTextBuffer();

  const findings = Array.from(findingsMap.values()).sort(
    (a, b) => a.positions[0] - b.positions[0]
  );

  return {
    status: 'ok',
    totalCodePoints: codePointPos,
    totalUtf16Units: text.length,
    totalDetected,
    findings,
    previewTokens,
    safePreviewString: safeParts.join(''),
    inspectedAt: new Date().toISOString(),
  };
}
