import { ImageDetectionResponse } from '../types';
import {
  detectAiGeneratedImageWithSightengine,
  SightengineDetectionOptions,
} from '../services/sightengineService';

export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
];

export interface DetectedImageFormat {
  format: 'jpeg' | 'png' | 'webp';
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
}

/**
 * Validates image binary signatures (magic bytes) rather than trusting file extensions or MIME headers alone.
 */
export function detectImageFormatFromBuffer(buffer: Buffer): DetectedImageFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 3) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { format: 'jpeg', mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { format: 'png', mimeType: 'image/png', ext: 'png' };
  }

  // WebP: "RIFF" <4-byte length> "WEBP"
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { format: 'webp', mimeType: 'image/webp', ext: 'webp' };
  }

  return null;
}

export async function processImageAnalysis(
  file?: Express.Multer.File,
  sightengineOptions?: SightengineDetectionOptions
): Promise<ImageDetectionResponse & { httpStatus: number }> {
  const timestamp = new Date().toISOString();

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    return {
      httpStatus: 400,
      status: 'error',
      analysisType: 'image',
      provider: 'Sightengine',
      model: 'genai',
      message: 'No image file was provided for analysis.',
      errorCode: 'MISSING_FILE',
      timestamp,
    };
  }

  const effectiveSize = Math.max(file.size || 0, file.buffer.length);
  if (effectiveSize > MAX_IMAGE_SIZE_BYTES) {
    return {
      httpStatus: 413,
      status: 'error',
      analysisType: 'image',
      provider: 'Sightengine',
      model: 'genai',
      message: `Image exceeds maximum allowed size of 10 MB (${(effectiveSize / (1024 * 1024)).toFixed(2)} MB received).`,
      errorCode: 'FILE_TOO_LARGE',
      timestamp,
    };
  }

  const declaredMime = (file.mimetype || '').toLowerCase().trim();
  if (
    declaredMime &&
    declaredMime !== 'application/octet-stream' &&
    !ALLOWED_IMAGE_MIME_TYPES.includes(declaredMime)
  ) {
    return {
      httpStatus: 400,
      status: 'error',
      analysisType: 'image',
      provider: 'Sightengine',
      model: 'genai',
      message: `Unsupported image MIME type (${file.mimetype}). Supported formats: JPG, JPEG, PNG, WebP.`,
      errorCode: 'INVALID_MIME_TYPE',
      timestamp,
    };
  }

  const detected = detectImageFormatFromBuffer(file.buffer);
  if (!detected) {
    return {
      httpStatus: 400,
      status: 'error',
      analysisType: 'image',
      provider: 'Sightengine',
      model: 'genai',
      message:
        'Invalid or unsupported image file content. Only genuine JPG, JPEG, PNG, and WebP images are accepted.',
      errorCode: 'INVALID_IMAGE_FORMAT',
      timestamp,
    };
  }

  const providerResult = await detectAiGeneratedImageWithSightengine(
    {
      buffer: file.buffer,
      mimeType: detected.mimeType,
      filename: file.originalname || `image.${detected.ext}`,
    },
    sightengineOptions
  );

  return {
    httpStatus: providerResult.httpStatus,
    status: providerResult.status,
    analysisType: 'image',
    provider: providerResult.provider,
    model: providerResult.model,
    message: providerResult.message,
    disclaimer:
      providerResult.status === 'completed'
        ? 'This is a model estimate, not proof of authenticity or measured accuracy.'
        : undefined,
    aiGeneratedScore: providerResult.aiGeneratedScore,
    requestId: providerResult.requestId,
    errorCode: providerResult.errorCode,
    timestamp: providerResult.analyzedAt,
    details: {
      filename: file.originalname,
      fileSizeBytes: file.buffer.length,
      detectedMimeType: detected.mimeType,
      detectedFormat: detected.format,
    },
  };
}

