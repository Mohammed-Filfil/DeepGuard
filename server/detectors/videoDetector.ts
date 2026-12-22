import { VideoDetectionResponse, VideoFrameAnalysisItem } from '../types';
import {
  detectAiGeneratedImageWithSightengine,
  SightengineDetectionOptions,
} from '../services/sightengineService';
import {
  createBoundedThumbnailDataUrl,
  detectVideoContainerFromBuffer,
  extractVideoSampleFrames,
  VideoExtractionOptions,
} from '../services/videoFrameService';

export const MAX_VIDEO_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
export const ALLOWED_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'];

export interface ProcessVideoAnalysisOptions {
  sightengineOptions?: SightengineDetectionOptions;
  extractionOptions?: VideoExtractionOptions;
  analyzeFrameFn?: typeof detectAiGeneratedImageWithSightengine;
}

export async function processVideoAnalysis(
  file?: Express.Multer.File,
  options: ProcessVideoAnalysisOptions = {}
): Promise<VideoDetectionResponse & { httpStatus: number }> {
  const timestamp = new Date().toISOString();

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    return {
      httpStatus: 400,
      status: 'error',
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      message: 'No video file was provided for analysis.',
      errorCode: 'MISSING_FILE',
      timestamp,
      frames: [],
    };
  }

  const effectiveSize = Math.max(file.size || 0, file.buffer.length);
  if (effectiveSize > MAX_VIDEO_SIZE_BYTES) {
    return {
      httpStatus: 413,
      status: 'error',
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      message: `Video exceeds maximum allowed size of 25 MB (${(effectiveSize / (1024 * 1024)).toFixed(2)} MB received).`,
      errorCode: 'FILE_TOO_LARGE',
      timestamp,
      frames: [],
    };
  }

  const declaredMime = (file.mimetype || '').toLowerCase().trim();
  if (
    declaredMime &&
    declaredMime !== 'application/octet-stream' &&
    !ALLOWED_VIDEO_MIME_TYPES.includes(declaredMime)
  ) {
    return {
      httpStatus: 400,
      status: 'error',
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      message: `Unsupported video MIME type (${file.mimetype}). Supported formats: MP4, WebM.`,
      errorCode: 'INVALID_MIME_TYPE',
      timestamp,
      frames: [],
    };
  }

  const containerInfo = detectVideoContainerFromBuffer(file.buffer);
  if (!containerInfo) {
    return {
      httpStatus: 400,
      status: 'error',
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      message:
        'Invalid or unsupported video file content. Only genuine MP4 and WebM videos are accepted.',
      errorCode: 'INVALID_VIDEO_FORMAT',
      timestamp,
      frames: [],
    };
  }

  const extraction = await extractVideoSampleFrames(
    file.buffer,
    containerInfo.container,
    options.extractionOptions
  );

  const videoMetadata = {
    filename: file.originalname,
    fileSizeBytes: file.buffer.length,
    ...extraction.videoMetadata,
  };

  if (!extraction.ok) {
    return {
      httpStatus: extraction.httpStatus,
      status: 'error',
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      message: extraction.message || 'Failed to inspect or extract frames from video.',
      errorCode: extraction.errorCode || 'VIDEO_PROCESSING_FAILED',
      timestamp,
      videoMetadata,
      frames: extraction.frames.map((f) => ({
        frameNumber: f.frameNumber,
        targetPercent: f.targetPercent,
        timestampSeconds: f.timestampSeconds,
        status: 'error',
        provider: 'Sightengine',
        model: 'genai',
        errorCode: f.errorCode,
        message: f.errorMessage,
      })),
    };
  }

  const analyzeFrame = options.analyzeFrameFn ?? detectAiGeneratedImageWithSightengine;
  const frameResults: VideoFrameAnalysisItem[] = [];

  let notConfigured = false;
  let haltedByProviderError = false;
  let haltReason = '';
  let lastFatalHttpStatus: number | undefined;
  let lastErrorCode: string | undefined;
  let lastErrorMessage: string | undefined;

  for (let i = 0; i < extraction.frames.length; i++) {
    const frame = extraction.frames[i];

    if (haltedByProviderError) {
      frameResults.push({
        frameNumber: frame.frameNumber,
        targetPercent: frame.targetPercent,
        timestampSeconds: frame.timestampSeconds,
        status: 'skipped',
        provider: 'Sightengine',
        model: 'genai',
        message: haltReason,
      });
      continue;
    }

    if (!frame.ok || !frame.buffer) {
      frameResults.push({
        frameNumber: frame.frameNumber,
        targetPercent: frame.targetPercent,
        timestampSeconds: frame.timestampSeconds,
        status: 'error',
        provider: 'Sightengine',
        model: 'genai',
        errorCode: frame.errorCode || 'FRAME_EXTRACTION_FAILED',
        message: frame.errorMessage || 'Failed to extract frame from video.',
      });
      continue;
    }

    const providerResult = await analyzeFrame(
      {
        buffer: frame.buffer,
        mimeType: 'image/jpeg',
        filename: `frame-${frame.frameNumber}.jpg`,
      },
      options.sightengineOptions
    );

    if (providerResult.status === 'not_configured') {
      notConfigured = true;
      for (let j = i; j < extraction.frames.length; j++) {
        const remaining = extraction.frames[j];
        frameResults.push({
          frameNumber: remaining.frameNumber,
          targetPercent: remaining.targetPercent,
          timestampSeconds: remaining.timestampSeconds,
          status: 'skipped',
          provider: 'Sightengine',
          model: 'genai',
          errorCode: 'NOT_CONFIGURED',
          message: 'Sightengine credentials are not configured on the server.',
        });
      }
      break;
    }

    const thumbnailDataUrl = await createBoundedThumbnailDataUrl(
      frame.buffer,
      options.extractionOptions?.ffmpegPath
    );

    if (providerResult.status === 'completed') {
      frameResults.push({
        frameNumber: frame.frameNumber,
        targetPercent: frame.targetPercent,
        timestampSeconds: frame.timestampSeconds,
        status: 'completed',
        provider: 'Sightengine',
        model: 'genai',
        aiGeneratedScore: providerResult.aiGeneratedScore,
        requestId: providerResult.requestId,
        thumbnailDataUrl,
      });
      continue;
    }

    frameResults.push({
      frameNumber: frame.frameNumber,
      targetPercent: frame.targetPercent,
      timestampSeconds: frame.timestampSeconds,
      status: 'error',
      provider: 'Sightengine',
      model: 'genai',
      errorCode: providerResult.errorCode || 'PROVIDER_ERROR',
      message: providerResult.message,
      thumbnailDataUrl,
    });

    lastFatalHttpStatus = providerResult.httpStatus;
    lastErrorCode = providerResult.errorCode;
    lastErrorMessage = providerResult.message;

    if (
      providerResult.errorCode === 'INVALID_CREDENTIALS' ||
      providerResult.errorCode === 'QUOTA_EXCEEDED'
    ) {
      haltedByProviderError = true;
      haltReason =
        providerResult.errorCode === 'INVALID_CREDENTIALS'
          ? 'Skipped after Sightengine authentication failure.'
          : 'Skipped after Sightengine quota limit was reached.';
    }
  }

  if (notConfigured) {
    return {
      httpStatus: 503,
      status: 'not_configured',
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      errorCode: 'NOT_CONFIGURED',
      message: 'AI-generated detection is not configured on the server.',
      timestamp: new Date().toISOString(),
      videoMetadata,
      frames: frameResults,
    };
  }

  const completedCount = frameResults.filter((f) => f.status === 'completed').length;
  const errorOrSkippedCount = frameResults.length - completedCount;

  if (completedCount > 0 && errorOrSkippedCount > 0) {
    return {
      httpStatus: 200,
      status: 'partial',
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      message: `Partially completed: analyzed ${completedCount} of ${frameResults.length} sampled frames; ${errorOrSkippedCount} frame${errorOrSkippedCount === 1 ? '' : 's'} failed or were skipped.`,
      disclaimer:
        'This analysis checks sampled frames only. It does not verify every frame, audio authenticity, or lip synchronization.',
      timestamp: new Date().toISOString(),
      videoMetadata,
      frames: frameResults,
    };
  }

  if (completedCount > 0) {
    return {
      httpStatus: 200,
      status: 'completed',
      analysisType: 'video',
      provider: 'Sightengine',
      model: 'genai',
      message: `Analyzed ${completedCount} sampled video frame${completedCount === 1 ? '' : 's'} via Sightengine.`,
      disclaimer:
        'This analysis checks sampled frames only. It does not verify every frame, audio authenticity, or lip synchronization.',
      timestamp: new Date().toISOString(),
      videoMetadata,
      frames: frameResults,
    };
  }

  return {
    httpStatus: lastFatalHttpStatus || 502,
    status: 'error',
    analysisType: 'video',
    provider: 'Sightengine',
    model: 'genai',
    errorCode: lastErrorCode || 'VIDEO_ANALYSIS_FAILED',
    message: lastErrorMessage || 'Failed to analyze any sampled frames from the video.',
    timestamp: new Date().toISOString(),
    videoMetadata,
    frames: frameResults,
  };
}

