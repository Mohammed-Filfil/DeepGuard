import { getDocument, GlobalWorkerOptions, VerbosityLevel } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractHttpUrlsFromText } from './phishingClient';

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_PDF_PAGES_TO_SCAN = 20;
export const MAX_PDF_EXTRACTED_CHARS = 50000;
export const MAX_PDF_LINKS = 50;

let workerConfigured = false;

function ensurePdfWorkerConfigured() {
  if (!workerConfigured) {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export interface PdfExtractedLink {
  url: string;
  source: 'annotation' | 'text';
  pageNumber?: number;
}

export interface PdfExtractionResult {
  status: 'ok' | 'no_text' | 'error';
  message: string;
  extractedAt: string;
  totalPages: number;
  pagesScanned: number;
  pagesTruncated: boolean;
  textTruncated: boolean;
  extractedText: string;
  charCount: number;
  links: PdfExtractedLink[];
  totalLinksFound: number;
  linksTruncated: boolean;
  limitations: string[];
}

function normalizeHttpHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || parsed.username !== '' || parsed.password !== '') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export async function extractPdfTextAndLinksLocally(
  file: File
): Promise<PdfExtractionResult> {
  const extractedAt = new Date().toISOString();
  const baseLimitations = [
    'Targets text-based PDFs only. Scanned or image-only PDFs require OCR and will not yield text.',
    'Text and link extraction can be incomplete for complex layouts, form XObjects, or obfuscated PDF structures.',
    `Extraction is bounded to the first ${MAX_PDF_PAGES_TO_SCAN} pages and ${MAX_PDF_EXTRACTED_CHARS.toLocaleString()} characters.`,
    'Embedded JavaScript and interactive actions are never executed.',
  ];

  if (file.size === 0) {
    return {
      status: 'error',
      message: 'The selected PDF file is empty.',
      extractedAt,
      totalPages: 0,
      pagesScanned: 0,
      pagesTruncated: false,
      textTruncated: false,
      extractedText: '',
      charCount: 0,
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      limitations: baseLimitations,
    };
  }

  if (file.size > MAX_PDF_BYTES) {
    return {
      status: 'error',
      message: `PDF exceeds the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB).`,
      extractedAt,
      totalPages: 0,
      pagesScanned: 0,
      pagesTruncated: false,
      textTruncated: false,
      extractedText: '',
      charCount: 0,
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      limitations: baseLimitations,
    };
  }

  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch {
    return {
      status: 'error',
      message: 'Failed to read PDF bytes in the browser.',
      extractedAt,
      totalPages: 0,
      pagesScanned: 0,
      pagesTruncated: false,
      textTruncated: false,
      extractedText: '',
      charCount: 0,
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      limitations: baseLimitations,
    };
  }

  const bytes = new Uint8Array(arrayBuffer);
  const headerSlice = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (!headerSlice.includes('%PDF-')) {
    return {
      status: 'error',
      message: 'The selected file does not contain a valid %PDF- header.',
      extractedAt,
      totalPages: 0,
      pagesScanned: 0,
      pagesTruncated: false,
      textTruncated: false,
      extractedText: '',
      charCount: 0,
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      limitations: baseLimitations,
    };
  }

  ensurePdfWorkerConfigured();

  let loadingTask: ReturnType<typeof getDocument> | null = null;
  let pdfDoc: Awaited<ReturnType<typeof getDocument>['promise']> | null = null;
  try {
    loadingTask = getDocument({
      data: bytes,
      enableXfa: false,
      disableAutoFetch: true,
      disableStream: true,
      disableRange: true,
      verbosity: VerbosityLevel.ERRORS,
    });
    pdfDoc = await loadingTask.promise;

    const totalPages = pdfDoc.numPages;
    const pagesToScan = Math.min(totalPages, MAX_PDF_PAGES_TO_SCAN);
    const pagesTruncated = totalPages > MAX_PDF_PAGES_TO_SCAN;

    const pageTexts: string[] = [];
    let currentCharLength = 0;
    let textTruncated = false;

    const linkMap = new Map<string, PdfExtractedLink>();

    for (let pageNum = 1; pageNum <= pagesToScan; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);

      // Extract URI link annotations safely without opening links
      try {
        const annotations = await page.getAnnotations({ intent: 'display' });
        for (const ann of annotations) {
          if (ann && typeof ann === 'object') {
            const candidate = normalizeHttpHref(
              (ann as { url?: unknown; unsafeUrl?: unknown }).url ??
                (ann as { unsafeUrl?: unknown }).unsafeUrl
            );
            if (candidate && !linkMap.has(candidate)) {
              linkMap.set(candidate, {
                url: candidate,
                source: 'annotation',
                pageNumber: pageNum,
              });
            }
          }
        }
      } catch {
        // Continue if annotations fail on a specific page
      }

      if (!textTruncated) {
        try {
          const textContent = await page.getTextContent();
          const lineChunks: string[] = [];
          for (const item of textContent.items) {
            if (item && typeof item === 'object' && 'str' in item) {
              const str = typeof item.str === 'string' ? item.str : '';
              if (str) {
                lineChunks.push(str);
              }
              if ('hasEOL' in item && item.hasEOL) {
                lineChunks.push('\n');
              } else if (str) {
                lineChunks.push(' ');
              }
            }
          }

          const pageStr = lineChunks
            .join('')
            .replace(/[ \t]+\n/g, '\n')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();

          if (pageStr) {
            const remaining = MAX_PDF_EXTRACTED_CHARS - currentCharLength;
            if (pageStr.length > remaining) {
              pageTexts.push(pageStr.slice(0, Math.max(0, remaining)));
              currentCharLength = MAX_PDF_EXTRACTED_CHARS;
              textTruncated = true;
            } else {
              pageTexts.push(pageStr);
              currentCharLength += pageStr.length + 2;
            }
          }
        } catch {
          // Continue if text extraction fails on a page
        }
      }
    }

    const combinedText = pageTexts.join('\n\n').trim();

    // Also extract plain-text HTTP/HTTPS URLs from extracted PDF text
    const textUrls = extractHttpUrlsFromText(combinedText, MAX_PDF_LINKS * 2);
    for (const url of textUrls.urls) {
      if (!linkMap.has(url)) {
        linkMap.set(url, {
          url,
          source: 'text',
        });
      }
    }

    const allLinks = Array.from(linkMap.values());
    const boundedLinks = allLinks.slice(0, MAX_PDF_LINKS);

    if (!combinedText && allLinks.length === 0) {
      return {
        status: 'no_text',
        message:
          'No selectable text or HTTP/HTTPS link annotations were found. Scanned or image-only PDFs require OCR before text inspection.',
        extractedAt: new Date().toISOString(),
        totalPages,
        pagesScanned: pagesToScan,
        pagesTruncated,
        textTruncated,
        extractedText: '',
        charCount: 0,
        links: [],
        totalLinksFound: 0,
        linksTruncated: false,
        limitations: baseLimitations,
      };
    }

    const partialNotes: string[] = [];
    if (pagesTruncated) {
      partialNotes.push(`scanned ${pagesToScan} of ${totalPages} pages`);
    }
    if (textTruncated) {
      partialNotes.push(`text capped at ${MAX_PDF_EXTRACTED_CHARS.toLocaleString()} characters`);
    }

    return {
      status: 'ok',
      message:
        partialNotes.length > 0
          ? `Partial extraction completed (${partialNotes.join('; ')}). Review the extracted text and links below before running external analysis.`
          : `Extracted ${combinedText.length.toLocaleString()} characters and ${allLinks.length} unique HTTP/HTTPS link(s) across ${pagesToScan} page(s).`,
      extractedAt: new Date().toISOString(),
      totalPages,
      pagesScanned: pagesToScan,
      pagesTruncated,
      textTruncated,
      extractedText: combinedText,
      charCount: combinedText.length,
      links: boundedLinks,
      totalLinksFound: allLinks.length,
      linksTruncated: allLinks.length > MAX_PDF_LINKS,
      limitations: baseLimitations,
    };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Unable to parse PDF document.';
    const isPassword = /password/i.test(rawMsg);
    return {
      status: 'error',
      message: isPassword
        ? 'This PDF is password-protected or encrypted and cannot be extracted locally.'
        : `Could not extract content from this PDF: ${rawMsg}`,
      extractedAt: new Date().toISOString(),
      totalPages: 0,
      pagesScanned: 0,
      pagesTruncated: false,
      textTruncated: false,
      extractedText: '',
      charCount: 0,
      links: [],
      totalLinksFound: 0,
      linksTruncated: false,
      limitations: baseLimitations,
    };
  } finally {
    if (pdfDoc) {
      try {
        await pdfDoc.cleanup();
      } catch {
        // Ignore cleanup errors
      }
    }
    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
