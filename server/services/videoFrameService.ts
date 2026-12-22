import crypto from 'crypto';
import { spawn } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { detectImageFormatFromBuffer } from '../detectors/imageDetector';

export const MAX_VIDEO_DURATION_SECONDS = 120;
const FFPROBE_TIMEOUT_MS = 10000;
const FFMPEG_FRAME_TIMEOUT_MS = 15000;
const MAX_CAPTURE_BYTES = 1024 * 1024;
const MAX_FRAME_DIMENSION_PX = 1280;

export interface VideoProbeInfo {
  containerFormat: string;
  durationSeconds: number;
  width?: number;
  height?: number;
}

export interface SampleTimestampTarget {
  frameNumber: number;
  targetPercent: number;
  timestampSeconds: number;
}

export interface ExtractedFrameItem {
  frameNumber: number;
  targetPercent: number;
  timestampSeconds: number;
  ok: boolean;
  buffer?: Buffer;
  errorCode?: string;
  errorMessage?: string;
}

export interface VideoExtractionOutcome {
  ok: boolean;
  httpStatus: number;
  errorCode?: string;
  message?: string;
  videoMetadata?: VideoProbeInfo;
  frames: ExtractedFrameItem[];
}

export function detectVideoContainerFromBuffer(
  buffer: Buffer
): { container: 'mp4' | 'webm'; ext: 'mp4' | 'webm' } | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return null;
  }

  // WebM / EBML magic header: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return { container: 'webm', ext: 'webm' };
  }

  // MP4 / ISO Base Media File Format: "ftyp" box at offset 4
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { container: 'mp4', ext: 'mp4' };
  }

  return null;
}

export function computeSampleTimestamps(durationSeconds: number): SampleTimestampTarget[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return [];
  }

  const safeMargin = Math.min(0.15, durationSeconds * 0.05);
  const maxUsable = Math.max(0, durationSeconds - safeMargin);

  const candidates = [
    { targetPercent: 10, ratio: 0.1 },
    { targetPercent: 50, ratio: 0.5 },
    { targetPercent: 90, ratio: 0.9 },
  ];

  const targets: SampleTimestampTarget[] = [];
  const seenTimestamps = new Set<number>();

  for (const item of candidates) {
    const raw = durationSeconds * item.ratio;
    const clamped = Math.min(Math.max(0, raw), maxUsable);
    const rounded = Number(clamped.toFixed(3));
    if (seenTimestamps.has(rounded)) {
      continue;
    }
    seenTimestamps.add(rounded);
    targets.push({
      frameNumber: targets.length + 1,
      targetPercent: item.targetPercent,
      timestampSeconds: rounded,
    });
  }

  return targets;
}

interface ProcessRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnErrorCode?: string;
  spawnErrorMessage?: string;
}

function runBinaryWithTimeout(
  binary: string,
  args: string[],
  timeoutMs: number
): Promise<ProcessRunResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const child = spawn(binary, args, {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const killTimer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => {
        if (!child.killed) {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore already-exited child
          }
        }
      }, 500);
    }, timeoutMs);

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_CAPTURE_BYTES) {
        stdout += chunk.toString('utf8');
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_CAPTURE_BYTES) {
        stderr += chunk.toString('utf8');
      }
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      resolve({
        exitCode: null,
        stdout,
        stderr,
        timedOut,
        spawnErrorCode: err.code,
        spawnErrorMessage: err.message,
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      resolve({
        exitCode: code,
        stdout,
        stderr,
        timedOut,
      });
    });
  });
}

function isSupportedContainerName(formatName: string, expected: 'mp4' | 'webm'): boolean {
  const names = formatName
    .toLowerCase()
    .split(',')
    .map((s) => s.trim());

  if (expected === 'mp4') {
    return names.some((n) => n === 'mp4' || n === 'mov' || n === 'm4a' || n === '3gp');
  }

  return names.some((n) => n === 'webm' || n === 'matroska');
}

async function runSingleFrameExtraction(
  ffmpegBin: string,
  inputPath: string,
  outputPath: string,
  timestampSeconds: number,
  timeoutMs: number
): Promise<{ ok: boolean; buffer?: Buffer; timedOut?: boolean; missingBinary?: boolean; error?: string }> {
  const scaleFilter = `scale='min(${MAX_FRAME_DIMENSION_PX},iw)':'min(${MAX_FRAME_DIMENSION_PX},ih)':force_original_aspect_ratio=decrease`;
  const args = [
    '-y',
    '-v',
    'error',
    '-ss',
    timestampSeconds.toFixed(3),
    '-i',
    inputPath,
    '-frames:v',
    '1',
    '-vf',
    scaleFilter,
    '-q:v',
    '3',
    '-f',
    'image2',
    outputPath,
  ];

  const run = await runBinaryWithTimeout(ffmpegBin, args, timeoutMs);

  if (run.spawnErrorCode === 'ENOENT') {
    return { ok: false, missingBinary: true, error: 'FFmpeg is not available on the server.' };
  }
  if (run.spawnErrorCode) {
    return { ok: false, error: `Failed to execute FFmpeg (${run.spawnErrorCode}).` };
  }
  if (run.timedOut) {
    return { ok: false, timedOut: true, error: 'FFmpeg timed out while extracting video frame.' };
  }
  if (run.exitCode !== 0) {
    return { ok: false, error: 'FFmpeg could not decode a video frame at this timestamp.' };
  }

  try {
    const buf = await fs.readFile(outputPath);
    if (!buf || buf.length === 0) {
      return { ok: false, error: 'FFmpeg produced an empty frame output.' };
    }
    const detected = detectImageFormatFromBuffer(buf);
    if (!detected || detected.format !== 'jpeg') {
      return { ok: false, error: 'Extracted frame did not produce valid JPEG image data.' };
    }
    return { ok: true, buffer: buf };
  } catch {
    return { ok: false, error: 'FFmpeg did not write an output frame at this timestamp.' };
  }
}

const MAX_THUMBNAIL_DIMENSION_PX = 800;
const MAX_THUMBNAIL_BYTES = 250 * 1024;
const THUMBNAIL_TIMEOUT_MS = 5000;

/**
 * Generates a bounded JPEG data URL directly from the exact analyzed frame buffer
 * without seeking or extracting a separate video frame and without permanent storage.
 */
export async function createBoundedThumbnailDataUrl(
  jpegBuffer: Buffer,
  ffmpegBin = 'ffmpeg'
): Promise<string | undefined> {
  if (!Buffer.isBuffer(jpegBuffer) || jpegBuffer.length === 0) {
    return undefined;
  }

  // If the analyzed frame itself is already compact, verify JPEG magic bytes and return directly
  if (jpegBuffer.length <= 90 * 1024) {
    const detected = detectImageFormatFromBuffer(jpegBuffer);
    if (detected?.format === 'jpeg') {
      return `data:image/jpeg;base64,${jpegBuffer.toString('base64')}`;
    }
  }

  return new Promise((resolve) => {
    const scaleFilter = `scale='min(${MAX_THUMBNAIL_DIMENSION_PX},iw)':'min(${MAX_THUMBNAIL_DIMENSION_PX},ih)':force_original_aspect_ratio=decrease`;
    const child = spawn(
      ffmpegBin,
      [
        '-v',
        'error',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-i',
        'pipe:0',
        '-frames:v',
        '1',
        '-vf',
        scaleFilter,
        '-q:v',
        '5',
        '-f',
        'image2',
        'pipe:1',
      ],
      {
        shell: false,
        stdio: ['pipe', 'pipe', 'ignore'],
      }
    );

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const finish = (result: string | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      if (jpegBuffer.length <= MAX_THUMBNAIL_BYTES) {
        finish(`data:image/jpeg;base64,${jpegBuffer.toString('base64')}`);
      } else {
        finish(undefined);
      }
    }, THUMBNAIL_TIMEOUT_MS);

    child.stdout?.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= MAX_THUMBNAIL_BYTES) {
        chunks.push(chunk);
      }
    });

    child.on('error', () => {
      if (jpegBuffer.length <= MAX_THUMBNAIL_BYTES) {
        finish(`data:image/jpeg;base64,${jpegBuffer.toString('base64')}`);
      } else {
        finish(undefined);
      }
    });

    child.on('close', (code) => {
      if (code === 0 && totalBytes > 0 && totalBytes <= MAX_THUMBNAIL_BYTES) {
        const outBuf = Buffer.concat(chunks);
        const detected = detectImageFormatFromBuffer(outBuf);
        if (detected?.format === 'jpeg') {
          finish(`data:image/jpeg;base64,${outBuf.toString('base64')}`);
          return;
        }
      }
      if (jpegBuffer.length <= MAX_THUMBNAIL_BYTES) {
        finish(`data:image/jpeg;base64,${jpegBuffer.toString('base64')}`);
      } else {
        finish(undefined);
      }
    });

    child.stdin?.on('error', () => {
      // ignore EPIPE if child closes early
    });
    child.stdin?.end(jpegBuffer);
  });
}

export interface VideoExtractionOptions {
  ffmpegPath?: string;
  ffprobePath?: string;
  ffprobeTimeoutMs?: number;
  ffmpegTimeoutMs?: number;
  maxDurationSeconds?: number;
}

export async function extractVideoSampleFrames(
  videoBuffer: Buffer,
  expectedContainer: 'mp4' | 'webm',
  options: VideoExtractionOptions = {}
): Promise<VideoExtractionOutcome> {
  const ffmpegBin = options.ffmpegPath ?? 'ffmpeg';
  const ffprobeBin = options.ffprobePath ?? 'ffprobe';
  const ffprobeTimeoutMs = options.ffprobeTimeoutMs ?? FFPROBE_TIMEOUT_MS;
  const ffmpegTimeoutMs = options.ffmpegTimeoutMs ?? FFMPEG_FRAME_TIMEOUT_MS;
  const maxDurationSeconds = options.maxDurationSeconds ?? MAX_VIDEO_DURATION_SECONDS;

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deepguard-video-'));
  const tempInputPath = path.join(tempDir, `input-${crypto.randomUUID()}.${expectedContainer}`);

  try {
    await fs.writeFile(tempInputPath, videoBuffer);

    const probeArgs = [
      '-v',
      'error',
      '-show_entries',
      'format=format_name,duration:stream=codec_type,width,height',
      '-of',
      'json',
      tempInputPath,
    ];

    const probeRun = await runBinaryWithTimeout(ffprobeBin, probeArgs, ffprobeTimeoutMs);

    if (probeRun.spawnErrorCode === 'ENOENT') {
      return {
        ok: false,
        httpStatus: 503,
        errorCode: 'FFMPEG_UNAVAILABLE',
        message: 'Video inspection is unavailable because ffprobe is not installed on the server.',
        frames: [],
      };
    }

    if (probeRun.timedOut) {
      return {
        ok: false,
        httpStatus: 504,
        errorCode: 'VIDEO_PROBE_TIMEOUT',
        message: 'Video metadata inspection timed out.',
        frames: [],
      };
    }

    if (probeRun.spawnErrorCode || probeRun.exitCode !== 0) {
      return {
        ok: false,
        httpStatus: 400,
        errorCode: 'INVALID_VIDEO_FILE',
        message: 'Unable to read video file. The file may be corrupted or an unsupported format.',
        frames: [],
      };
    }

    let probeJson: {
      format?: { format_name?: string; duration?: string };
      streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
    };

    try {
      probeJson = JSON.parse(probeRun.stdout);
    } catch {
      return {
        ok: false,
        httpStatus: 400,
        errorCode: 'INVALID_VIDEO_FILE',
        message: 'Unable to parse video metadata from the uploaded file.',
        frames: [],
      };
    }

    const formatName = String(probeJson.format?.format_name || '');
    if (!formatName || !isSupportedContainerName(formatName, expectedContainer)) {
      return {
        ok: false,
        httpStatus: 400,
        errorCode: 'INVALID_VIDEO_FORMAT',
        message: 'Uploaded file container is not a valid MP4 or WebM video.',
        frames: [],
      };
    }

    const videoStreams = (probeJson.streams || []).filter((s) => s.codec_type === 'video');
    if (videoStreams.length === 0) {
      return {
        ok: false,
        httpStatus: 400,
        errorCode: 'NO_VIDEO_STREAM',
        message: 'The uploaded file does not contain a readable video stream.',
        frames: [],
      };
    }

    const primaryStream = videoStreams[0];
    const parsedDuration = Number(probeJson.format?.duration);
    if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
      return {
        ok: false,
        httpStatus: 400,
        errorCode: 'UNREADABLE_DURATION',
        message: 'Could not determine a valid positive duration for this video.',
        frames: [],
      };
    }

    if (parsedDuration > maxDurationSeconds) {
      return {
        ok: false,
        httpStatus: 400,
        errorCode: 'DURATION_EXCEEDED',
        message: `Video duration (${parsedDuration.toFixed(1)}s) exceeds the ${maxDurationSeconds}-second limit for this prototype.`,
        videoMetadata: {
          containerFormat: formatName,
          durationSeconds: Number(parsedDuration.toFixed(2)),
          width: primaryStream.width,
          height: primaryStream.height,
        },
        frames: [],
      };
    }

    const sampleTargets = computeSampleTimestamps(parsedDuration);
    if (sampleTargets.length === 0) {
      return {
        ok: false,
        httpStatus: 400,
        errorCode: 'NO_USABLE_TIMESTAMPS',
        message: 'Video duration is too short to sample usable frames.',
        frames: [],
      };
    }

    const extractedFrames: ExtractedFrameItem[] = [];

    for (const target of sampleTargets) {
      const outputPath = path.join(
        tempDir,
        `frame-${target.frameNumber}-${crypto.randomUUID()}.jpg`
      );
      let attemptTs = target.timestampSeconds;
      let attempt = await runSingleFrameExtraction(
        ffmpegBin,
        tempInputPath,
        outputPath,
        attemptTs,
        ffmpegTimeoutMs
      );

      if (attempt.missingBinary) {
        return {
          ok: false,
          httpStatus: 503,
          errorCode: 'FFMPEG_UNAVAILABLE',
          message: 'Video frame extraction is unavailable because FFmpeg is not installed on the server.',
          frames: [],
        };
      }

      // If near the end of the file (e.g., 90%) container duration slightly exceeds last keyframe/packet, step back 0.25s locally
      if (!attempt.ok && !attempt.timedOut && attemptTs > 0.25) {
        const fallbackTs = Math.max(0, Number((attemptTs - 0.25).toFixed(3)));
        const fallbackAttempt = await runSingleFrameExtraction(
          ffmpegBin,
          tempInputPath,
          outputPath,
          fallbackTs,
          ffmpegTimeoutMs
        );
        if (fallbackAttempt.ok) {
          attempt = fallbackAttempt;
          attemptTs = fallbackTs;
        }
      }

      if (attempt.ok && attempt.buffer) {
        extractedFrames.push({
          frameNumber: target.frameNumber,
          targetPercent: target.targetPercent,
          timestampSeconds: attemptTs,
          ok: true,
          buffer: attempt.buffer,
        });
      } else {
        extractedFrames.push({
          frameNumber: target.frameNumber,
          targetPercent: target.targetPercent,
          timestampSeconds: attemptTs,
          ok: false,
          errorCode: attempt.timedOut ? 'FRAME_EXTRACTION_TIMEOUT' : 'FRAME_EXTRACTION_FAILED',
          errorMessage: attempt.error || 'Failed to extract video frame.',
        });
      }
    }

    const anyExtracted = extractedFrames.some((f) => f.ok);
    if (!anyExtracted) {
      return {
        ok: false,
        httpStatus: 400,
        errorCode: 'FRAME_EXTRACTION_FAILED',
        message: 'Could not extract any readable video frames from the uploaded clip.',
        videoMetadata: {
          containerFormat: formatName,
          durationSeconds: Number(parsedDuration.toFixed(2)),
          width: primaryStream.width,
          height: primaryStream.height,
        },
        frames: extractedFrames,
      };
    }

    return {
      ok: true,
      httpStatus: 200,
      videoMetadata: {
        containerFormat: formatName,
        durationSeconds: Number(parsedDuration.toFixed(2)),
        width: primaryStream.width,
        height: primaryStream.height,
      },
      frames: extractedFrames,
    };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {
      // Best-effort temp cleanup
    });
  }
}
