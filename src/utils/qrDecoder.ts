import jsQR from 'jsqr';

export const MAX_QR_SCAN_DIMENSION = 1600;

export type QrDecodeStatus = 'decoded' | 'not_found' | 'error';

export interface QrDecodeResult {
  status: QrDecodeStatus;
  rawText?: string;
  isHttpUrl: boolean;
  parsedProtocol?: string;
  parsedHostname?: string;
  message: string;
  decodedAt: string;
  scanDimensions?: {
    originalWidth: number;
    originalHeight: number;
    scannedWidth: number;
    scannedHeight: number;
    downscaled: boolean;
  };
}

export function classifyDecodedQrContent(rawText: string): {
  isHttpUrl: boolean;
  parsedProtocol?: string;
  parsedHostname?: string;
} {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { isHttpUrl: false };
  }

  try {
    const parsed = new URL(trimmed);
    const isHttp =
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname);
    if (!isHttp) {
      return { isHttpUrl: false };
    }
    return {
      isHttpUrl: true,
      parsedProtocol: parsed.protocol,
      parsedHostname: parsed.hostname,
    };
  } catch {
    return { isHttpUrl: false };
  }
}

export function decodeQrFromPixelData(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  scanDimensions?: QrDecodeResult['scanDimensions']
): QrDecodeResult {
  const decodedAt = new Date().toISOString();

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    pixels.length < width * height * 4
  ) {
    return {
      status: 'error',
      isHttpUrl: false,
      message: 'Unable to read valid pixel data from this image.',
      decodedAt,
      scanDimensions,
    };
  }

  try {
    const qr = jsQR(pixels, width, height, {
      inversionAttempts: 'attemptBoth',
    });

    if (!qr) {
      return {
        status: 'not_found',
        isHttpUrl: false,
        message: 'No readable QR code found. Try a clearer image.',
        decodedAt,
        scanDimensions,
      };
    }

    const classification = classifyDecodedQrContent(qr.data);

    return {
      status: 'decoded',
      rawText: qr.data,
      isHttpUrl: classification.isHttpUrl,
      parsedProtocol: classification.parsedProtocol,
      parsedHostname: classification.parsedHostname,
      message: classification.isHttpUrl
        ? 'Link extracted. Threat checking is not connected yet.'
        : 'QR code decoded. The content is not an HTTP/HTTPS URL.',
      decodedAt,
      scanDimensions,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Unexpected failure while decoding QR pixel data.';
    return {
      status: 'error',
      isHttpUrl: false,
      message: `QR decoding failed: ${errMsg}`,
      decodedAt,
      scanDimensions,
    };
  }
}

function loadBrowserImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          'Unable to decode this file as a valid browser image. The image may be corrupted or unsupported.'
        )
      );
    };

    img.src = objectUrl;
  });
}

export async function decodeQrFromImageFile(file: File): Promise<QrDecodeResult> {
  const decodedAt = new Date().toISOString();

  let img: HTMLImageElement;
  try {
    img = await loadBrowserImage(file);
  } catch (err) {
    return {
      status: 'error',
      isHttpUrl: false,
      message:
        err instanceof Error
          ? err.message
          : 'Unable to read pixel data from this image. The file may be corrupted or unsupported.',
      decodedAt,
    };
  }

  const originalWidth = img.naturalWidth;
  const originalHeight = img.naturalHeight;

  if (!originalWidth || !originalHeight) {
    return {
      status: 'error',
      isHttpUrl: false,
      message: 'Image decoded with zero width or height and cannot be scanned.',
      decodedAt,
    };
  }

  const maxSide = Math.max(originalWidth, originalHeight);
  const scale = maxSide > MAX_QR_SCAN_DIMENSION ? MAX_QR_SCAN_DIMENSION / maxSide : 1;
  const scannedWidth = Math.max(1, Math.round(originalWidth * scale));
  const scannedHeight = Math.max(1, Math.round(originalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = scannedWidth;
  canvas.height = scannedHeight;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      status: 'error',
      isHttpUrl: false,
      message: 'Browser 2D canvas context is unavailable for local QR decoding.',
      decodedAt,
    };
  }

  try {
    // Fill white background first so transparent PNG/WebP QR codes retain dark-on-light contrast
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, scannedWidth, scannedHeight);
    ctx.drawImage(img, 0, 0, scannedWidth, scannedHeight);

    const imageData = ctx.getImageData(0, 0, scannedWidth, scannedHeight);
    return decodeQrFromPixelData(imageData.data, scannedWidth, scannedHeight, {
      originalWidth,
      originalHeight,
      scannedWidth,
      scannedHeight,
      downscaled: scale < 1,
    });
  } catch (err) {
    return {
      status: 'error',
      isHttpUrl: false,
      message:
        err instanceof Error
          ? `Failed to extract image pixel data for QR decoding: ${err.message}`
          : 'Failed to extract image pixel data for QR decoding.',
      decodedAt,
    };
  }
}
