import { createWorker } from 'tesseract.js';
import { MAX_PHISHING_TEXT_LENGTH } from './phishingClient';

export interface ScreenshotOcrResult {
  status: 'ok' | 'empty' | 'error';
  text: string;
  charCount: number;
  exceedsPhishingLimit: boolean;
  message: string;
  extractedAt: string;
}

export async function runEnglishScreenshotOcr(
  file: File,
  onProgress?: (progressPercent: number, statusLabel: string) => void
): Promise<ScreenshotOcrResult> {
  const extractedAt = new Date().toISOString();

  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    worker = await createWorker('eng', undefined, {
      logger: (info) => {
        if (onProgress && typeof info.progress === 'number') {
          const pct = Math.max(0, Math.min(100, Math.round(info.progress * 100)));
          onProgress(pct, info.status || 'Processing OCR');
        }
      },
    });

    const { data } = await worker.recognize(file);
    const normalizedText = (data?.text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (!normalizedText) {
      return {
        status: 'empty',
        text: '',
        charCount: 0,
        exceedsPhishingLimit: false,
        message:
          'No readable English text was detected in this image. You can type or paste visible text manually below if needed.',
        extractedAt: new Date().toISOString(),
      };
    }

    const exceedsPhishingLimit = normalizedText.length > MAX_PHISHING_TEXT_LENGTH;
    return {
      status: 'ok',
      text: normalizedText,
      charCount: normalizedText.length,
      exceedsPhishingLimit,
      message: exceedsPhishingLimit
        ? `Extracted ${normalizedText.length.toLocaleString()} characters. Review and shorten or select an excerpt of up to ${MAX_PHISHING_TEXT_LENGTH.toLocaleString()} characters before running phishing analysis.`
        : `Extracted ${normalizedText.length.toLocaleString()} characters locally in your browser. Review and correct any OCR inaccuracies before running external phishing analysis.`,
      extractedAt: new Date().toISOString(),
    };
  } catch (err: unknown) {
    const msg =
      err instanceof Error
        ? err.message
        : 'OCR failed to process this image. Ensure the image is legible and language assets can be loaded.';
    return {
      status: 'error',
      text: '',
      charCount: 0,
      exceedsPhishingLimit: false,
      message: msg,
      extractedAt,
    };
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Ignore worker termination cleanup errors
      }
    }
  }
}
