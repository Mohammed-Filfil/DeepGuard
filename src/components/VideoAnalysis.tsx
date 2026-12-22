import React, { useState, useRef, useEffect } from 'react';
import {
  Video as VideoIcon,
  Trash2,
  Cpu,
  Loader2,
  Film,
  Info,
  AlertCircle,
  CheckCircle2,
  Clock,
  ZoomIn,
  X,
} from 'lucide-react';
import {
  SessionCheckEntry,
  SessionFileInfo,
  VideoDetectionResponse,
  VideoFrameAnalysisItem,
  VideoToolId,
} from '../types';
import { StatusBadge } from './shared/StatusBadge';
import { FileUploadZone } from './shared/FileUploadZone';
import { WorkspaceHeader } from './shared/WorkspaceHeader';
import { computeFileSha256, formatFileSize } from '../utils/fileUtils';
import { computeVideoFrameSummary, isValidFrameScore } from '../utils/videoSummary';
import { DownloadReportButton } from './shared/DownloadReportButton';
import { buildVideoDetectionReportRecord } from '../utils/reportBuilders';

const MAX_VIDEO_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_VIDEO_DURATION_SECONDS = 120; // 120 seconds prototype limit
const ALLOWED_VIDEO_EXTS = ['.mp4', '.webm'];
const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm'];

function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${mins}:${rem.toFixed(2).padStart(5, '0')} (${safe.toFixed(2)}s)`;
}

interface VideoAnalysisProps {
  onBackHome: () => void;
  onRecordCheck: (entry: SessionCheckEntry) => void;
}

export const VideoAnalysis: React.FC<VideoAnalysisProps> = ({
  onBackHome,
  onRecordCheck,
}) => {
  const [activeTool, setActiveTool] = useState<VideoToolId>('frame-detection');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileInfo, setFileInfo] = useState<SessionFileInfo | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [analysisResult, setAnalysisResult] = useState<VideoDetectionResponse | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [inspectedFrame, setInspectedFrame] = useState<VideoFrameAnalysisItem | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const videoSessionIdRef = useRef<number>(0);
  const analyzeRequestIdRef = useRef<number>(0);
  const previewUrlRef = useRef<string | null>(null);
  const dimensionsRef = useRef<{ width: number; height: number } | undefined>(undefined);
  const fileInfoPromiseRef = useRef<Promise<SessionFileInfo | null> | null>(null);

  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      videoSessionIdRef.current += 1;
      analyzeRequestIdRef.current += 1;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!inspectedFrame) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInspectedFrame(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedFrame]);

  const isDurationExceeded =
    duration !== null && Number.isFinite(duration) && duration > MAX_VIDEO_DURATION_SECONDS;

  const resolveCurrentFileInfo = async (): Promise<SessionFileInfo | null> => {
    if (fileInfo) return fileInfo;
    if (fileInfoPromiseRef.current) {
      return fileInfoPromiseRef.current;
    }
    return null;
  };

  const validateAndSetFile = async (file: File) => {
    setValidationError(null);

    if (file.size > MAX_VIDEO_SIZE_BYTES) {
      setValidationError(
        `Video size exceeds the 25 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB). Please select a shorter or compressed video.`
      );
      return;
    }

    const hasValidMime = ALLOWED_VIDEO_TYPES.includes(file.type.toLowerCase());
    const hasValidExt = ALLOWED_VIDEO_EXTS.some((ext) => file.name.toLowerCase().endsWith(ext));

    if (!hasValidMime && !hasValidExt) {
      setValidationError('Unsupported video format. Allowed formats are MP4 and WebM.');
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    // Clear prior video results and invalidate any in-flight async analysis
    const activeSessionId = ++videoSessionIdRef.current;
    analyzeRequestIdRef.current += 1;
    dimensionsRef.current = undefined;
    fileInfoPromiseRef.current = null;
    setFileInfo(null);
    setIsLoading(false);
    setAnalysisResult(null);
    setApiError(null);
    setInspectedFrame(null);
    setDuration(null);
    setSelectedFile(file);

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);

    const infoPromise = computeFileSha256(file).then((sha256): SessionFileInfo | null => {
      if (videoSessionIdRef.current !== activeSessionId) {
        return null;
      }
      const nextInfo: SessionFileInfo = {
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || 'video/*',
        sha256,
        dimensions: dimensionsRef.current,
      };
      setFileInfo(nextInfo);
      return nextInfo;
    });
    fileInfoPromiseRef.current = infoPromise;
    await infoPromise;
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      const rawDur = videoRef.current.duration;
      setDuration(Number.isFinite(rawDur) ? rawDur : null);
      const width = videoRef.current.videoWidth;
      const height = videoRef.current.videoHeight;
      if (width > 0 && height > 0) {
        const dims = { width, height };
        dimensionsRef.current = dims;
        setFileInfo((prev) => (prev ? { ...prev, dimensions: dims } : prev));
      }
    }
  };

  const handleClear = () => {
    videoSessionIdRef.current += 1;
    analyzeRequestIdRef.current += 1;
    dimensionsRef.current = undefined;
    fileInfoPromiseRef.current = null;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setIsLoading(false);
    setSelectedFile(null);
    setFileInfo(null);
    setPreviewUrl(null);
    setDuration(null);
    setValidationError(null);
    setAnalysisResult(null);
    setApiError(null);
    setInspectedFrame(null);
  };

  const handleAnalyzeFrames = async () => {
    if (!selectedFile) {
      setValidationError('Please select a video file first.');
      return;
    }
    if (isLoading || isDurationExceeded) {
      return;
    }

    const activeSessionId = videoSessionIdRef.current;
    const activeRequestId = ++analyzeRequestIdRef.current;

    setIsLoading(true);
    setAnalysisResult(null);
    setApiError(null);
    setInspectedFrame(null);

    try {
      const formData = new FormData();
      formData.append('video', selectedFile);

      const response = await fetch('/api/analyze/video', {
        method: 'POST',
        body: formData,
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const textPreview = await response.text();
        throw new Error(
          `Server returned unexpected response (status ${response.status}): ${textPreview.slice(0, 120)}...`
        );
      }

      const data = (await response.json()) as Partial<VideoDetectionResponse>;
      const resolvedFileInfo = await resolveCurrentFileInfo();

      if (
        videoSessionIdRef.current !== activeSessionId ||
        analyzeRequestIdRef.current !== activeRequestId
      ) {
        return;
      }

      const normalized: VideoDetectionResponse = {
        status: data.status || 'error',
        analysisType: 'video',
        provider: 'Sightengine',
        model: 'genai',
        message: data.message || `Server responded with status code ${response.status}.`,
        disclaimer: data.disclaimer,
        errorCode: data.errorCode,
        timestamp: data.timestamp || new Date().toISOString(),
        videoMetadata: data.videoMetadata,
        frames: Array.isArray(data.frames) ? data.frames : [],
      };

      if (normalized.status === 'not_configured') {
        setAnalysisResult(normalized);
        onRecordCheck({
          id: `${Date.now()}-vid-unconfigured`,
          featureName: 'Video Frame Detection',
          section: 'video',
          outcome: 'unconfigured',
          timestamp: normalized.timestamp,
          message: normalized.message,
          detectorOrProvider: 'Sightengine (genai)',
          fileInfo: resolvedFileInfo || undefined,
          reportRecord:
            buildVideoDetectionReportRecord({ fileInfo: resolvedFileInfo, result: normalized }) ||
            undefined,
        });
        return;
      }

      if (!response.ok || normalized.status === 'error') {
        setApiError(normalized.message);
        if (normalized.frames.length > 0) {
          setAnalysisResult(normalized);
        }
        onRecordCheck({
          id: `${Date.now()}-vid-err`,
          featureName: 'Video Frame Detection',
          section: 'video',
          outcome: 'failed',
          timestamp: normalized.timestamp,
          message: normalized.message,
          detectorOrProvider: 'Sightengine (genai)',
          fileInfo: resolvedFileInfo || undefined,
          reportRecord:
            buildVideoDetectionReportRecord({
              fileInfo: resolvedFileInfo,
              result: normalized.frames.length > 0 ? normalized : undefined,
              errorMessage: normalized.message,
            }) || undefined,
        });
        return;
      }

      setAnalysisResult(normalized);
      const completedFrames = normalized.frames.filter((f) => f.status === 'completed').length;
      onRecordCheck({
        id: `${Date.now()}-vid`,
        featureName: 'Video Frame Detection',
        section: 'video',
        outcome: 'completed',
        timestamp: normalized.timestamp,
        message:
          normalized.status === 'partial'
            ? `Partially completed: ${completedFrames} of ${normalized.frames.length} sampled frames analyzed.`
            : `Analyzed ${completedFrames} sampled frame${completedFrames === 1 ? '' : 's'} via Sightengine (genai).`,
        detectorOrProvider: 'Sightengine (genai)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord:
          buildVideoDetectionReportRecord({ fileInfo: resolvedFileInfo, result: normalized }) ||
          undefined,
      });
    } catch (err: unknown) {
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        videoSessionIdRef.current !== activeSessionId ||
        analyzeRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error communicating with DeepGuard server.';
      setApiError(msg);
      onRecordCheck({
        id: `${Date.now()}-vid-fail`,
        featureName: 'Video Frame Detection',
        section: 'video',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Sightengine (genai)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord:
          buildVideoDetectionReportRecord({ fileInfo: resolvedFileInfo, errorMessage: msg }) ||
          undefined,
      });
    } finally {
      if (
        videoSessionIdRef.current === activeSessionId &&
        analyzeRequestIdRef.current === activeRequestId
      ) {
        setIsLoading(false);
      }
    }
  };

  const renderFrameBadge = (frame: VideoFrameAnalysisItem) => {
    if (frame.status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          Analyzed
        </span>
      );
    }
    if (frame.status === 'skipped') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-300">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          Skipped
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-300">
        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
        Error
      </span>
    );
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 py-2">
      {/* 1. Title & Back to Home */}
      <WorkspaceHeader
        title="Video Analysis"
        subtitle="Upload a short MP4 or WebM clip (up to 25 MB and 120 seconds) to preview playback and run sampled-frame inspection."
        onBackHome={onBackHome}
      />

      {/* 2. Shared Video Input & Playback Preview */}
      <section aria-label="Video upload and preview" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-5">
        {!selectedFile ? (
          <FileUploadZone
            inputId="video-workspace-upload"
            accept=".mp4,.webm,video/mp4,video/webm"
            title="Select or drag and drop a short video clip"
            formatsLabel="MP4, WebM"
            maxSizeLabel="25 MB max · 120s max"
            helperNote="Videos are previewed locally and only transmitted when you click Analyze Video Frames."
            icon={<VideoIcon className="w-6 h-6" aria-hidden="true" />}
            onFileSelected={validateAndSetFile}
            validationError={validationError}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-black flex items-center justify-center">
              {previewUrl && (
                <video
                  ref={videoRef}
                  src={previewUrl}
                  controls
                  playsInline
                  onLoadedMetadata={handleLoadedMetadata}
                  className="w-full max-h-[300px] rounded-xl object-contain bg-black"
                >
                  Your browser does not support HTML5 video preview.
                </video>
              )}
              <button
                type="button"
                onClick={handleClear}
                className="absolute top-3 right-3 p-2 rounded-lg bg-slate-950/90 border border-slate-700 text-slate-300 hover:text-red-400 z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                aria-label="Remove uploaded video"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <span className="text-sm font-semibold text-white">Loaded Video</span>
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-xs text-teal-400 hover:text-teal-300 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded"
                >
                  Change video
                </button>
              </div>

              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-800/60">
                  <dt className="text-slate-400">Filename</dt>
                  <dd className="font-mono text-slate-200 truncate max-w-[200px]">{selectedFile.name}</dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-800/60">
                  <dt className="text-slate-400">Size</dt>
                  <dd className="font-mono tabular-nums text-slate-200">
                    {formatFileSize(selectedFile.size)} (25 MB max)
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-800/60">
                  <dt className="text-slate-400">Duration</dt>
                  <dd
                    className={`font-mono tabular-nums ${
                      isDurationExceeded ? 'text-red-300 font-semibold' : 'text-slate-200'
                    }`}
                  >
                    {duration !== null ? `${duration.toFixed(1)}s (120s max)` : 'Reading (120s max)'}
                  </dd>
                </div>
                {fileInfo?.dimensions && (
                  <div className="flex justify-between gap-4 py-1.5">
                    <dt className="text-slate-400">Resolution</dt>
                    <dd className="font-mono tabular-nums text-slate-200">
                      {fileInfo.dimensions.width} × {fileInfo.dimensions.height} px
                    </dd>
                  </div>
                )}
              </dl>

              {isDurationExceeded && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-950/20 p-3 text-xs text-red-200 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Video duration ({duration?.toFixed(1)}s) exceeds the 120-second prototype limit. Please select a shorter clip.
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. Compact Tool Selector */}
      <div
        role="tablist"
        aria-label="Video analysis tools"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-slate-900/90 border border-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTool === 'frame-detection'}
          onClick={() => setActiveTool('frame-detection')}
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium bg-teal-500/20 text-teal-300 border border-teal-500/30 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
        >
          <Film className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Video Frame Detection</span>
        </button>
      </div>

      {/* 4 & 5. Selected Tool Settings, Action Button & Results */}
      <section role="tabpanel" aria-label="Video Frame Detection" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-semibold text-white">Video Frame Detection</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Supports MP4 and WebM up to 25 MB and 120 seconds. Samples frames near 10%, 50%, and 90% of video duration.
            </p>
          </div>
          <StatusBadge status="connected" />
        </div>

        {/* Pre-submission quota & sampling notice */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p>
              Up to 3 sampled frames will be sent to Sightengine. Each analyzed frame consumes image-analysis quota.
            </p>
            <p className="text-slate-400">
              This analysis checks sampled frames only. It does not verify every frame, audio authenticity, or lip synchronization.
            </p>
          </div>
        </div>

        <div>
          <button
            type="button"
            onClick={handleAnalyzeFrames}
            disabled={!selectedFile || isLoading || isDurationExceeded}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Extracting &amp; Analyzing Frames...</span>
              </>
            ) : (
              <>
                <Cpu className="w-4 h-4" aria-hidden="true" />
                <span>Analyze Video Frames</span>
              </>
            )}
          </button>
        </div>

        <div className="space-y-4 pt-2 border-t border-slate-800/80">
          {isLoading && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex items-center gap-2.5"
            >
              <Loader2 className="w-4 h-4 text-teal-400 animate-spin shrink-0" aria-hidden="true" />
              <span>
                Inspecting video metadata, extracting up to 3 sampled frames, and analyzing sequentially via Sightengine...
              </span>
            </div>
          )}

          {apiError && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">Video frame detection error</p>
                <p className="text-xs text-red-200/90 mt-0.5">{apiError}</p>
              </div>
            </div>
          )}

          {analysisResult?.status === 'not_configured' && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
            >
              <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">Not configured</p>
                <p className="text-xs text-amber-200/90 mt-0.5">{analysisResult.message}</p>
              </div>
            </div>
          )}

          {(() => {
            const summary =
              analysisResult && analysisResult.frames.length > 0
                ? computeVideoFrameSummary(analysisResult.frames)
                : null;

            return (
              <>
                {summary && analysisResult && analysisResult.status !== 'not_configured' && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`rounded-xl border p-5 space-y-4 ${
                      summary.isComplete
                        ? 'border-teal-500/30 bg-slate-950/70'
                        : summary.isPartial
                        ? 'border-amber-500/30 bg-amber-950/15'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                      <h3 className="text-sm font-semibold text-white">
                        Sampled-Frame Analysis Summary
                      </h3>
                      <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                        <span className="text-emerald-300">
                          Successful: {summary.successfulCount}
                        </span>
                        <span className="text-red-300">
                          Failed: {summary.failedCount}
                        </span>
                        <span className="text-amber-300">
                          Skipped: {summary.skippedCount}
                        </span>
                      </div>
                    </div>

                    {summary.meanScore !== null && summary.averageLabel ? (
                      <div className="space-y-2">
                        <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                          {summary.averageLabel}
                        </p>
                        <p className="text-2xl sm:text-3xl font-bold text-white tabular-nums">
                          {(summary.meanScore * 100).toFixed(1)}%
                        </p>
                        <p className="text-xs text-slate-300">
                          Average of {summary.successfulCount} analyzed frame
                          {summary.successfulCount === 1 ? '' : 's'}.
                        </p>

                        {summary.isComplete && summary.interpretation && (
                          <div className="pt-2 space-y-1.5">
                            <p className="text-sm font-semibold text-teal-300">
                              {summary.interpretation}
                            </p>
                            <p className="text-xs text-slate-400">
                              The {summary.thresholdPercent}% interpretation threshold is a prototype rule and has not been validated for video-level classification.
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-300">
                        No frames were successfully analyzed, so no aggregate score is displayed.
                      </p>
                    )}

                    <p className="text-xs text-slate-400 pt-2 border-t border-slate-800/80">
                      Only sampled frames were checked. This result does not verify every frame, audio authenticity, or lip synchronization.
                    </p>
                  </div>
                )}

                <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-200">
                      Sampled Frames &amp; Timestamps
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      {analysisResult
                        ? `${analysisResult.frames.length} frame${analysisResult.frames.length === 1 ? '' : 's'}`
                        : '0 frames'}
                    </span>
                  </div>

                  {!analysisResult || analysisResult.frames.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No extracted frames available yet. Only actual sampled frames and provider results returned by the server will appear here.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {analysisResult.frames.map((frame) => {
                        const hasValidScore =
                          frame.status === 'completed' &&
                          isValidFrameScore(frame.aiGeneratedScore);

                        return (
                          <article
                            key={`${frame.frameNumber}-${frame.timestampSeconds}`}
                            className="rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden flex flex-col justify-between"
                          >
                            {frame.thumbnailDataUrl ? (
                              <button
                                type="button"
                                onClick={() => setInspectedFrame(frame)}
                                className="group relative w-full aspect-video bg-slate-950 border-b border-slate-800 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                                aria-label={`Inspect larger view of Frame ${frame.frameNumber} at ${frame.timestampSeconds.toFixed(2)} seconds`}
                              >
                                <img
                                  src={frame.thumbnailDataUrl}
                                  alt={`Sampled frame ${frame.frameNumber} at ${frame.timestampSeconds.toFixed(2)}s`}
                                  className="w-full h-full object-contain"
                                />
                                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-950/85 border border-slate-700 text-[11px] font-medium text-slate-200 group-hover:text-teal-300 transition-colors">
                                  <ZoomIn className="w-3 h-3" aria-hidden="true" />
                                  Inspect
                                </span>
                              </button>
                            ) : (
                              <div className="w-full aspect-video bg-slate-950 border-b border-slate-800 flex items-center justify-center px-4 text-center">
                                <span className="text-xs text-slate-500">
                                  {frame.status === 'skipped'
                                    ? 'Frame not submitted to Sightengine'
                                    : 'Thumbnail unavailable'}
                                </span>
                              </div>
                            )}

                            <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                              <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                                  <span className="text-xs font-semibold text-white">
                                    Frame {frame.frameNumber} (~{frame.targetPercent}%)
                                  </span>
                                  {renderFrameBadge(frame)}
                                </div>

                                <p className="text-xs font-mono tabular-nums text-teal-300">
                                  {formatTimestamp(frame.timestampSeconds)}
                                </p>

                                {hasValidScore && (
                                  <p className="text-base font-bold text-white tabular-nums">
                                    AI-generation score:{' '}
                                    {((frame.aiGeneratedScore as number) * 100).toFixed(1)}%
                                  </p>
                                )}

                                {frame.status !== 'completed' && frame.message && (
                                  <p
                                    className={`text-xs ${
                                      frame.status === 'error'
                                        ? 'text-red-200'
                                        : 'text-amber-200'
                                    }`}
                                  >
                                    {frame.message}
                                  </p>
                                )}
                              </div>

                              <dl className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/70 text-xs">
                                <div>
                                  <dt className="text-slate-400">Provider</dt>
                                  <dd className="font-mono text-slate-200">{frame.provider}</dd>
                                </div>
                                <div>
                                  <dt className="text-slate-400">Model</dt>
                                  <dd className="font-mono text-teal-300">{frame.model}</dd>
                                </div>
                              </dl>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            );
          })()}

          {(analysisResult || apiError) && (
            <div className="pt-2">
              <DownloadReportButton
                filenamePrefix="deepguard-video-frame-detection"
                buildRecord={() =>
                  buildVideoDetectionReportRecord({
                    fileInfo,
                    result: analysisResult,
                    errorMessage: apiError,
                  })
                }
              />
            </div>
          )}
        </div>
      </section>

      {/* Larger Frame Inspection Modal */}
      {inspectedFrame && inspectedFrame.thumbnailDataUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Frame ${inspectedFrame.frameNumber} inspection`}
          onClick={() => setInspectedFrame(null)}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl border border-slate-700 bg-[#0c1328] overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-800">
              <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
                <span className="font-semibold text-white">
                  Frame {inspectedFrame.frameNumber} (~{inspectedFrame.targetPercent}%)
                </span>
                <span className="font-mono tabular-nums text-teal-300">
                  {formatTimestamp(inspectedFrame.timestampSeconds)}
                </span>
                {renderFrameBadge(inspectedFrame)}
              </div>
              <button
                type="button"
                onClick={() => setInspectedFrame(null)}
                aria-label="Close frame preview modal"
                className="p-1.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="bg-black flex items-center justify-center max-h-[70vh] overflow-hidden">
              <img
                src={inspectedFrame.thumbnailDataUrl}
                alt={`Enlarged sampled frame ${inspectedFrame.frameNumber} at ${inspectedFrame.timestampSeconds.toFixed(2)}s`}
                className="max-h-[70vh] w-auto max-w-full object-contain"
              />
            </div>

            <div className="px-5 py-3.5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                {inspectedFrame.status === 'completed' &&
                isValidFrameScore(inspectedFrame.aiGeneratedScore) ? (
                  <span className="font-semibold text-white tabular-nums">
                    AI-generation score:{' '}
                    {(inspectedFrame.aiGeneratedScore * 100).toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-red-200">
                    {inspectedFrame.message || 'Frame analysis did not complete.'}
                  </span>
                )}
              </div>
              <div className="font-mono text-slate-400">
                {inspectedFrame.provider} / {inspectedFrame.model}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

