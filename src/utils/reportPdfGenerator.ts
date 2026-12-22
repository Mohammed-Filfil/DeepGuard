import { PDFDocument, PDFFont, PDFPage, rgb, RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  DeepGuardReportDocument,
  formatUtcTimestamp,
  ReportEntryRecord,
  ReportEntryStatus,
} from './reportSchema';

export interface ReportFontBytes {
  regular: Uint8Array;
  bold: Uint8Array;
  mono: Uint8Array;
}

let cachedBrowserFonts: ReportFontBytes | null = null;

async function fetchFontBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load PDF Unicode font (${url}): status ${res.status}`);
  }
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

export async function loadBrowserReportFonts(): Promise<ReportFontBytes> {
  if (cachedBrowserFonts) return cachedBrowserFonts;
  const [regular, bold, mono] = await Promise.all([
    fetchFontBytes('/fonts/DejaVuSans.ttf'),
    fetchFontBytes('/fonts/DejaVuSans-Bold.ttf'),
    fetchFontBytes('/fonts/DejaVuSansMono.ttf'),
  ]);
  cachedBrowserFonts = { regular, bold, mono };
  return cachedBrowserFonts;
}

const PAGE_WIDTH = 612; // US Letter
const PAGE_HEIGHT = 792;
const MARGIN_X = 46;
const MARGIN_TOP = 46;
const MARGIN_BOTTOM = 54;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 520pt

const COLORS = {
  navy: rgb(0.05, 0.09, 0.18),
  teal: rgb(0.06, 0.52, 0.49),
  tealSoft: rgb(0.92, 0.97, 0.96),
  slateBg: rgb(0.96, 0.97, 0.98),
  border: rgb(0.83, 0.86, 0.9),
  textPrimary: rgb(0.09, 0.13, 0.2),
  textMuted: rgb(0.35, 0.41, 0.5),
  emeraldText: rgb(0.04, 0.45, 0.3),
  emeraldBg: rgb(0.9, 0.97, 0.94),
  amberText: rgb(0.62, 0.36, 0.03),
  amberBg: rgb(0.99, 0.96, 0.89),
  redText: rgb(0.68, 0.14, 0.14),
  redBg: rgb(0.99, 0.92, 0.92),
  neutralText: rgb(0.28, 0.33, 0.41),
  neutralBg: rgb(0.93, 0.94, 0.96),
  white: rgb(1, 1, 1),
};

function statusColors(status: ReportEntryStatus): { bg: RGB; fg: RGB; label: string } {
  switch (status) {
    case 'completed':
      return { bg: COLORS.emeraldBg, fg: COLORS.emeraldText, label: 'COMPLETED' };
    case 'partial':
      return { bg: COLORS.amberBg, fg: COLORS.amberText, label: 'PARTIAL' };
    case 'unconfigured':
      return { bg: COLORS.amberBg, fg: COLORS.amberText, label: 'UNCONFIGURED' };
    case 'failed':
      return { bg: COLORS.redBg, fg: COLORS.redText, label: 'FAILED' };
    case 'skipped':
      return { bg: COLORS.neutralBg, fg: COLORS.neutralText, label: 'SKIPPED' };
  }
}

class FontSafeEncoder {
  private charSets = new WeakMap<PDFFont, Set<number>>();
  private caches = new WeakMap<PDFFont, Map<string, boolean>>();

  private getCharSet(font: PDFFont): Set<number> | null {
    const existing = this.charSets.get(font);
    if (existing) return existing;
    try {
      const codes = font.getCharacterSet();
      if (Array.isArray(codes) && codes.length > 0) {
        const set = new Set<number>(codes);
        this.charSets.set(font, set);
        return set;
      }
    } catch {
      // Fallback to encodeText probe below
    }
    return null;
  }

  sanitize(text: string, font: PDFFont): string {
    const charSet = this.getCharSet(font);
    let cache = this.caches.get(font);
    if (!cache) {
      cache = new Map<string, boolean>();
      this.caches.set(font, cache);
    }

    let out = '';
    for (const ch of text) {
      if (ch === '\n' || ch === '\r' || ch === '\t') {
        out += ch === '\t' ? '  ' : ch;
        continue;
      }
      const cp = ch.codePointAt(0);
      let supported = cache.get(ch);
      if (supported === undefined) {
        if (charSet && cp !== undefined && !charSet.has(cp)) {
          supported = false;
        } else {
          try {
            font.encodeText(ch);
            supported = true;
          } catch {
            supported = false;
          }
        }
        cache.set(ch, supported);
      }
      if (supported) {
        out += ch;
      } else {
        out += cp !== undefined ? `[U+${cp.toString(16).toUpperCase().padStart(4, '0')}]` : '?';
      }
    }
    return out;
  }
}

function wrapTextLines(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
  encoder: FontSafeEncoder
): string[] {
  const safe = encoder.sanitize(rawText.replace(/\r\n/g, '\n'), font);
  const paragraphs = safe.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const tokens = para.split(/(\s+)/);
    let currentLine = '';

    for (const token of tokens) {
      if (token === '') continue;
      const candidate = currentLine + token;
      const width = font.widthOfTextAtSize(candidate, fontSize);

      if (width <= maxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine.trim().length > 0) {
        lines.push(currentLine.trimEnd());
        currentLine = '';
      }

      const trimmedToken = token.trimStart();
      if (!trimmedToken) continue;

      if (font.widthOfTextAtSize(trimmedToken, fontSize) <= maxWidth) {
        currentLine = trimmedToken;
      } else {
        // Hard-wrap long unbroken tokens (hashes, URLs, continuous CJK/strings)
        let chunk = '';
        for (const ch of trimmedToken) {
          const nextChunk = chunk + ch;
          if (font.widthOfTextAtSize(nextChunk, fontSize) > maxWidth && chunk.length > 0) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        currentLine = chunk;
      }
    }

    if (currentLine.length > 0) {
      lines.push(currentLine.trimEnd());
    }
  }

  return lines.length > 0 ? lines : [''];
}

interface LayoutCursor {
  pdfDoc: PDFDocument;
  page: PDFPage;
  y: number;
  regular: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
  encoder: FontSafeEncoder;
}

function addNewPage(cursor: LayoutCursor): void {
  cursor.page = cursor.pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  cursor.y = PAGE_HEIGHT - MARGIN_TOP;
}

function ensureSpace(cursor: LayoutCursor, requiredHeight: number): void {
  if (cursor.y - requiredHeight < MARGIN_BOTTOM) {
    addNewPage(cursor);
  }
}

function drawLines(
  cursor: LayoutCursor,
  lines: string[],
  options: {
    x?: number;
    font: PDFFont;
    size: number;
    lineHeight?: number;
    color?: RGB;
    bulletPrefixFirstLine?: string;
    continuationIndent?: number;
  }
): void {
  const xBase = options.x ?? MARGIN_X;
  const lineHeight = options.lineHeight ?? options.size * 1.42;
  const color = options.color ?? COLORS.textPrimary;
  const indent = options.continuationIndent ?? 0;

  lines.forEach((line, idx) => {
    ensureSpace(cursor, lineHeight);
    const isFirst = idx === 0;
    const x = isFirst ? xBase : xBase + indent;

    if (isFirst && options.bulletPrefixFirstLine) {
      cursor.page.drawText(
        cursor.encoder.sanitize(options.bulletPrefixFirstLine, options.font),
        {
          x: xBase,
          y: cursor.y,
          size: options.size,
          font: options.font,
          color,
        }
      );
      cursor.page.drawText(line, {
        x: xBase + indent,
        y: cursor.y,
        size: options.size,
        font: options.font,
        color,
      });
    } else {
      cursor.page.drawText(line, {
        x,
        y: cursor.y,
        size: options.size,
        font: options.font,
        color,
      });
    }
    cursor.y -= lineHeight;
  });
}

function drawLabeledParagraph(
  cursor: LayoutCursor,
  heading: string,
  items: string[],
  options?: { mono?: boolean; emptyText?: string }
): void {
  if (items.length === 0 && !options?.emptyText) return;

  ensureSpace(cursor, 26);
  cursor.page.drawText(cursor.encoder.sanitize(heading, cursor.bold), {
    x: MARGIN_X,
    y: cursor.y,
    size: 9.5,
    font: cursor.bold,
    color: COLORS.textPrimary,
  });
  cursor.y -= 14;

  const font = options?.mono ? cursor.mono : cursor.regular;
  const fontSize = options?.mono ? 8.2 : 9;
  const bulletIndent = 12;

  if (items.length === 0 && options?.emptyText) {
    const wrapped = wrapTextLines(
      options.emptyText,
      cursor.regular,
      9,
      CONTENT_WIDTH - 8,
      cursor.encoder
    );
    drawLines(cursor, wrapped, {
      x: MARGIN_X + 6,
      font: cursor.regular,
      size: 9,
      color: COLORS.textMuted,
    });
    cursor.y -= 4;
    return;
  }

  for (const item of items) {
    const wrapped = wrapTextLines(
      item,
      font,
      fontSize,
      CONTENT_WIDTH - bulletIndent - 6,
      cursor.encoder
    );
    drawLines(cursor, wrapped, {
      x: MARGIN_X + 6,
      font,
      size: fontSize,
      lineHeight: fontSize * 1.42,
      color: COLORS.textPrimary,
      bulletPrefixFirstLine: '•',
      continuationIndent: bulletIndent,
    });
    cursor.y -= 2;
  }
  cursor.y -= 4;
}

function drawEntrySection(cursor: LayoutCursor, entry: ReportEntryRecord, index: number): void {
  const badge = statusColors(entry.status);
  const badgeFontSize = 7.5;
  const badgeTextWidth = cursor.bold.widthOfTextAtSize(badge.label, badgeFontSize);
  const badgeWidth = badgeTextWidth + 14;
  const titleMaxW = CONTENT_WIDTH - badgeWidth - 26;
  const titleLines = wrapTextLines(
    `${index + 1}. ${entry.featureName}`,
    cursor.bold,
    11,
    titleMaxW,
    cursor.encoder
  );
  const extraTitleHeight = Math.max(0, titleLines.length - 1) * 14;
  const headerBarHeight = 40 + extraTitleHeight;

  ensureSpace(cursor, headerBarHeight + 78);

  // Entry Header Bar
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y - headerBarHeight + 10,
    width: CONTENT_WIDTH,
    height: headerBarHeight,
    color: COLORS.slateBg,
    borderColor: COLORS.border,
    borderWidth: 0.75,
  });

  const badgeX = MARGIN_X + CONTENT_WIDTH - badgeWidth - 10;

  cursor.page.drawRectangle({
    x: badgeX,
    y: cursor.y - 11,
    width: badgeWidth,
    height: 16,
    color: badge.bg,
    borderColor: badge.fg,
    borderWidth: 0.5,
  });
  cursor.page.drawText(badge.label, {
    x: badgeX + 7,
    y: cursor.y - 6,
    size: badgeFontSize,
    font: cursor.bold,
    color: badge.fg,
  });

  let titleY = cursor.y - 5;
  for (const tLine of titleLines) {
    cursor.page.drawText(tLine, {
      x: MARGIN_X + 10,
      y: titleY,
      size: 11,
      font: cursor.bold,
      color: COLORS.navy,
    });
    titleY -= 14;
  }

  const semText = cursor.encoder.sanitize(
    `Result Type: ${entry.semanticLabel}  |  Workspace: ${entry.workspace.toUpperCase()}`,
    cursor.regular
  );
  cursor.page.drawText(semText, {
    x: MARGIN_X + 10,
    y: cursor.y - 21 - extraTitleHeight,
    size: 8,
    font: cursor.regular,
    color: COLORS.textMuted,
  });

  cursor.y -= headerBarHeight + 6;

  // Timing, Provider & Input Metadata Rows
  const metaRows: Array<{ label: string; value: string; mono?: boolean }> = [
    {
      label: 'Analysis Timestamp (UTC)',
      value: formatUtcTimestamp(entry.analysisTimestampUtc),
      mono: true,
    },
  ];
  if (entry.provider || entry.model) {
    const pm = [entry.provider, entry.model ? `model: ${entry.model}` : '']
      .filter(Boolean)
      .join(' · ');
    metaRows.push({ label: 'Provider / Model', value: pm, mono: true });
  }

  if (entry.input.kind === 'file') {
    const dimNote = entry.input.dimensions
      ? ` · ${entry.input.dimensions.width} × ${entry.input.dimensions.height} px`
      : '';
    metaRows.push({
      label: 'Original Uploaded File',
      value: `${entry.input.filename} (${entry.input.sizeBytes.toLocaleString()} bytes · ${entry.input.mimeType}${dimNote})`,
      mono: true,
    });
    metaRows.push({
      label: 'Original File SHA-256',
      value: entry.input.originalSha256,
      mono: true,
    });
  } else {
    const charNote =
      typeof entry.input.charCount === 'number'
        ? ` (${entry.input.charCount.toLocaleString()} chars)`
        : '';
    metaRows.push({
      label: entry.input.kind === 'url' ? 'Analyzed URL Input' : 'Analyzed Input',
      value: `${entry.input.summaryLabel}${charNote}`,
      mono: entry.input.kind === 'url',
    });
    if (entry.input.inputSha256) {
      metaRows.push({
        label: 'Input String SHA-256 (not a file hash)',
        value: entry.input.inputSha256,
        mono: true,
      });
    }
  }

  for (const row of metaRows) {
    const labelW = 166;
    const valMaxW = CONTENT_WIDTH - labelW - 14;
    const valFont = row.mono ? cursor.mono : cursor.regular;
    const valSize = row.mono ? 8 : 8.5;
    const labelSize = 8.5;
    const labelLines = wrapTextLines(
      `${row.label}:`,
      cursor.bold,
      labelSize,
      labelW - 14,
      cursor.encoder
    );
    const valLines = wrapTextLines(row.value, valFont, valSize, valMaxW, cursor.encoder);
    const rowHeight = Math.max(
      13,
      labelLines.length * (labelSize * 1.38),
      valLines.length * (valSize * 1.38)
    );

    ensureSpace(cursor, rowHeight + 2);
    let labelY = cursor.y;
    for (const lLine of labelLines) {
      cursor.page.drawText(lLine, {
        x: MARGIN_X + 6,
        y: labelY,
        size: labelSize,
        font: cursor.bold,
        color: COLORS.textMuted,
      });
      labelY -= labelSize * 1.38;
    }

    let lineY = cursor.y;
    for (const vLine of valLines) {
      cursor.page.drawText(vLine, {
        x: MARGIN_X + labelW,
        y: lineY,
        size: valSize,
        font: valFont,
        color: COLORS.textPrimary,
      });
      lineY -= valSize * 1.38;
    }
    cursor.y -= rowHeight + 3;
  }

  cursor.y -= 4;

  // Summary
  if (entry.summary.trim()) {
    ensureSpace(cursor, 24);
    cursor.page.drawText('Summary', {
      x: MARGIN_X,
      y: cursor.y,
      size: 9.5,
      font: cursor.bold,
      color: COLORS.textPrimary,
    });
    cursor.y -= 13;
    const summaryLines = wrapTextLines(
      entry.summary,
      cursor.regular,
      9,
      CONTENT_WIDTH - 8,
      cursor.encoder
    );
    drawLines(cursor, summaryLines, {
      x: MARGIN_X + 6,
      font: cursor.regular,
      size: 9,
      color: COLORS.textPrimary,
    });
    cursor.y -= 6;
  }

  drawLabeledParagraph(cursor, 'Findings', entry.findings);
  drawLabeledParagraph(cursor, 'Supporting Evidence', entry.evidence, { mono: true });
  drawLabeledParagraph(cursor, 'Scope & Limitations', entry.limitations);

  if (entry.nonRunReasons && entry.nonRunReasons.length > 0) {
    drawLabeledParagraph(cursor, 'Checks Not Completed / Reason', entry.nonRunReasons);
  }

  // Divider below entry
  ensureSpace(cursor, 14);
  cursor.page.drawLine({
    start: { x: MARGIN_X, y: cursor.y },
    end: { x: MARGIN_X + CONTENT_WIDTH, y: cursor.y },
    thickness: 0.6,
    color: COLORS.border,
  });
  cursor.y -= 16;
}

export async function generateDeepGuardReportPdf(
  report: DeepGuardReportDocument,
  customFonts?: ReportFontBytes
): Promise<Uint8Array> {
  const fonts = customFonts ?? (await loadBrowserReportFonts());
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  pdfDoc.setTitle(report.reportTitle);
  pdfDoc.setSubject('DeepGuard Informational Analysis Summary');
  pdfDoc.setCreator('DeepGuard');
  pdfDoc.setProducer('pdf-lib + @pdf-lib/fontkit');

  const regular = await pdfDoc.embedFont(fonts.regular, { subset: true });
  const bold = await pdfDoc.embedFont(fonts.bold, { subset: true });
  const mono = await pdfDoc.embedFont(fonts.mono, { subset: true });
  const encoder = new FontSafeEncoder();

  const firstPage = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const cursor: LayoutCursor = {
    pdfDoc,
    page: firstPage,
    y: PAGE_HEIGHT - MARGIN_TOP,
    regular,
    bold,
    mono,
    encoder,
  };

  // Top Header Banner
  const titleLines = wrapTextLines(
    report.reportTitle,
    cursor.bold,
    14,
    CONTENT_WIDTH - 24,
    encoder
  );
  const extraBannerHeight = Math.max(0, titleLines.length - 1) * 16;
  const bannerHeight = 62 + extraBannerHeight;
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y - bannerHeight + 14,
    width: CONTENT_WIDTH,
    height: bannerHeight,
    color: COLORS.navy,
  });
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y - bannerHeight + 14,
    width: 5,
    height: bannerHeight,
    color: COLORS.teal,
  });

  let bannerTitleY = cursor.y - 6;
  for (const tLine of titleLines) {
    cursor.page.drawText(tLine, {
      x: MARGIN_X + 14,
      y: bannerTitleY,
      size: 14,
      font: cursor.bold,
      color: COLORS.white,
    });
    bannerTitleY -= 16;
  }

  cursor.page.drawText(
    encoder.sanitize(
      'Informational Technical Summary — Not a Certified or Official Forensic Determination',
      cursor.regular
    ),
    {
      x: MARGIN_X + 14,
      y: cursor.y - 22 - extraBannerHeight,
      size: 8.5,
      font: cursor.regular,
      color: rgb(0.75, 0.85, 0.9),
    }
  );

  cursor.page.drawText(
    encoder.sanitize(
      `Report Generated (UTC): ${formatUtcTimestamp(report.reportGeneratedAtUtc)}  |  Checks Included: ${report.entries.length}`,
      cursor.mono
    ),
    {
      x: MARGIN_X + 14,
      y: cursor.y - 38 - extraBannerHeight,
      size: 8,
      font: cursor.mono,
      color: rgb(0.55, 0.9, 0.87),
    }
  );

  cursor.y -= bannerHeight + 10;

  // Global Disclosures & Methodology Box
  const noticeLineSet: string[] = [];
  for (const notice of report.globalNotices) {
    const wrapped = wrapTextLines(`• ${notice}`, cursor.regular, 8.2, CONTENT_WIDTH - 20, encoder);
    noticeLineSet.push(...wrapped);
  }
  const noticeBoxHeight = noticeLineSet.length * 11.4 + 22;
  ensureSpace(cursor, noticeBoxHeight + 8);
  cursor.page.drawRectangle({
    x: MARGIN_X,
    y: cursor.y - noticeBoxHeight + 12,
    width: CONTENT_WIDTH,
    height: noticeBoxHeight,
    color: COLORS.tealSoft,
    borderColor: COLORS.teal,
    borderWidth: 0.6,
  });
  cursor.page.drawText('Methodological Notices & Privacy Scope', {
    x: MARGIN_X + 10,
    y: cursor.y - 4,
    size: 9.5,
    font: cursor.bold,
    color: COLORS.navy,
  });
  let ny = cursor.y - 18;
  for (const nl of noticeLineSet) {
    cursor.page.drawText(nl, {
      x: MARGIN_X + 10,
      y: ny,
      size: 8.2,
      font: cursor.regular,
      color: COLORS.textPrimary,
    });
    ny -= 11.4;
  }
  cursor.y -= noticeBoxHeight + 12;

  // Analysis Entries
  if (report.entries.length === 0) {
    const emptyLines = wrapTextLines(
      'No analysis checks were recorded for this report.',
      cursor.regular,
      10,
      CONTENT_WIDTH,
      encoder
    );
    drawLines(cursor, emptyLines, { font: cursor.regular, size: 10, color: COLORS.textMuted });
  } else {
    report.entries.forEach((entry, idx) => {
      drawEntrySection(cursor, entry, idx);
    });
  }

  // Checks Not Run / Incomplete / Failed Section
  if (report.notRunChecks.length > 0) {
    ensureSpace(cursor, 42);
    cursor.page.drawText('Checks Not Run, Failed, Unconfigured, or Excluded', {
      x: MARGIN_X,
      y: cursor.y,
      size: 11,
      font: cursor.bold,
      color: COLORS.navy,
    });
    cursor.y -= 16;

    for (const item of report.notRunChecks) {
      const text = `${item.featureName}: ${item.reason}`;
      const wrapped = wrapTextLines(
        text,
        cursor.regular,
        8.5,
        CONTENT_WIDTH - 16,
        encoder
      );
      drawLines(cursor, wrapped, {
        x: MARGIN_X + 4,
        font: cursor.regular,
        size: 8.5,
        lineHeight: 12,
        color: COLORS.textMuted,
        bulletPrefixFirstLine: '•',
        continuationIndent: 11,
      });
      cursor.y -= 2;
    }
  }

  // Add Footers with Page Numbers to Every Page
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  const footerLeft = encoder.sanitize(
    `DeepGuard Informational Analysis Report · Generated ${formatUtcTimestamp(report.reportGeneratedAtUtc)}`,
    regular
  );

  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: 34 },
      end: { x: MARGIN_X + CONTENT_WIDTH, y: 34 },
      thickness: 0.5,
      color: COLORS.border,
    });
    p.drawText(footerLeft, {
      x: MARGIN_X,
      y: 22,
      size: 7.5,
      font: regular,
      color: COLORS.textMuted,
    });
    const pageStr = `Page ${idx + 1} of ${totalPages}`;
    const pageStrW = mono.widthOfTextAtSize(pageStr, 7.5);
    p.drawText(pageStr, {
      x: PAGE_WIDTH - MARGIN_X - pageStrW,
      y: 22,
      size: 7.5,
      font: mono,
      color: COLORS.textMuted,
    });
  });

  return pdfDoc.save();
}

export function buildSafeReportFilename(prefix: string, generatedAtIso: string): string {
  const safePrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'deepguard';
  const dateStamp = generatedAtIso.replace(/[:.]/g, '-').slice(0, 19);
  return `${safePrefix}-report-${dateStamp}Z.pdf`;
}

export function triggerPdfDownload(pdfBytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(pdfBytes.length);
  copy.set(pdfBytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
