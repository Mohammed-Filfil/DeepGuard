import { VideoFrameAnalysisItem } from '../types';

/**
 * Configurable prototype interpretation threshold for sampled-frame AI-generation scores.
 * Not validated for video-level classification.
 */
export const VIDEO_AI_SCORE_THRESHOLD = 0.5;

export interface VideoFrameSummary {
  totalFrames: number;
  successfulCount: number;
  failedCount: number;
  skippedCount: number;
  isComplete: boolean;
  isPartial: boolean;
  /** Arithmetic mean of valid completed frame scores in [0, 1], or null if zero frames succeeded. */
  meanScore: number | null;
  /** Exact label required for the aggregate percentage display, or null if no frame succeeded. */
  averageLabel: 'Overall sampled-frame AI-generation score' | 'Partial sampled-frame average' | null;
  /** Threshold interpretation shown ONLY when all sampled frames succeeded. */
  interpretation:
    | 'Higher AI-generation indicators in sampled frames.'
    | 'Lower AI-generation indicators in sampled frames.'
    | null;
  thresholdPercent: number;
}

export function isValidFrameScore(
  score: unknown
): score is number {
  return typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 1;
}

export function computeVideoFrameSummary(
  frames: VideoFrameAnalysisItem[],
  threshold: number = VIDEO_AI_SCORE_THRESHOLD
): VideoFrameSummary {
  const successfulScores: number[] = [];
  let failedCount = 0;
  let skippedCount = 0;

  for (const frame of frames) {
    if (frame.status === 'completed' && isValidFrameScore(frame.aiGeneratedScore)) {
      successfulScores.push(frame.aiGeneratedScore);
    } else if (frame.status === 'skipped') {
      skippedCount += 1;
    } else {
      failedCount += 1;
    }
  }

  const successfulCount = successfulScores.length;
  const totalFrames = frames.length;
  const isComplete =
    totalFrames > 0 && successfulCount === totalFrames && failedCount === 0 && skippedCount === 0;
  const isPartial = successfulCount > 0 && !isComplete;

  const meanScore =
    successfulCount > 0
      ? successfulScores.reduce((acc, val) => acc + val, 0) / successfulCount
      : null;

  let averageLabel: VideoFrameSummary['averageLabel'] = null;
  if (meanScore !== null) {
    averageLabel = isComplete
      ? 'Overall sampled-frame AI-generation score'
      : 'Partial sampled-frame average';
  }

  let interpretation: VideoFrameSummary['interpretation'] = null;
  if (isComplete && meanScore !== null) {
    interpretation =
      meanScore >= threshold
        ? 'Higher AI-generation indicators in sampled frames.'
        : 'Lower AI-generation indicators in sampled frames.';
  }

  return {
    totalFrames,
    successfulCount,
    failedCount,
    skippedCount,
    isComplete,
    isPartial,
    meanScore,
    averageLabel,
    interpretation,
    thresholdPercent: Math.round(threshold * 100),
  };
}
