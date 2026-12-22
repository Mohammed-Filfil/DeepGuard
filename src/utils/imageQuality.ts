export const MAX_QUALITY_MEASURE_SIDE = 1024;
export const LOW_RESOLUTION_SHORT_SIDE_PX = 480;
export const LOW_RESOLUTION_PIXELS = 300_000;
export const LOW_SHARPNESS_LAPLACIAN_VAR = 100;
export const DARK_MEAN_LUMINANCE_THRESHOLD = 50;
export const BRIGHT_MEAN_LUMINANCE_THRESHOLD = 210;
export const NEAR_BLACK_LUMINANCE_CUTOFF = 16;
export const NEAR_WHITE_LUMINANCE_CUTOFF = 240;
export const EXTREME_CLIPPING_PERCENT_THRESHOLD = 40;

export interface ImageQualityPixelMetrics {
  measuredWidth: number;
  measuredHeight: number;
  laplacianVariance: number;
  meanLuminance: number;
  nearBlackPercent: number;
  nearWhitePercent: number;
}

export interface ImageQualityNotice {
  id: 'low_resolution' | 'possible_blur' | 'possible_underexposure' | 'possible_overexposure';
  label: string;
  message: string;
}

export interface ImageQualityAssessmentResult {
  status: 'ok';
  originalWidth: number;
  originalHeight: number;
  measuredWidth: number;
  measuredHeight: number;
  wasDownscaled: boolean;
  laplacianVariance: number;
  meanLuminance: number;
  nearBlackPercent: number;
  nearWhitePercent: number;
  notices: ImageQualityNotice[];
  inspectedAt: string;
}

export type ImageQualityAssessmentOutcome =
  | ImageQualityAssessmentResult
  | { status: 'error'; message: string };

export function computeBoundedQualityDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxSide: number = MAX_QUALITY_MEASURE_SIDE
): { width: number; height: number; wasDownscaled: boolean } {
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: 0, height: 0, wasDownscaled: false };
  }
  const longest = Math.max(naturalWidth, naturalHeight);
  if (longest <= maxSide) {
    return {
      width: naturalWidth,
      height: naturalHeight,
      wasDownscaled: false,
    };
  }
  const scale = maxSide / longest;
  return {
    width: Math.max(3, Math.round(naturalWidth * scale)),
    height: Math.max(3, Math.round(naturalHeight * scale)),
    wasDownscaled: true,
  };
}

/**
 * Computes sharpness (variance of the 4-neighbor Laplacian on grayscale luminance),
 * mean luminance (0..255), and near-black / near-white pixel percentages from raw RGBA bytes.
 */
export function computeQualityMetricsFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): ImageQualityPixelMetrics {
  const totalPixels = width * height;
  if (width <= 0 || height <= 0 || rgba.length < totalPixels * 4) {
    throw new Error('Invalid pixel buffer provided for image quality measurement.');
  }

  const lum = new Float64Array(totalPixels);
  let lumSum = 0;
  let nearBlackCount = 0;
  let nearWhiteCount = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    const offset = i * 4;
    const r = rgba[offset];
    const g = rgba[offset + 1];
    const b = rgba[offset + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    lum[i] = y;
    lumSum += y;
    if (y < NEAR_BLACK_LUMINANCE_CUTOFF) nearBlackCount += 1;
    if (y > NEAR_WHITE_LUMINANCE_CUTOFF) nearWhiteCount += 1;
  }

  let laplacianVariance = 0;
  if (width >= 3 && height >= 3) {
    const interiorCount = (width - 2) * (height - 2);
    let sumLap = 0;
    let sumLapSq = 0;

    for (let y = 1; y < height - 1; y += 1) {
      const rowOffset = y * width;
      for (let x = 1; x < width - 1; x += 1) {
        const idx = rowOffset + x;
        // Standard 4-neighbor discrete Laplacian kernel [0,1,0; 1,-4,1; 0,1,0]
        const lap =
          lum[idx - width] +
          lum[idx - 1] +
          lum[idx + 1] +
          lum[idx + width] -
          4 * lum[idx];
        sumLap += lap;
        sumLapSq += lap * lap;
      }
    }

    const meanLap = sumLap / interiorCount;
    laplacianVariance = Math.max(0, sumLapSq / interiorCount - meanLap * meanLap);
  }

  return {
    measuredWidth: width,
    measuredHeight: height,
    laplacianVariance,
    meanLuminance: lumSum / totalPixels,
    nearBlackPercent: (nearBlackCount / totalPixels) * 100,
    nearWhitePercent: (nearWhiteCount / totalPixels) * 100,
  };
}

export function buildQualityHeuristicNotices(
  originalWidth: number,
  originalHeight: number,
  metrics: ImageQualityPixelMetrics
): ImageQualityNotice[] {
  const notices: ImageQualityNotice[] = [];
  const shortSide = Math.min(originalWidth, originalHeight);
  const totalPixels = originalWidth * originalHeight;

  if (shortSide < LOW_RESOLUTION_SHORT_SIDE_PX || totalPixels < LOW_RESOLUTION_PIXELS) {
    notices.push({
      id: 'low_resolution',
      label: 'Low Resolution Notice',
      message: `Original dimensions (${originalWidth.toLocaleString()} × ${originalHeight.toLocaleString()} px) fall below the experimental low-resolution heuristic (shortest side < ${LOW_RESOLUTION_SHORT_SIDE_PX} px or < ${LOW_RESOLUTION_PIXELS.toLocaleString()} total pixels). Small or downscaled images carry less visual detail.`,
    });
  }

  if (metrics.laplacianVariance < LOW_SHARPNESS_LAPLACIAN_VAR) {
    notices.push({
      id: 'possible_blur',
      label: 'Possible Blur / Low Edge Detail',
      message: `Laplacian variance (${metrics.laplacianVariance.toFixed(1)}) is below the experimental threshold (${LOW_SHARPNESS_LAPLACIAN_VAR}). This can indicate motion/focus blur or compression smoothing, though smooth graphics, skies, and solid backgrounds also score low.`,
    });
  }

  if (
    metrics.meanLuminance < DARK_MEAN_LUMINANCE_THRESHOLD ||
    metrics.nearBlackPercent > EXTREME_CLIPPING_PERCENT_THRESHOLD
  ) {
    notices.push({
      id: 'possible_underexposure',
      label: 'Possible Underexposure / Dark Scene',
      message: `Mean luminance is ${metrics.meanLuminance.toFixed(1)}/255 with ${metrics.nearBlackPercent.toFixed(1)}% near-black pixels (< ${NEAR_BLACK_LUMINANCE_CUTOFF}). Dark scenes or low-key photos naturally trigger this heuristic.`,
    });
  }

  if (
    metrics.meanLuminance > BRIGHT_MEAN_LUMINANCE_THRESHOLD ||
    metrics.nearWhitePercent > EXTREME_CLIPPING_PERCENT_THRESHOLD
  ) {
    notices.push({
      id: 'possible_overexposure',
      label: 'Possible Overexposure / Bright Highlights',
      message: `Mean luminance is ${metrics.meanLuminance.toFixed(1)}/255 with ${metrics.nearWhitePercent.toFixed(1)}% near-white pixels (> ${NEAR_WHITE_LUMINANCE_CUTOFF}). White document backgrounds or bright skies naturally trigger this heuristic.`,
    });
  }

  return notices;
}

/**
 * Decodes an image file locally via object URL + browser Canvas, measures bounded
 * sharpness and exposure metrics, and releases all decoded image/canvas resources.
 */
export async function assessImageQualityLocally(
  file: File
): Promise<ImageQualityAssessmentOutcome> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      status: 'error',
      message: 'Browser Canvas is required for local image quality assessment.',
    };
  }

  const objectUrl = URL.createObjectURL(file);
  const img = new Image();
  let canvas: HTMLCanvasElement | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () =>
        reject(new Error('Unable to decode this image file in the browser.'));
      img.src = objectUrl;
    });

    const originalWidth = img.naturalWidth;
    const originalHeight = img.naturalHeight;
    if (originalWidth <= 0 || originalHeight <= 0) {
      return {
        status: 'error',
        message: 'Decoded image reported invalid zero dimensions.',
      };
    }

    const bounded = computeBoundedQualityDimensions(
      originalWidth,
      originalHeight,
      MAX_QUALITY_MEASURE_SIDE
    );

    canvas = document.createElement('canvas');
    canvas.width = bounded.width;
    canvas.height = bounded.height;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return {
        status: 'error',
        message: 'Browser Canvas 2D context is unavailable for pixel measurement.',
      };
    }

    ctx.drawImage(img, 0, 0, bounded.width, bounded.height);
    const imageData = ctx.getImageData(0, 0, bounded.width, bounded.height);
    const metrics = computeQualityMetricsFromRgba(
      imageData.data,
      bounded.width,
      bounded.height
    );
    const notices = buildQualityHeuristicNotices(
      originalWidth,
      originalHeight,
      metrics
    );

    return {
      status: 'ok',
      originalWidth,
      originalHeight,
      measuredWidth: bounded.width,
      measuredHeight: bounded.height,
      wasDownscaled: bounded.wasDownscaled,
      laplacianVariance: metrics.laplacianVariance,
      meanLuminance: metrics.meanLuminance,
      nearBlackPercent: metrics.nearBlackPercent,
      nearWhitePercent: metrics.nearWhitePercent,
      notices,
      inspectedAt: new Date().toISOString(),
    };
  } catch (err: unknown) {
    return {
      status: 'error',
      message:
        err instanceof Error
          ? err.message
          : 'Failed to inspect image quality locally.',
    };
  } finally {
    img.onload = null;
    img.onerror = null;
    img.src = '';
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    URL.revokeObjectURL(objectUrl);
  }
}
