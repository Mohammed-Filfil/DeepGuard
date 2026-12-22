export const MAX_REDACTION_DIMENSION_PX = 12000;
export const MAX_REDACTION_PIXELS = 64_000_000;
export const MIN_REDACTION_SIZE_PX = 2;

export interface Point2D {
  x: number;
  y: number;
}

export interface RedactionRegion {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RedactionExportSummary {
  filename: string;
  width: number;
  height: number;
  regionCount: number;
  sizeBytes: number;
  exportedAt: string;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export function validateImageDimensionsForRedaction(
  width: number,
  height: number
): { ok: true } | { ok: false; message: string } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return {
      ok: false,
      message: 'Unable to determine valid image dimensions for redaction.',
    };
  }

  if (width > MAX_REDACTION_DIMENSION_PX || height > MAX_REDACTION_DIMENSION_PX) {
    return {
      ok: false,
      message: `Image dimensions (${width.toLocaleString()} × ${height.toLocaleString()} px) exceed the ${MAX_REDACTION_DIMENSION_PX.toLocaleString()} px per-side browser Canvas redaction limit.`,
    };
  }

  if (width * height > MAX_REDACTION_PIXELS) {
    return {
      ok: false,
      message: `Image pixel count (${(width * height).toLocaleString()} px) exceeds the ${(MAX_REDACTION_PIXELS / 1_000_000).toFixed(0)} megapixel browser Canvas redaction limit.`,
    };
  }

  return { ok: true };
}

/**
 * Maps client pointer coordinates inside a rendered canvas bounding box to
 * original decoded image pixel coordinates, clamped to [0, imageWidth] x [0, imageHeight].
 */
export function mapClientPointToImagePoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  imageWidth: number,
  imageHeight: number
): Point2D {
  if (rect.width <= 0 || rect.height <= 0 || imageWidth <= 0 || imageHeight <= 0) {
    return { x: 0, y: 0 };
  }

  const relX = (clientX - rect.left) / rect.width;
  const relY = (clientY - rect.top) / rect.height;

  return {
    x: clamp(relX * imageWidth, 0, imageWidth),
    y: clamp(relY * imageHeight, 0, imageHeight),
  };
}

/**
 * Normalizes any drag direction (forward, reverse, diagonal) into an integer
 * pixel rectangle clamped strictly within [0, imageWidth] x [0, imageHeight].
 * Returns null if the resulting region is smaller than MIN_REDACTION_SIZE_PX.
 */
export function normalizeRedactionRect(
  start: Point2D,
  end: Point2D,
  imageWidth: number,
  imageHeight: number
): Omit<RedactionRegion, 'id'> | null {
  if (imageWidth <= 0 || imageHeight <= 0) return null;

  const left = clamp(Math.min(start.x, end.x), 0, imageWidth);
  const top = clamp(Math.min(start.y, end.y), 0, imageHeight);
  const right = clamp(Math.max(start.x, end.x), 0, imageWidth);
  const bottom = clamp(Math.max(start.y, end.y), 0, imageHeight);

  const x = Math.floor(left);
  const y = Math.floor(top);
  const maxRight = Math.min(imageWidth, Math.ceil(right));
  const maxBottom = Math.min(imageHeight, Math.ceil(bottom));
  const width = maxRight - x;
  const height = maxBottom - y;

  if (width < MIN_REDACTION_SIZE_PX || height < MIN_REDACTION_SIZE_PX) {
    return null;
  }

  return { x, y, width, height };
}

/**
 * Computes preview display dimensions that preserve the exact image aspect ratio
 * without CSS object-contain letterboxing.
 */
export function computePreviewDisplaySize(
  naturalWidth: number,
  naturalHeight: number,
  maxContainerWidth: number,
  maxContainerHeight: number = 520
): { width: number; height: number } {
  if (naturalWidth <= 0 || naturalHeight <= 0 || maxContainerWidth <= 0 || maxContainerHeight <= 0) {
    return { width: 320, height: 240 };
  }

  const scale = Math.min(
    maxContainerWidth / naturalWidth,
    maxContainerHeight / naturalHeight,
    2
  );

  return {
    width: Math.max(1, Math.round(naturalWidth * scale)),
    height: Math.max(1, Math.round(naturalHeight * scale)),
  };
}

export function buildRedactedFilename(originalName: string): string {
  const trimmed = originalName.trim() || 'image';
  const lastDot = trimmed.lastIndexOf('.');
  const base = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
  const safeBase = base.replace(/[/\\?%*:|"<>]/g, '_') || 'image';
  return `${safeBase}-redacted.png`;
}

/**
 * Flattens the decoded image and all solid black redaction rectangles onto a
 * fresh Canvas at the original decoded pixel dimensions and exports a PNG Blob.
 * Because Canvas encodes raw RGBA pixel buffers, original EXIF/GPS metadata is omitted.
 */
export async function exportRedactedPng(
  image: HTMLImageElement,
  regions: RedactionRegion[]
): Promise<{ blob: Blob; width: number; height: number }> {
  const width = image.naturalWidth;
  const height = image.naturalHeight;

  const validation = validateImageDimensionsForRedaction(width, height);
  if (!validation.ok) {
    throw new Error(validation.message);
  }

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = width;
  exportCanvas.height = height;

  const ctx = exportCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser Canvas 2D context is unavailable for image export.');
  }

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000000';
  for (const region of regions) {
    const rx = clamp(Math.floor(region.x), 0, width);
    const ry = clamp(Math.floor(region.y), 0, height);
    const rRight = clamp(Math.ceil(region.x + region.width), 0, width);
    const rBottom = clamp(Math.ceil(region.y + region.height), 0, height);
    const rw = rRight - rx;
    const rh = rBottom - ry;
    if (rw > 0 && rh > 0) {
      ctx.fillRect(rx, ry, rw, rh);
    }
  }
  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    try {
      exportCanvas.toBlob((result) => {
        if (!result || result.size === 0) {
          reject(new Error('Failed to encode the redacted PNG image.'));
          return;
        }
        resolve(result);
      }, 'image/png');
    } catch (err) {
      reject(
        err instanceof Error
          ? err
          : new Error('Unexpected browser error while exporting the redacted PNG.')
      );
    }
  });

  return { blob, width, height };
}
