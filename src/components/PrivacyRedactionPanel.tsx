import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  EyeOff,
  Info,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { SessionCheckEntry, SessionFileInfo } from '../types';
import {
  buildRedactedFilename,
  computePreviewDisplaySize,
  exportRedactedPng,
  mapClientPointToImagePoint,
  normalizeRedactionRect,
  Point2D,
  RedactionExportSummary,
  RedactionRegion,
  validateImageDimensionsForRedaction,
} from '../utils/imageRedaction';
import { formatFileSize } from '../utils/fileUtils';
import { DownloadReportButton } from './shared/DownloadReportButton';
import { buildRedactionReportRecord } from '../utils/reportBuilders';

interface PrivacyRedactionPanelProps {
  selectedFile: File | null;
  previewUrl: string | null;
  fileInfo: SessionFileInfo | null;
  dimensionReadFailed: boolean;
  regions: RedactionRegion[];
  lastExport: RedactionExportSummary | null;
  onAddRegion: (region: RedactionRegion) => void;
  onUndoLast: () => void;
  onClearRegions: () => void;
  onExportSuccess: (summary: RedactionExportSummary) => void;
  onRecordCheck: (entry: SessionCheckEntry) => void;
}

const PREVIEW_MAX_HEIGHT = 520;
const PREVIEW_MAX_BITMAP_SIDE = 2048;

export const PrivacyRedactionPanel: React.FC<PrivacyRedactionPanelProps> = ({
  selectedFile,
  previewUrl,
  fileInfo,
  dimensionReadFailed,
  regions,
  lastExport,
  onAddRegion,
  onUndoLast,
  onClearRegions,
  onExportSuccess,
  onRecordCheck,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decodedImageRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<Point2D | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const [containerWidth, setContainerWidth] = useState<number>(720);
  const [decodeState, setDecodeState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [draftRect, setDraftRect] = useState<Omit<RedactionRegion, 'id'> | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Track responsive container width for exact aspect-ratio preview sizing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const nextWidth = Math.max(240, Math.floor(el.clientWidth));
      setContainerWidth(nextWidth);
    };

    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => updateWidth());
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, [selectedFile]);

  // Decode the current uploaded image whenever previewUrl changes
  useEffect(() => {
    dragStartRef.current = null;
    activePointerIdRef.current = null;
    setDraftRect(null);
    setExportError(null);
    setIsExporting(false);

    if (!selectedFile || !previewUrl) {
      decodedImageRef.current = null;
      setNaturalSize(null);
      setDecodeState('idle');
      setDecodeError(null);
      return;
    }

    if (dimensionReadFailed) {
      decodedImageRef.current = null;
      setNaturalSize(null);
      setDecodeState('error');
      setDecodeError('Unable to decode this image in the browser for local Canvas redaction.');
      return;
    }

    let cancelled = false;
    setDecodeState('loading');
    setDecodeError(null);

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const dimCheck = validateImageDimensionsForRedaction(w, h);
      if (!dimCheck.ok) {
        decodedImageRef.current = null;
        setNaturalSize(null);
        setDecodeState('error');
        setDecodeError(dimCheck.message);
        return;
      }

      decodedImageRef.current = img;
      setNaturalSize({ width: w, height: h });
      setDecodeState('ready');
      setDecodeError(null);
    };

    img.onerror = () => {
      if (cancelled) return;
      decodedImageRef.current = null;
      setNaturalSize(null);
      setDecodeState('error');
      setDecodeError('Unable to load or decode this image for local Canvas redaction.');
    };

    img.src = previewUrl;

    return () => {
      cancelled = true;
    };
  }, [selectedFile, previewUrl, dimensionReadFailed]);

  // Render preview image + solid black redactions + active drag selection onto Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const img = decodedImageRef.current;
    if (!canvas || !img || !naturalSize || decodeState !== 'ready') return;

    const longestSide = Math.max(naturalSize.width, naturalSize.height);
    const bitmapScale =
      longestSide > PREVIEW_MAX_BITMAP_SIDE ? PREVIEW_MAX_BITMAP_SIDE / longestSide : 1;
    const targetBitmapW = Math.max(1, Math.round(naturalSize.width * bitmapScale));
    const targetBitmapH = Math.max(1, Math.round(naturalSize.height * bitmapScale));

    if (canvas.width !== targetBitmapW || canvas.height !== targetBitmapH) {
      canvas.width = targetBitmapW;
      canvas.height = targetBitmapH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const scaleX = targetBitmapW / naturalSize.width;
    const scaleY = targetBitmapH / naturalSize.height;

    ctx.clearRect(0, 0, targetBitmapW, targetBitmapH);
    ctx.drawImage(img, 0, 0, targetBitmapW, targetBitmapH);

    // Committed redactions: fully opaque black rectangles
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    for (const region of regions) {
      ctx.fillRect(
        region.x * scaleX,
        region.y * scaleY,
        region.width * scaleX,
        region.height * scaleY
      );
    }
    ctx.restore();

    // Active drag selection preview
    if (draftRect) {
      const dx = draftRect.x * scaleX;
      const dy = draftRect.y * scaleY;
      const dw = draftRect.width * scaleX;
      const dh = draftRect.height * scaleY;

      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.fillRect(dx, dy, dw, dh);
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = Math.max(1.5, Math.min(targetBitmapW, targetBitmapH) * 0.003);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(dx, dy, dw, dh);
      ctx.restore();
    }
  }, [naturalSize, decodeState, regions, draftRect]);

  const previewSize = naturalSize
    ? computePreviewDisplaySize(
        naturalSize.width,
        naturalSize.height,
        containerWidth,
        PREVIEW_MAX_HEIGHT
      )
    : null;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (decodeState !== 'ready' || !naturalSize || isExporting) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const startPoint = mapClientPointToImagePoint(
      e.clientX,
      e.clientY,
      rect,
      naturalSize.width,
      naturalSize.height
    );

    dragStartRef.current = startPoint;
    activePointerIdRef.current = e.pointerId;
    setDraftRect(null);
    setExportError(null);

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore environments without pointer capture support
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (
      activePointerIdRef.current !== e.pointerId ||
      !dragStartRef.current ||
      !naturalSize ||
      decodeState !== 'ready'
    ) {
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const currentPoint = mapClientPointToImagePoint(
      e.clientX,
      e.clientY,
      rect,
      naturalSize.width,
      naturalSize.height
    );

    const normalized = normalizeRedactionRect(
      dragStartRef.current,
      currentPoint,
      naturalSize.width,
      naturalSize.height
    );
    setDraftRect(normalized);
  };

  const finishDrag = (e: React.PointerEvent<HTMLCanvasElement>, commit: boolean) => {
    if (activePointerIdRef.current !== e.pointerId) return;

    const canvas = e.currentTarget;
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore pointer release errors
    }

    const startPoint = dragStartRef.current;
    dragStartRef.current = null;
    activePointerIdRef.current = null;
    setDraftRect(null);

    if (!commit || !startPoint || !naturalSize || decodeState !== 'ready') return;

    const rect = canvas.getBoundingClientRect();
    const endPoint = mapClientPointToImagePoint(
      e.clientX,
      e.clientY,
      rect,
      naturalSize.width,
      naturalSize.height
    );

    const normalized = normalizeRedactionRect(
      startPoint,
      endPoint,
      naturalSize.width,
      naturalSize.height
    );
    if (normalized) {
      onAddRegion({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        ...normalized,
      });
    }
  };

  const handleDownloadRedacted = async () => {
    const img = decodedImageRef.current;
    if (!selectedFile || !img || decodeState !== 'ready' || regions.length === 0 || isExporting) {
      return;
    }

    setIsExporting(true);
    setExportError(null);

    let downloadUrl: string | null = null;
    try {
      const { blob, width, height } = await exportRedactedPng(img, regions);
      const exportFilename = buildRedactedFilename(selectedFile.name);

      downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = exportFilename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      const summary: RedactionExportSummary = {
        filename: exportFilename,
        width,
        height,
        regionCount: regions.length,
        sizeBytes: blob.size,
        exportedAt: new Date().toISOString(),
      };
      onExportSuccess(summary);

      onRecordCheck({
        id: `${Date.now()}-redaction`,
        featureName: 'Privacy Redaction',
        section: 'image',
        outcome: 'completed',
        timestamp: summary.exportedAt,
        message: `Exported flattened PNG (${width} × ${height} px) with ${regions.length} black redaction region(s).`,
        detectorOrProvider: 'Browser Canvas (local processing)',
        fileInfo: fileInfo || undefined,
        reportRecord: buildRedactionReportRecord({ fileInfo, exportSummary: summary }),
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to export the redacted PNG image in the browser.';
      setExportError(msg);
      onRecordCheck({
        id: `${Date.now()}-redaction-err`,
        featureName: 'Privacy Redaction',
        section: 'image',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Browser Canvas (local processing)',
        fileInfo: fileInfo || undefined,
      });
    } finally {
      if (downloadUrl) {
        const urlToRevoke = downloadUrl;
        window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1500);
      }
      setIsExporting(false);
    }
  };

  const isReady = decodeState === 'ready' && Boolean(naturalSize);

  return (
    <section
      role="tabpanel"
      aria-label="Privacy Redaction"
      className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-white">Privacy Redaction</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Processed locally in your browser using Canvas. No image data or redactions leave your device.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 whitespace-nowrap shrink-0">
          <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Local (In-Browser)</span>
        </span>
      </div>

      {/* Required manual redaction guidance */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-medium text-slate-100">
            Manually cover sensitive areas before sharing. Review the downloaded image to confirm all sensitive information is hidden.
          </p>
          <p className="text-slate-400">
            Click and drag in any direction on the image below to draw solid black rectangles. Exported PNG files permanently overwrite covered pixels without copying original EXIF metadata, while leaving your original uploaded file unchanged.
          </p>
        </div>
      </div>

      {!selectedFile ? (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex items-center gap-2.5">
          <Info className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
          <span>Please upload an image above to draw privacy redactions locally in your browser.</span>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Interactive Canvas Container */}
          <div ref={containerRef} className="w-full space-y-2.5">
            {decodeState === 'loading' && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-8 flex items-center justify-center gap-2.5 text-xs text-slate-300">
                <Loader2 className="w-4 h-4 animate-spin text-teal-400" aria-hidden="true" />
                <span>Preparing local Canvas editor...</span>
              </div>
            )}

            {decodeState === 'error' && decodeError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Unable to prepare image for redaction</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{decodeError}</p>
                </div>
              </div>
            )}

            {isReady && previewSize && naturalSize && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono tabular-nums">
                  <span>
                    Export dimensions: {naturalSize.width.toLocaleString()} ×{' '}
                    {naturalSize.height.toLocaleString()} px (PNG)
                  </span>
                  <span>
                    Redacted regions: {regions.length}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 flex items-center justify-center overflow-hidden">
                  <canvas
                    ref={canvasRef}
                    aria-label="Interactive privacy redaction canvas. Click and drag to cover sensitive areas with black rectangles."
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={(e) => finishDrag(e, true)}
                    onPointerCancel={(e) => finishDrag(e, false)}
                    style={{
                      width: `${previewSize.width}px`,
                      height: `${previewSize.height}px`,
                    }}
                    className="block rounded border border-slate-800 cursor-crosshair select-none touch-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Action Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleDownloadRedacted}
              disabled={!isReady || regions.length === 0 || isExporting}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Exporting PNG...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>Download Redacted Image</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setExportError(null);
                onUndoLast();
              }}
              disabled={!isReady || regions.length === 0 || isExporting}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Undo Last</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setExportError(null);
                onClearRegions();
              }}
              disabled={!isReady || regions.length === 0 || isExporting}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-red-300 border border-slate-800 font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Clear Redactions</span>
            </button>
          </div>

          {isReady && regions.length === 0 && !exportError && !lastExport && (
            <p className="text-xs text-slate-400">
              Click and drag across the image preview to place one or more black rectangles over sensitive areas, then click &quot;Download Redacted Image&quot;.
            </p>
          )}

          {exportError && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">Redacted image export failed</p>
                <p className="text-xs text-red-200/90 mt-0.5">{exportError}</p>
              </div>
            </div>
          )}

          {lastExport && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-4 space-y-1.5 text-xs"
            >
              <div className="flex items-center gap-2 font-semibold text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                <span>Flattened PNG exported: {lastExport.filename}</span>
              </div>
              <p className="text-slate-300 font-mono tabular-nums">
                {lastExport.width.toLocaleString()} × {lastExport.height.toLocaleString()} px ·{' '}
                {formatFileSize(lastExport.sizeBytes)} · {lastExport.regionCount} covered region(s) · EXIF metadata omitted
              </p>
              <p className="text-slate-300">
                Review the downloaded image to confirm all sensitive information is hidden. Your original uploaded image remains unchanged.
              </p>
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-privacy-redaction"
                  buildRecord={() =>
                    buildRedactionReportRecord({
                      fileInfo,
                      exportSummary: lastExport,
                    })
                  }
                />
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
