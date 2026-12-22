import React, { useEffect, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Trash2,
  Cpu,
  Loader2,
  Database,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  AlertCircle,
  Info,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronRight,
  MapPin,
  Link2,
  ScanText,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
} from 'lucide-react';
import {
  C2paVerificationResponse,
  ImageDetectionResponse,
  ImageToolId,
  SessionCheckEntry,
  SessionFileInfo,
} from '../types';
import { StatusBadge } from './shared/StatusBadge';
import { FileUploadZone } from './shared/FileUploadZone';
import { WorkspaceHeader } from './shared/WorkspaceHeader';
import { UrlCheckResultPanel } from './shared/UrlCheckResultPanel';
import { computeFileSha256, formatFileSize } from '../utils/fileUtils';
import {
  ExtractedImageMetadata,
  inspectImageMetadata,
} from '../utils/exifMetadata';
import { decodeQrFromImageFile, QrDecodeResult } from '../utils/qrDecoder';
import { checkUrlSafety, UrlCheckApiResponse } from '../utils/urlCheckClient';
import { PrivacyRedactionPanel } from './PrivacyRedactionPanel';
import { ScreenshotPhishingPanel } from './shared/ScreenshotPhishingPanel';
import { RedactionExportSummary, RedactionRegion } from '../utils/imageRedaction';
import {
  assessImageQualityLocally,
  BRIGHT_MEAN_LUMINANCE_THRESHOLD,
  DARK_MEAN_LUMINANCE_THRESHOLD,
  EXTREME_CLIPPING_PERCENT_THRESHOLD,
  ImageQualityAssessmentResult,
  LOW_RESOLUTION_PIXELS,
  LOW_RESOLUTION_SHORT_SIDE_PX,
  LOW_SHARPNESS_LAPLACIAN_VAR,
  MAX_QUALITY_MEASURE_SIDE,
  NEAR_BLACK_LUMINANCE_CUTOFF,
  NEAR_WHITE_LUMINANCE_CUTOFF,
} from '../utils/imageQuality';
import { verifyImageC2pa } from '../utils/c2paClient';
import { DownloadReportButton } from './shared/DownloadReportButton';
import {
  buildC2paReportRecord,
  buildExifMetadataReportRecord,
  buildImageDetectionReportRecord,
  buildImageQualityReportRecord,
  buildQrReportRecord,
  buildUrlCheckReportRecord,
} from '../utils/reportBuilders';

const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface ImageAnalysisProps {
  activeTool: ImageToolId;
  onToolChange: (tool: ImageToolId) => void;
  onBackHome: () => void;
  onCheckDecodedUrl: (url: string) => void;
  onRecordCheck: (entry: SessionCheckEntry) => void;
}

export const ImageAnalysis: React.FC<ImageAnalysisProps> = ({
  activeTool,
  onToolChange,
  onBackHome,
  onCheckDecodedUrl,
  onRecordCheck,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileInfo, setFileInfo] = useState<SessionFileInfo | null>(null);
  const [dimensionReadFailed, setDimensionReadFailed] = useState<boolean>(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Separate preserved results for each image tool
  const [isDetectLoading, setIsDetectLoading] = useState<boolean>(false);
  const [detectionResult, setDetectionResult] = useState<ImageDetectionResponse | null>(null);
  const [detectionError, setDetectionError] = useState<string | null>(null);

  const imageSessionIdRef = useRef<number>(0);
  const detectRequestIdRef = useRef<number>(0);
  const metadataRequestIdRef = useRef<number>(0);
  const qrRequestIdRef = useRef<number>(0);
  const qrUrlCheckRequestIdRef = useRef<number>(0);
  const qualityRequestIdRef = useRef<number>(0);
  const c2paRequestIdRef = useRef<number>(0);
  const previewUrlRef = useRef<string | null>(null);
  const dimensionsRef = useRef<{ width: number; height: number } | undefined>(undefined);
  const fileInfoPromiseRef = useRef<Promise<SessionFileInfo | null> | null>(null);

  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      imageSessionIdRef.current += 1;
      detectRequestIdRef.current += 1;
      metadataRequestIdRef.current += 1;
      qrRequestIdRef.current += 1;
      qrUrlCheckRequestIdRef.current += 1;
      qualityRequestIdRef.current += 1;
      c2paRequestIdRef.current += 1;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const [isMetadataLoading, setIsMetadataLoading] = useState<boolean>(false);
  const [metadataResult, setMetadataResult] = useState<ExtractedImageMetadata | null>(null);
  const [showGpsCoordinates, setShowGpsCoordinates] = useState<boolean>(false);
  const [showAdditionalMetadata, setShowAdditionalMetadata] = useState<boolean>(false);

  const [isQrLoading, setIsQrLoading] = useState<boolean>(false);
  const [qrResult, setQrResult] = useState<QrDecodeResult | null>(null);
  const [isQrUrlChecking, setIsQrUrlChecking] = useState<boolean>(false);
  const [qrUrlCheckResult, setQrUrlCheckResult] = useState<UrlCheckApiResponse | null>(null);
  const [qrUrlCheckError, setQrUrlCheckError] = useState<string | null>(null);

  const [isC2paLoading, setIsC2paLoading] = useState<boolean>(false);
  const [c2paResult, setC2paResult] = useState<C2paVerificationResponse | null>(null);
  const [c2paError, setC2paError] = useState<string | null>(null);
  const [isQualityLoading, setIsQualityLoading] = useState<boolean>(false);
  const [qualityResult, setQualityResult] = useState<ImageQualityAssessmentResult | null>(null);
  const [qualityError, setQualityError] = useState<string | null>(null);

  const [redactionRegions, setRedactionRegions] = useState<RedactionRegion[]>([]);
  const [lastRedactionExport, setLastRedactionExport] = useState<RedactionExportSummary | null>(null);

  const tools: { id: ImageToolId; label: string; icon: React.ReactNode }[] = [
    {
      id: 'detection',
      label: 'AI-Generated Detection',
      icon: <Cpu className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'metadata',
      label: 'Metadata & EXIF',
      icon: <Database className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'qr',
      label: 'QR Code Threat',
      icon: <QrCode className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'screenshot-phishing',
      label: 'Screenshot Phishing',
      icon: <ScanText className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'redaction',
      label: 'Privacy Redaction',
      icon: <EyeOff className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'c2pa',
      label: 'C2PA Credentials',
      icon: <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'quality',
      label: 'Image Quality',
      icon: <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  ];

  const clearAllToolResults = () => {
    detectRequestIdRef.current += 1;
    metadataRequestIdRef.current += 1;
    qrRequestIdRef.current += 1;
    qrUrlCheckRequestIdRef.current += 1;
    qualityRequestIdRef.current += 1;
    c2paRequestIdRef.current += 1;
    setIsDetectLoading(false);
    setDetectionResult(null);
    setDetectionError(null);
    setIsMetadataLoading(false);
    setMetadataResult(null);
    setShowGpsCoordinates(false);
    setShowAdditionalMetadata(false);
    setIsQrLoading(false);
    setQrResult(null);
    setIsQrUrlChecking(false);
    setQrUrlCheckResult(null);
    setQrUrlCheckError(null);
    setRedactionRegions([]);
    setLastRedactionExport(null);
    setIsC2paLoading(false);
    setC2paResult(null);
    setC2paError(null);
    setIsQualityLoading(false);
    setQualityResult(null);
    setQualityError(null);
  };

  const resolveCurrentFileInfo = async (): Promise<SessionFileInfo | null> => {
    if (fileInfo) return fileInfo;
    if (fileInfoPromiseRef.current) {
      return fileInfoPromiseRef.current;
    }
    return null;
  };

  const validateAndSetFile = async (file: File) => {
    setValidationError(null);

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setValidationError(
        `Image size exceeds the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(2)} MB). Please select a smaller image.`
      );
      return;
    }

    const hasValidMime = ALLOWED_IMAGE_TYPES.includes(file.type.toLowerCase());
    const hasValidExt = ALLOWED_IMAGE_EXTS.some((ext) => file.name.toLowerCase().endsWith(ext));

    if (!hasValidMime && !hasValidExt) {
      setValidationError('Unsupported image format. Allowed formats are JPG, JPEG, PNG, and WebP.');
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    // Clear old image results and invalidate any in-flight async operations
    const activeSessionId = ++imageSessionIdRef.current;
    clearAllToolResults();
    dimensionsRef.current = undefined;
    fileInfoPromiseRef.current = null;
    setFileInfo(null);
    setDimensionReadFailed(false);

    setSelectedFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);

    const img = new Image();
    img.onload = () => {
      if (imageSessionIdRef.current !== activeSessionId) {
        return;
      }
      const dims = { width: img.naturalWidth, height: img.naturalHeight };
      dimensionsRef.current = dims;
      setDimensionReadFailed(false);
      setFileInfo((prev) => (prev ? { ...prev, dimensions: dims } : prev));
    };
    img.onerror = () => {
      if (imageSessionIdRef.current !== activeSessionId) {
        return;
      }
      setDimensionReadFailed(true);
    };
    img.src = url;

    const infoPromise = computeFileSha256(file).then((sha256): SessionFileInfo | null => {
      if (imageSessionIdRef.current !== activeSessionId) {
        return null;
      }
      const baseInfo: SessionFileInfo = {
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || 'image/*',
        sha256,
        dimensions: dimensionsRef.current,
      };
      setFileInfo(baseInfo);
      return baseInfo;
    });
    fileInfoPromiseRef.current = infoPromise;
    await infoPromise;
  };

  const handleClear = () => {
    imageSessionIdRef.current += 1;
    dimensionsRef.current = undefined;
    fileInfoPromiseRef.current = null;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setFileInfo(null);
    setDimensionReadFailed(false);
    setPreviewUrl(null);
    setValidationError(null);
    clearAllToolResults();
  };

  // Explicit tool actions (never auto-triggered on tab switch)
  const handleAnalyzeImage = async () => {
    if (!selectedFile) {
      setValidationError('Please select an image file first.');
      return;
    }
    if (isDetectLoading) {
      return;
    }

    const activeSessionId = imageSessionIdRef.current;
    const activeRequestId = ++detectRequestIdRef.current;

    setIsDetectLoading(true);
    setDetectionResult(null);
    setDetectionError(null);

    try {
      const formData = new FormData();
      formData.append('image', selectedFile);

      const response = await fetch('/api/analyze/image', {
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

      const data = (await response.json()) as Partial<ImageDetectionResponse>;
      const resolvedFileInfo = await resolveCurrentFileInfo();

      // Ignore stale responses if the image changed or was cleared
      if (
        imageSessionIdRef.current !== activeSessionId ||
        detectRequestIdRef.current !== activeRequestId
      ) {
        return;
      }

      const normalized: ImageDetectionResponse = {
        status: data.status || 'error',
        analysisType: 'image',
        provider: 'Sightengine',
        model: 'genai',
        message: data.message || `Server responded with status code ${response.status}.`,
        disclaimer: data.disclaimer,
        aiGeneratedScore: data.aiGeneratedScore,
        requestId: data.requestId,
        errorCode: data.errorCode,
        timestamp: data.timestamp || new Date().toISOString(),
        details: data.details,
      };

      if (normalized.status === 'not_configured') {
        setDetectionResult(normalized);
        onRecordCheck({
          id: `${Date.now()}-img-unconfigured`,
          featureName: 'AI-Generated Image Detection',
          section: 'image',
          outcome: 'unconfigured',
          timestamp: normalized.timestamp,
          message: normalized.message,
          detectorOrProvider: 'Sightengine (genai)',
          fileInfo: resolvedFileInfo || undefined,
          reportRecord:
            buildImageDetectionReportRecord({ fileInfo: resolvedFileInfo, result: normalized }) ||
            undefined,
        });
        return;
      }

      if (!response.ok || normalized.status === 'error') {
        setDetectionError(normalized.message);
        onRecordCheck({
          id: `${Date.now()}-img-err`,
          featureName: 'AI-Generated Image Detection',
          section: 'image',
          outcome: 'failed',
          timestamp: normalized.timestamp,
          message: normalized.message,
          detectorOrProvider: 'Sightengine (genai)',
          fileInfo: resolvedFileInfo || undefined,
          reportRecord:
            buildImageDetectionReportRecord({
              fileInfo: resolvedFileInfo,
              errorMessage: normalized.message,
            }) || undefined,
        });
        return;
      }

      const score = normalized.aiGeneratedScore;
      if (
        normalized.status !== 'completed' ||
        typeof score !== 'number' ||
        !Number.isFinite(score) ||
        score < 0 ||
        score > 1
      ) {
        const invalidMsg = 'Sightengine response did not include a valid AI-generation score.';
        setDetectionError(invalidMsg);
        onRecordCheck({
          id: `${Date.now()}-img-invalid`,
          featureName: 'AI-Generated Image Detection',
          section: 'image',
          outcome: 'failed',
          timestamp: new Date().toISOString(),
          message: invalidMsg,
          detectorOrProvider: 'Sightengine (genai)',
          fileInfo: resolvedFileInfo || undefined,
          reportRecord:
            buildImageDetectionReportRecord({
              fileInfo: resolvedFileInfo,
              errorMessage: invalidMsg,
            }) || undefined,
        });
        return;
      }

      setDetectionResult(normalized);
      onRecordCheck({
        id: `${Date.now()}-img`,
        featureName: 'AI-Generated Image Detection',
        section: 'image',
        outcome: 'completed',
        timestamp: normalized.timestamp,
        message: `AI-generation score: ${(score * 100).toFixed(1)}%`,
        detectorOrProvider: 'Sightengine (genai)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord:
          buildImageDetectionReportRecord({ fileInfo: resolvedFileInfo, result: normalized }) ||
          undefined,
      });
    } catch (err: unknown) {
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        imageSessionIdRef.current !== activeSessionId ||
        detectRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Network error communicating with DeepGuard server.';
      setDetectionError(msg);
      onRecordCheck({
        id: `${Date.now()}-img-fail`,
        featureName: 'AI-Generated Image Detection',
        section: 'image',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Sightengine (genai)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord:
          buildImageDetectionReportRecord({ fileInfo: resolvedFileInfo, errorMessage: msg }) ||
          undefined,
      });
    } finally {
      if (
        imageSessionIdRef.current === activeSessionId &&
        detectRequestIdRef.current === activeRequestId
      ) {
        setIsDetectLoading(false);
      }
    }
  };

  const handleInspectMetadata = async () => {
    if (!selectedFile || isMetadataLoading) return;

    const activeSessionId = imageSessionIdRef.current;
    const activeRequestId = ++metadataRequestIdRef.current;

    setIsMetadataLoading(true);
    setShowGpsCoordinates(false);
    setShowAdditionalMetadata(false);

    try {
      const resolvedFileInfo = await resolveCurrentFileInfo();
      const result = await inspectImageMetadata(
        selectedFile,
        resolvedFileInfo?.dimensions ?? dimensionsRef.current ?? null
      );
      if (
        imageSessionIdRef.current !== activeSessionId ||
        metadataRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      setMetadataResult(result);

      const summaryMessage =
        result.status === 'ok'
          ? 'Embedded metadata extracted locally in browser.'
          : result.statusMessage || 'Metadata inspection completed.';

      onRecordCheck({
        id: `${Date.now()}-exif`,
        featureName: 'Metadata & EXIF Inspection',
        section: 'image',
        outcome: result.status === 'error' ? 'failed' : 'completed',
        timestamp: result.inspectedAt,
        message: summaryMessage,
        detectorOrProvider: 'exifr (local browser processing)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord: buildExifMetadataReportRecord({ fileInfo: resolvedFileInfo, result }),
      });
    } catch (err) {
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        imageSessionIdRef.current !== activeSessionId ||
        metadataRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unexpected failure during metadata inspection.';
      const fallbackError: ExtractedImageMetadata = {
        status: 'error',
        statusMessage: msg,
        parseWarnings: [],
        inspectedAt: new Date().toISOString(),
        fileDetails: {
          name: selectedFile.name,
          sizeBytes: selectedFile.size,
          mimeType: selectedFile.type || 'Not reported',
        },
        imageProperties: {
          width: resolvedFileInfo?.dimensions?.width ?? null,
          height: resolvedFileInfo?.dimensions?.height ?? null,
        },
        cameraDetails: {
          manufacturer: 'Not present',
          model: 'Not present',
          lens: 'Not present',
          iso: 'Not present',
          exposureTime: 'Not present',
          aperture: 'Not present',
          focalLength: 'Not present',
        },
        dates: {
          captureDate: 'Not present',
          modificationDate: 'Not present',
          captureHasTimezone: false,
          modificationHasTimezone: false,
        },
        software: {
          software: 'Not present',
          editingTools: 'Not present',
        },
        gps: { present: false },
        additionalMetadata: [],
      };
      setMetadataResult(fallbackError);
      onRecordCheck({
        id: `${Date.now()}-exif-err`,
        featureName: 'Metadata & EXIF Inspection',
        section: 'image',
        outcome: 'failed',
        timestamp: fallbackError.inspectedAt,
        message: msg,
        detectorOrProvider: 'exifr (local browser processing)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord: buildExifMetadataReportRecord({
          fileInfo: resolvedFileInfo,
          result: fallbackError,
        }),
      });
    } finally {
      if (
        imageSessionIdRef.current === activeSessionId &&
        metadataRequestIdRef.current === activeRequestId
      ) {
        setIsMetadataLoading(false);
      }
    }
  };

  const handleReadQr = async () => {
    if (!selectedFile || isQrLoading) return;

    const activeSessionId = imageSessionIdRef.current;
    const activeRequestId = ++qrRequestIdRef.current;
    qrUrlCheckRequestIdRef.current += 1;
    setIsQrLoading(true);
    setQrResult(null);
    setIsQrUrlChecking(false);
    setQrUrlCheckResult(null);
    setQrUrlCheckError(null);

    try {
      const result = await decodeQrFromImageFile(selectedFile);
      const resolvedFileInfo = await resolveCurrentFileInfo();

      // Prevent stale asynchronous results from appearing for a different image
      if (
        imageSessionIdRef.current !== activeSessionId ||
        qrRequestIdRef.current !== activeRequestId
      ) {
        return;
      }

      setQrResult(result);
      onRecordCheck({
        id: `${Date.now()}-qr`,
        featureName: 'QR Code Threat Analysis',
        section: 'image',
        outcome: result.status === 'error' ? 'failed' : 'completed',
        timestamp: result.decodedAt,
        message: result.message,
        detectorOrProvider: 'jsQR (local browser processing)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord: buildQrReportRecord({ fileInfo: resolvedFileInfo, qrResult: result }),
      });
    } catch (err) {
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        imageSessionIdRef.current !== activeSessionId ||
        qrRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Unexpected error while decoding QR code from image.';
      const errResult: QrDecodeResult = {
        status: 'error',
        isHttpUrl: false,
        message: msg,
        decodedAt: new Date().toISOString(),
      };
      setQrResult(errResult);
      onRecordCheck({
        id: `${Date.now()}-qr-err`,
        featureName: 'QR Code Threat Analysis',
        section: 'image',
        outcome: 'failed',
        timestamp: errResult.decodedAt,
        message: msg,
        detectorOrProvider: 'jsQR (local browser processing)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord: buildQrReportRecord({ fileInfo: resolvedFileInfo, qrResult: errResult }),
      });
    } finally {
      if (
        imageSessionIdRef.current === activeSessionId &&
        qrRequestIdRef.current === activeRequestId
      ) {
        setIsQrLoading(false);
      }
    }
  };

  const handleCheckQrUrl = async () => {
    if (
      !selectedFile ||
      qrResult?.status !== 'decoded' ||
      !qrResult.isHttpUrl ||
      !qrResult.rawText ||
      isQrUrlChecking
    ) {
      return;
    }

    const activeSessionId = imageSessionIdRef.current;
    const activeCheckId = ++qrUrlCheckRequestIdRef.current;
    const targetUrl = qrResult.rawText;

    setIsQrUrlChecking(true);
    setQrUrlCheckResult(null);
    setQrUrlCheckError(null);

    try {
      const response = await checkUrlSafety(targetUrl);
      const resolvedFileInfo = await resolveCurrentFileInfo();

      if (
        imageSessionIdRef.current !== activeSessionId ||
        qrUrlCheckRequestIdRef.current !== activeCheckId
      ) {
        return;
      }

      setQrUrlCheckResult(response);
      onRecordCheck({
        id: `${Date.now()}-qr-url`,
        featureName: 'QR Code Threat Analysis',
        section: 'image',
        outcome:
          response.status === 'not_configured'
            ? 'unconfigured'
            : response.status === 'error'
            ? 'failed'
            : 'completed',
        timestamp: response.checkedAt,
        message: response.message,
        detectorOrProvider: 'Google Safe Browsing v4 (/api/url/check)',
        fileInfo: resolvedFileInfo || undefined,
        inputSummary: qrResult.parsedHostname || targetUrl,
        reportRecord:
          (await buildUrlCheckReportRecord({
            url: targetUrl,
            result: response,
            fileInfo: resolvedFileInfo,
            featureName: 'QR Code Threat Analysis',
            workspace: 'image',
          })) || undefined,
      });
    } catch (err: unknown) {
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        imageSessionIdRef.current !== activeSessionId ||
        qrUrlCheckRequestIdRef.current !== activeCheckId
      ) {
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Network error while checking decoded URL.';
      setQrUrlCheckError(msg);
      onRecordCheck({
        id: `${Date.now()}-qr-url-err`,
        featureName: 'QR Code Threat Analysis',
        section: 'image',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Google Safe Browsing v4 (/api/url/check)',
        fileInfo: resolvedFileInfo || undefined,
        inputSummary: qrResult.parsedHostname || targetUrl,
        reportRecord:
          (await buildUrlCheckReportRecord({
            url: targetUrl,
            errorMessage: msg,
            fileInfo: resolvedFileInfo,
            featureName: 'QR Code Threat Analysis',
            workspace: 'image',
          })) || undefined,
      });
    } finally {
      if (
        imageSessionIdRef.current === activeSessionId &&
        qrUrlCheckRequestIdRef.current === activeCheckId
      ) {
        setIsQrUrlChecking(false);
      }
    }
  };

  const handleVerifyC2pa = async () => {
    if (!selectedFile || isC2paLoading) return;

    const activeSessionId = imageSessionIdRef.current;
    const activeRequestId = ++c2paRequestIdRef.current;

    setIsC2paLoading(true);
    setC2paResult(null);
    setC2paError(null);

    try {
      const { data } = await verifyImageC2pa(selectedFile);
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        imageSessionIdRef.current !== activeSessionId ||
        c2paRequestIdRef.current !== activeRequestId
      ) {
        return;
      }

      setC2paResult(data);
      const outcome =
        data.status === 'validation_completed' || data.status === 'no_credentials'
          ? 'completed'
          : data.status === 'validation_unavailable'
          ? 'skipped'
          : 'failed';

      onRecordCheck({
        id: `${Date.now()}-c2pa`,
        featureName: 'C2PA Content Credentials Verification',
        section: 'image',
        outcome,
        timestamp: data.verifiedAt,
        message: data.message,
        detectorOrProvider: data.sdk,
        fileInfo: resolvedFileInfo || undefined,
        reportRecord: buildC2paReportRecord({ fileInfo: resolvedFileInfo, result: data }) || undefined,
      });
    } catch (err: unknown) {
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        imageSessionIdRef.current !== activeSessionId ||
        c2paRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Network error communicating with Content Credentials verifier.';
      setC2paError(msg);
      onRecordCheck({
        id: `${Date.now()}-c2pa-fail`,
        featureName: 'C2PA Content Credentials Verification',
        section: 'image',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: '@contentauth/c2pa-node',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord:
          buildC2paReportRecord({ fileInfo: resolvedFileInfo, errorMessage: msg }) || undefined,
      });
    } finally {
      if (
        imageSessionIdRef.current === activeSessionId &&
        c2paRequestIdRef.current === activeRequestId
      ) {
        setIsC2paLoading(false);
      }
    }
  };

  const handleAssessQuality = async () => {
    if (!selectedFile || isQualityLoading) return;

    const activeSessionId = imageSessionIdRef.current;
    const activeRequestId = ++qualityRequestIdRef.current;

    setIsQualityLoading(true);
    setQualityResult(null);
    setQualityError(null);

    try {
      const outcome = await assessImageQualityLocally(selectedFile);
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        imageSessionIdRef.current !== activeSessionId ||
        qualityRequestIdRef.current !== activeRequestId
      ) {
        return;
      }

      if (outcome.status === 'error') {
        setQualityError(outcome.message);
        onRecordCheck({
          id: `${Date.now()}-quality-err`,
          featureName: 'Image Quality Assessment',
          section: 'image',
          outcome: 'failed',
          timestamp: new Date().toISOString(),
          message: outcome.message,
          detectorOrProvider: 'Browser Canvas (local processing)',
          fileInfo: resolvedFileInfo || undefined,
          reportRecord:
            buildImageQualityReportRecord({
              fileInfo: resolvedFileInfo,
              errorMessage: outcome.message,
            }) || undefined,
        });
        return;
      }

      setQualityResult(outcome);
      onRecordCheck({
        id: `${Date.now()}-quality`,
        featureName: 'Image Quality Assessment',
        section: 'image',
        outcome: 'completed',
        timestamp: outcome.inspectedAt,
        message: `${outcome.originalWidth}×${outcome.originalHeight} px · Laplacian variance ${outcome.laplacianVariance.toFixed(1)} · Mean luminance ${outcome.meanLuminance.toFixed(1)}/255`,
        detectorOrProvider: 'Browser Canvas (local processing)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord:
          buildImageQualityReportRecord({ fileInfo: resolvedFileInfo, result: outcome }) || undefined,
      });
    } catch (err: unknown) {
      const resolvedFileInfo = await resolveCurrentFileInfo();
      if (
        imageSessionIdRef.current !== activeSessionId ||
        qualityRequestIdRef.current !== activeRequestId
      ) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'Unexpected failure measuring image quality.';
      setQualityError(msg);
      onRecordCheck({
        id: `${Date.now()}-quality-fail`,
        featureName: 'Image Quality Assessment',
        section: 'image',
        outcome: 'failed',
        timestamp: new Date().toISOString(),
        message: msg,
        detectorOrProvider: 'Browser Canvas (local processing)',
        fileInfo: resolvedFileInfo || undefined,
        reportRecord:
          buildImageQualityReportRecord({ fileInfo: resolvedFileInfo, errorMessage: msg }) ||
          undefined,
      });
    } finally {
      if (
        imageSessionIdRef.current === activeSessionId &&
        qualityRequestIdRef.current === activeRequestId
      ) {
        setIsQualityLoading(false);
      }
    }
  };

  const handleAddRedactionRegion = (region: RedactionRegion) => {
    setRedactionRegions((prev) => [...prev, region]);
    setLastRedactionExport(null);
  };

  const handleUndoRedaction = () => {
    setRedactionRegions((prev) => prev.slice(0, -1));
    setLastRedactionExport(null);
  };

  const handleClearRedactions = () => {
    setRedactionRegions([]);
    setLastRedactionExport(null);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 py-2">
      {/* 1. Title & Back to Home */}
      <WorkspaceHeader
        title="Image Analysis"
        subtitle="Upload an image once and switch between inspection tools without re-uploading."
        onBackHome={onBackHome}
      />

      {/* 2. Shared Image Input & Preview Area */}
      <section aria-label="Image upload and preview" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-5">
        {!selectedFile ? (
          <FileUploadZone
            inputId="image-workspace-upload"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            title="Select or drag and drop an image"
            formatsLabel="JPG, JPEG, PNG, WebP"
            maxSizeLabel="10 MB max"
            helperNote="Selecting an image shows a local preview without running any analysis automatically."
            icon={<ImageIcon className="w-6 h-6" aria-hidden="true" />}
            onFileSelected={validateAndSetFile}
            validationError={validationError}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 flex items-center justify-center min-h-[220px] max-h-[320px]">
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt={`Preview of ${selectedFile.name}`}
                  className="max-h-[320px] w-auto max-w-full object-contain mx-auto"
                />
              )}
              <button
                type="button"
                onClick={handleClear}
                className="absolute top-3 right-3 p-2 rounded-lg bg-slate-950/90 border border-slate-700 text-slate-300 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                aria-label="Remove uploaded image"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <span className="text-sm font-semibold text-white">Loaded Image</span>
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-xs text-teal-400 hover:text-teal-300 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded"
                >
                  Change image
                </button>
              </div>

              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-800/60">
                  <dt className="text-slate-400">Filename</dt>
                  <dd className="font-mono text-slate-200 truncate max-w-[210px]">{selectedFile.name}</dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-800/60">
                  <dt className="text-slate-400">Size</dt>
                  <dd className="font-mono tabular-nums text-slate-200">
                    {formatFileSize(selectedFile.size)} (10 MB max)
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5 border-b border-slate-800/60">
                  <dt className="text-slate-400">Format</dt>
                  <dd className="font-mono text-slate-200">{selectedFile.type || 'Unknown'}</dd>
                </div>
                <div className="flex justify-between gap-4 py-1.5">
                  <dt className="text-slate-400">Dimensions</dt>
                  <dd className="font-mono tabular-nums text-slate-200">
                    {fileInfo?.dimensions
                      ? `${fileInfo.dimensions.width} × ${fileInfo.dimensions.height} px`
                      : dimensionReadFailed
                      ? 'Unable to decode dimensions'
                      : 'Reading...'}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </section>

      {/* 3. Compact Tool Selector */}
      <div
        role="tablist"
        aria-label="Image analysis tools"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-slate-900/90 border border-slate-800"
      >
        {tools.map((tool) => {
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onToolChange(tool.id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                isActive
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              {tool.icon}
              <span>{tool.label}</span>
            </button>
          );
        })}
      </div>

      {/* 4 & 5. Selected Tool Settings, Action Button & Results */}
      {activeTool === 'detection' && (
        <section
          role="tabpanel"
          aria-label="AI-Generated Image Detection"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">AI-Generated Image Detection</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Supports JPG, JPEG, PNG, and WebP up to 10 MB. Uses Sightengine&apos;s <span className="font-mono">genai</span> model to estimate synthetic image generation (not face-swap manipulation).
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          {!selectedFile ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex items-center gap-2.5">
              <Info className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
              <span>Please upload an image above before running AI-generated image detection.</span>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                Clicking &quot;Analyze Image&quot; submits the uploaded image to Sightengine via the DeepGuard backend to evaluate AI-generation likelihood.
              </p>
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={handleAnalyzeImage}
              disabled={!selectedFile || isDetectLoading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isDetectLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing Image...</span>
                </>
              ) : (
                <>
                  <Cpu className="w-4 h-4" aria-hidden="true" />
                  <span>Analyze Image</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {!detectionResult && !detectionError && !isDetectLoading && (
              <p className="text-xs text-slate-400">
                The Sightengine AI-generation score will appear here after clicking &quot;Analyze Image&quot;.
              </p>
            )}

            {detectionError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">AI-generated image detection failed</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{detectionError}</p>
                </div>
              </div>
            )}

            {detectionResult?.status === 'not_configured' && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
              >
                <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Not configured</p>
                  <p className="text-xs text-amber-200/90 mt-0.5">{detectionResult.message}</p>
                </div>
              </div>
            )}

            {detectionResult?.status === 'completed' &&
              typeof detectionResult.aiGeneratedScore === 'number' &&
              Number.isFinite(detectionResult.aiGeneratedScore) && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-xl border border-teal-500/30 bg-slate-950/70 p-5 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                    <div>
                      <p className="text-xl sm:text-2xl font-bold text-white tabular-nums">
                        AI-generation score: {(detectionResult.aiGeneratedScore * 100).toFixed(1)}%
                      </p>
                      <p className="text-xs text-slate-300 mt-1">
                        This is a model estimate, not proof of authenticity or measured accuracy.
                      </p>
                    </div>
                  </div>

                  <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                      <dt className="text-slate-400">Provider</dt>
                      <dd className="font-mono text-slate-100 mt-0.5">
                        {detectionResult.provider}
                      </dd>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                      <dt className="text-slate-400">Model</dt>
                      <dd className="font-mono text-teal-300 mt-0.5">
                        {detectionResult.model}
                      </dd>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800">
                      <dt className="text-slate-400">Analyzed At</dt>
                      <dd className="font-mono tabular-nums text-slate-200 mt-0.5">
                        {new Date(detectionResult.timestamp).toLocaleTimeString()}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

            {(detectionResult || detectionError) && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-image-ai-detection"
                  buildRecord={() =>
                    buildImageDetectionReportRecord({
                      fileInfo,
                      result: detectionResult,
                      errorMessage: detectionError,
                    })
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}

      {activeTool === 'metadata' && (
        <section
          role="tabpanel"
          aria-label="Metadata and EXIF Inspection"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Metadata &amp; EXIF Inspection</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Reads embedded EXIF, XMP, IPTC, and ICC metadata locally in your browser via <span className="font-mono">exifr</span>. No image bytes leave your device.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          {!selectedFile ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex items-center gap-2.5">
              <Info className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
              <span>Please upload an image above to inspect its file details and embedded EXIF metadata.</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleInspectMetadata}
              disabled={!selectedFile || isMetadataLoading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isMetadataLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Inspecting Metadata...</span>
                </>
              ) : (
                <>
                  <Database className="w-4 h-4" aria-hidden="true" />
                  <span>Inspect Metadata</span>
                </>
              )}
            </button>
          </div>

          {/* Honest interpretation note */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Metadata can be removed or modified. Missing camera information or editing-software tags do not prove that an image is AI-generated.
            </p>
          </div>

          {/* Results Area */}
          {metadataResult && (
            <div className="space-y-6 pt-2 border-t border-slate-800/80">
              {/* Status banner for non-ok outcomes or partial warnings */}
              {metadataResult.status === 'no_metadata' && (
                <div
                  role="status"
                  className="rounded-xl border border-slate-700 bg-slate-900/80 p-4 text-xs sm:text-sm text-slate-200 flex items-start gap-2.5"
                >
                  <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-white">No readable embedded metadata found.</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      File details and decoded image dimensions are shown below.
                    </p>
                  </div>
                </div>
              )}

              {metadataResult.status === 'unsupported_format' && (
                <div
                  role="alert"
                  className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-xs sm:text-sm text-amber-100 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Format limitation for metadata parsing</p>
                    <p className="text-xs text-amber-200/90 mt-0.5">{metadataResult.statusMessage}</p>
                  </div>
                </div>
              )}

              {metadataResult.status === 'error' && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Metadata parsing failed</p>
                    <p className="text-xs text-red-200/90 mt-0.5">{metadataResult.statusMessage}</p>
                  </div>
                </div>
              )}

              {metadataResult.status === 'ok' && metadataResult.parseWarnings.length > 0 && (
                <div
                  role="status"
                  className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3.5 text-xs text-amber-200 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-medium">Some metadata segments reported warnings while parsing:</p>
                    <p className="font-mono text-[11px] mt-0.5">{metadataResult.parseWarnings.join(' · ')}</p>
                  </div>
                </div>
              )}

              {/* File Details & Image Properties (clearly separated from embedded EXIF) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
                    <h3 className="font-semibold text-white">File Details</h3>
                    <span className="text-[11px] text-slate-400">Browser file object</span>
                  </div>
                  <dl className="space-y-1.5">
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-400">Name</dt>
                      <dd className="font-mono text-slate-200 truncate max-w-[220px]">
                        {metadataResult.fileDetails.name}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-400">Size</dt>
                      <dd className="font-mono tabular-nums text-slate-200">
                        {formatFileSize(metadataResult.fileDetails.sizeBytes)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-400">Reported MIME Type</dt>
                      <dd className="font-mono text-slate-200">
                        {metadataResult.fileDetails.mimeType}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
                    <h3 className="font-semibold text-white">Image Properties</h3>
                    <span className="text-[11px] text-slate-400">Decoded pixel dimensions</span>
                  </div>
                  <dl className="space-y-1.5">
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-400">Decoded Width</dt>
                      <dd className="font-mono tabular-nums text-slate-200">
                        {metadataResult.imageProperties.width !== null
                          ? `${metadataResult.imageProperties.width} px`
                          : 'Unavailable'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-400">Decoded Height</dt>
                      <dd className="font-mono tabular-nums text-slate-200">
                        {metadataResult.imageProperties.height !== null
                          ? `${metadataResult.imageProperties.height} px`
                          : 'Unavailable'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              {/* Embedded EXIF / Metadata Sections */}
              {metadataResult.status === 'ok' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">Embedded Metadata</h3>
                    <span className="text-[11px] text-slate-400">
                      Extracted from image file headers (separate from filesystem properties)
                    </span>
                  </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  {/* Camera Details */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                    <h4 className="font-semibold text-slate-200 pb-1.5 border-b border-slate-800">
                      Camera Details
                    </h4>
                    <dl className="space-y-1.5">
                      {[
                        { label: 'Manufacturer', val: metadataResult.cameraDetails.manufacturer },
                        { label: 'Model', val: metadataResult.cameraDetails.model },
                        { label: 'Lens', val: metadataResult.cameraDetails.lens },
                        { label: 'ISO', val: metadataResult.cameraDetails.iso },
                        { label: 'Exposure Time', val: metadataResult.cameraDetails.exposureTime },
                        { label: 'Aperture', val: metadataResult.cameraDetails.aperture },
                        { label: 'Focal Length', val: metadataResult.cameraDetails.focalLength },
                      ].map((row) => (
                        <div key={row.label} className="flex justify-between gap-3">
                          <dt className="text-slate-400 shrink-0">{row.label}</dt>
                          <dd
                            className={`font-mono text-right break-all ${
                              row.val === 'Not present' ? 'text-slate-500' : 'text-slate-200'
                            }`}
                          >
                            {row.val}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>

                  {/* Dates & Software */}
                  <div className="space-y-4">
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                      <h4 className="font-semibold text-slate-200 pb-1.5 border-b border-slate-800">
                        Embedded Dates
                      </h4>
                      <dl className="space-y-2">
                        <div className="space-y-0.5">
                          <dt className="text-slate-400">Capture Date (DateTimeOriginal / CreateDate)</dt>
                          <dd
                            className={`font-mono break-all ${
                              metadataResult.dates.captureDate === 'Not present'
                                ? 'text-slate-500'
                                : 'text-slate-200'
                            }`}
                          >
                            {metadataResult.dates.captureDate}
                          </dd>
                        </div>
                        <div className="space-y-0.5">
                          <dt className="text-slate-400">Embedded Modification Date (ModifyDate)</dt>
                          <dd
                            className={`font-mono break-all ${
                              metadataResult.dates.modificationDate === 'Not present'
                                ? 'text-slate-500'
                                : 'text-slate-200'
                            }`}
                          >
                            {metadataResult.dates.modificationDate}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                      <h4 className="font-semibold text-slate-200 pb-1.5 border-b border-slate-800">
                        Software &amp; Editing Tools
                      </h4>
                      <dl className="space-y-2">
                        <div className="space-y-0.5">
                          <dt className="text-slate-400">Software Tag</dt>
                          <dd
                            className={`font-mono break-all ${
                              metadataResult.software.software === 'Not present'
                                ? 'text-slate-500'
                                : 'text-slate-200'
                            }`}
                          >
                            {metadataResult.software.software}
                          </dd>
                        </div>
                        <div className="space-y-0.5">
                          <dt className="text-slate-400">Editing-Tool Tags</dt>
                          <dd
                            className={`font-mono break-all ${
                              metadataResult.software.editingTools === 'Not present'
                                ? 'text-slate-500'
                                : 'text-slate-200'
                            }`}
                          >
                            {metadataResult.software.editingTools}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                </div>

                {/* GPS Privacy Gate */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
                      <h4 className="font-semibold text-slate-200">GPS Coordinates</h4>
                    </div>

                    {metadataResult.gps.present ? (
                      <button
                        type="button"
                        onClick={() => setShowGpsCoordinates((prev) => !prev)}
                        aria-expanded={showGpsCoordinates}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-500/40 bg-teal-500/10 hover:bg-teal-500/20 text-teal-300 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                      >
                        {showGpsCoordinates ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Hide GPS Coordinates</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Reveal GPS Coordinates</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="font-mono text-slate-500">Not present</span>
                    )}
                  </div>

                  {metadataResult.gps.present && !showGpsCoordinates && (
                    <p className="text-slate-400">
                      GPS location metadata was found in this image and is hidden by default to protect privacy.
                    </p>
                  )}

                  {metadataResult.gps.present && showGpsCoordinates && (
                    <dl className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-1">
                      <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
                        <dt className="text-slate-400">Latitude</dt>
                        <dd className="font-mono tabular-nums text-slate-200 mt-0.5">
                          {metadataResult.gps.latitude?.toFixed(6)}
                        </dd>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
                        <dt className="text-slate-400">Longitude</dt>
                        <dd className="font-mono tabular-nums text-slate-200 mt-0.5">
                          {metadataResult.gps.longitude?.toFixed(6)}
                        </dd>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
                        <dt className="text-slate-400">Altitude</dt>
                        <dd className="font-mono tabular-nums text-slate-200 mt-0.5">
                          {metadataResult.gps.altitude || 'Not present'}
                        </dd>
                      </div>
                      <div className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800">
                        <dt className="text-slate-400">GPS Timestamp</dt>
                        <dd className="font-mono tabular-nums text-slate-200 mt-0.5">
                          {metadataResult.gps.timestampUtc || 'Not present'}
                        </dd>
                      </div>
                    </dl>
                  )}
                </div>

                {/* Collapsible Additional Supported Metadata Table */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAdditionalMetadata((prev) => !prev)}
                    aria-expanded={showAdditionalMetadata}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left text-xs font-semibold text-slate-200 hover:bg-slate-900/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
                  >
                    <span className="flex items-center gap-2">
                      {showAdditionalMetadata ? (
                        <ChevronDown className="w-4 h-4 text-teal-400" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      )}
                      <span>
                        Additional Supported Metadata ({metadataResult.additionalMetadata.length}{' '}
                        {metadataResult.additionalMetadata.length === 1 ? 'tag' : 'tags'})
                      </span>
                    </span>
                    <span className="text-[11px] font-normal text-slate-400">
                      {showAdditionalMetadata ? 'Collapse' : 'Expand'}
                    </span>
                  </button>

                  {showAdditionalMetadata && (
                    <div className="border-t border-slate-800 max-h-80 overflow-y-auto overflow-x-auto">
                      {metadataResult.additionalMetadata.length === 0 ? (
                        <p className="p-4 text-xs text-slate-400">
                          No additional non-GPS metadata tags found.
                        </p>
                      ) : (
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-800 bg-slate-900/80 text-slate-300 sticky top-0">
                            <tr>
                              <th className="py-2 px-4 font-semibold">Segment</th>
                              <th className="py-2 px-4 font-semibold">Tag</th>
                              <th className="py-2 px-4 font-semibold">Value</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 text-slate-300">
                            {metadataResult.additionalMetadata.map((row, idx) => (
                              <tr key={`${row.section}-${row.tag}-${idx}`} className="hover:bg-slate-900/40">
                                <td className="py-2 px-4 font-mono text-slate-400 whitespace-nowrap">
                                  {row.section}
                                </td>
                                <td className="py-2 px-4 font-mono text-teal-300 whitespace-nowrap">
                                  {row.tag}
                                </td>
                                <td className="py-2 px-4 font-mono text-slate-200 break-all">
                                  {row.value}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              </div>
              )}

              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-exif-metadata"
                  buildRecord={() =>
                    buildExifMetadataReportRecord({
                      fileInfo,
                      result: metadataResult,
                    })
                  }
                />
              </div>
            </div>
          )}
        </section>
      )}

      {activeTool === 'qr' && (
        <section
          role="tabpanel"
          aria-label="QR Code Threat Analysis"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">QR Code Threat Analysis</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Decodes QR contents locally in your browser via <span className="font-mono">jsQR</span> without navigating to links. Extracted HTTP/HTTPS URLs can be checked via Google Safe Browsing.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          {!selectedFile ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex items-center gap-2.5">
              <Info className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
              <span>Please upload an image above to decode a QR code locally.</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleReadQr}
              disabled={!selectedFile || isQrLoading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isQrLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Reading QR Code...</span>
                </>
              ) : (
                <>
                  <QrCode className="w-4 h-4" aria-hidden="true" />
                  <span>Read QR Code</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {!qrResult && !isQrLoading && (
              <p className="text-xs text-slate-400">
                Click &quot;Read QR Code&quot; to scan the uploaded image pixels locally in your browser.
              </p>
            )}

            {qrResult?.status === 'error' && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Unable to read image for QR decoding</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{qrResult.message}</p>
                </div>
              </div>
            )}

            {qrResult?.status === 'not_found' && (
              <div
                role="status"
                className="rounded-xl border border-slate-700 bg-slate-900/80 p-4 text-xs sm:text-sm text-slate-200 flex items-start gap-2.5"
              >
                <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-white">No readable QR code found. Try a clearer image.</p>
                  {qrResult.scanDimensions && (
                    <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                      Scanned {qrResult.scanDimensions.scannedWidth} × {qrResult.scanDimensions.scannedHeight} px locally.
                    </p>
                  )}
                </div>
              </div>
            )}

            {qrResult?.status === 'decoded' && (
              <div className="space-y-4">
                {/* Decoded Content Display (plain text only, never executable/auto-navigated) */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      Decoded QR Content (Plain Text)
                    </span>
                    {qrResult.scanDimensions && (
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        Scanned {qrResult.scanDimensions.scannedWidth} × {qrResult.scanDimensions.scannedHeight} px
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-slate-100 bg-slate-900/80 border border-slate-800 rounded-lg p-3 break-all whitespace-pre-wrap select-all">
                    {qrResult.rawText}
                  </p>
                </div>

                {/* URL Identification & Safe Browsing Check */}
                {qrResult.isHttpUrl ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <Link2 className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="space-y-1 text-xs">
                        <p className="font-semibold text-white">
                          HTTP/HTTPS link extracted from QR code
                        </p>
                        {qrResult.parsedHostname && (
                          <p className="text-slate-300 font-mono break-all">
                            Target host: {qrResult.parsedHostname}
                          </p>
                        )}
                        <p className="text-slate-400">
                          Clicking &quot;Check URL&quot; submits this URL to Google Safe Browsing through the DeepGuard server without visiting the link.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={handleCheckQrUrl}
                        disabled={isQrUrlChecking}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
                      >
                        {isQrUrlChecking ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            <span>Checking URL...</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Check URL</span>
                          </>
                        )}
                      </button>

                      {qrResult.rawText && (
                        <button
                          type="button"
                          onClick={() => onCheckDecodedUrl(qrResult.rawText!)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-medium transition-colors"
                        >
                          <span>Inspect in URL Workspace</span>
                        </button>
                      )}
                    </div>

                    <UrlCheckResultPanel
                      result={qrUrlCheckResult}
                      networkError={qrUrlCheckError}
                    />
                  </div>
                ) : (
                  <div
                    role="status"
                    className="rounded-xl border border-slate-700 bg-slate-900/80 p-4 text-xs text-slate-200 flex items-start gap-2.5"
                  >
                    <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="font-medium">
                      QR code decoded. The content is not an HTTP/HTTPS URL.
                    </p>
                  </div>
                )}
              </div>
            )}

            {qrResult && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-qr-analysis"
                  buildRecord={() =>
                    buildQrReportRecord({
                      fileInfo,
                      qrResult,
                      urlCheckResult: qrUrlCheckResult,
                    })
                  }
                />
              </div>
            )}

            <p className="text-xs text-slate-400">
              Safety guarantee: Decoded QR contents are displayed as plain text only and are never opened or executed automatically.
            </p>
          </div>
        </section>
      )}

      {activeTool === 'redaction' && (
        <PrivacyRedactionPanel
          selectedFile={selectedFile}
          previewUrl={previewUrl}
          fileInfo={fileInfo}
          dimensionReadFailed={dimensionReadFailed}
          regions={redactionRegions}
          lastExport={lastRedactionExport}
          onAddRegion={handleAddRedactionRegion}
          onUndoLast={handleUndoRedaction}
          onClearRegions={handleClearRedactions}
          onExportSuccess={(summary) => setLastRedactionExport(summary)}
          onRecordCheck={onRecordCheck}
        />
      )}

      {activeTool === 'c2pa' && (
        <section
          role="tabpanel"
          aria-label="C2PA Content Credentials Verification"
          className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">C2PA Content Credentials Verification</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Reads embedded C2PA manifests on the DeepGuard server via <span className="font-mono">@contentauth/c2pa-node</span> without fetching remote manifests, OCSP status, or external URLs.
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Missing Content Credentials do not prove an image is AI-generated or inauthentic. Valid cryptographic signatures confirm manifest integrity only—not factual truth—and DeepGuard does not claim detection of arbitrary AI watermarks.
            </p>
          </div>

          {!selectedFile ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex items-center gap-2.5">
              <Info className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
              <span>Please upload an image above before inspecting embedded C2PA Content Credentials.</span>
            </div>
          ) : null}

          <div>
            <button
              type="button"
              onClick={handleVerifyC2pa}
              disabled={!selectedFile || isC2paLoading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isC2paLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Verifying Content Credentials...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Verify Content Credentials</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {!c2paResult && !c2paError && !isC2paLoading && (
              <p className="text-xs text-slate-400">
                Click &quot;Verify Content Credentials&quot; to inspect embedded C2PA manifests, cryptographic signature integrity, signer trust status, and explicit AI-generation assertions.
              </p>
            )}

            {c2paError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Content Credentials verification request failed</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{c2paError}</p>
                </div>
              </div>
            )}

            {c2paResult && (() => {
              const stateConfig: Record<
                C2paVerificationResponse['status'],
                {
                  title: string;
                  container: string;
                  badge: string;
                  icon: React.ReactNode;
                }
              > = {
                no_credentials: {
                  title: 'No Embedded Credentials Found',
                  container: 'border-slate-700 bg-slate-900/80 text-slate-100',
                  badge: 'border-slate-600 bg-slate-800 text-slate-200',
                  icon: <Info className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />,
                },
                validation_completed: {
                  title: 'Credentials Found & Validation Completed',
                  container: 'border-emerald-500/40 bg-emerald-950/20 text-emerald-100',
                  badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
                  icon: <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />,
                },
                validation_failed: {
                  title: 'Validation Failed',
                  container: 'border-red-500/40 bg-red-950/25 text-red-100',
                  badge: 'border-red-500/40 bg-red-500/15 text-red-200',
                  icon: <ShieldAlert className="w-4 h-4 text-red-300 shrink-0" aria-hidden="true" />,
                },
                unsupported_format: {
                  title: 'Unsupported Format',
                  container: 'border-amber-500/35 bg-amber-950/20 text-amber-100',
                  badge: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
                  icon: <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />,
                },
                validation_unavailable: {
                  title: 'Validation Unavailable or Incomplete',
                  container: 'border-amber-500/35 bg-amber-950/20 text-amber-100',
                  badge: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
                  icon: <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />,
                },
              };

              const banner = stateConfig[c2paResult.status];

              return (
                <div role="status" aria-live="polite" className="space-y-5">
                  <div className={`rounded-xl border p-4 space-y-2 ${banner.container}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-sm">
                        {banner.icon}
                        <span>{banner.title}</span>
                      </div>
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-mono ${banner.badge}`}>
                        {c2paResult.status}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed opacity-95">{c2paResult.message}</p>
                    <div className="flex flex-wrap gap-4 text-[11px] font-mono opacity-80 pt-1">
                      <span>SDK: {c2paResult.sdk}</span>
                      {c2paResult.detectedFormat && <span>Format: {c2paResult.detectedFormat}</span>}
                      <span>Verified: {new Date(c2paResult.verifiedAt).toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Separate Cryptographic Integrity, Signer Trust, and AI Declaration Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-200">Cryptographic Integrity</span>
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] border ${
                            c2paResult.cryptographicIntegrity === 'verified'
                              ? 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40'
                              : c2paResult.cryptographicIntegrity === 'failed'
                              ? 'bg-red-500/15 text-red-200 border-red-500/40'
                              : 'bg-slate-900 text-slate-300 border-slate-700'
                          }`}
                        >
                          {c2paResult.cryptographicIntegrity}
                        </span>
                      </div>
                      <p className="text-slate-300 leading-relaxed">
                        {c2paResult.cryptographicIntegrityNote}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-200">Signer Trust Status</span>
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] border ${
                            c2paResult.signerTrust === 'unknown'
                              ? 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                              : 'bg-slate-900 text-slate-300 border-slate-700'
                          }`}
                        >
                          {c2paResult.signerTrust}
                        </span>
                      </div>
                      <p className="text-slate-300 leading-relaxed">
                        {c2paResult.signerTrustNote}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-200">AI-Generation Declaration</span>
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] border ${
                            c2paResult.aiDeclaration.present
                              ? 'bg-amber-500/15 text-amber-200 border-amber-500/40'
                              : 'bg-slate-900 text-slate-300 border-slate-700'
                          }`}
                        >
                          {c2paResult.aiDeclaration.present ? 'declared' : 'not declared'}
                        </span>
                      </div>
                      <p className="text-slate-300 leading-relaxed">
                        {c2paResult.aiDeclaration.summary}
                      </p>
                      {c2paResult.aiDeclaration.present &&
                        c2paResult.aiDeclaration.supportingAssertionLabel && (
                          <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 font-mono text-[11px] text-teal-200 space-y-1 break-all">
                            <div>Assertion: {c2paResult.aiDeclaration.supportingAssertionLabel}</div>
                            {c2paResult.aiDeclaration.supportingDetails && (
                              <div className="text-slate-300">{c2paResult.aiDeclaration.supportingDetails}</div>
                            )}
                          </div>
                        )}
                    </div>
                  </div>

                  {/* Active Manifest Details */}
                  {c2paResult.activeManifest && (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                          <h3 className="font-semibold text-white">Active Manifest Provenance</h3>
                          <span className="font-mono text-[11px] text-slate-400">
                            {c2paResult.activeManifest.manifestCountInStore} manifest(s) in store ·{' '}
                            {c2paResult.activeManifest.isEmbedded ? 'Embedded' : 'Non-embedded'}
                          </span>
                        </div>
                        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          <div>
                            <dt className="text-slate-400">Issuer</dt>
                            <dd className="font-mono text-slate-100 mt-0.5 break-all">
                              {c2paResult.activeManifest.issuer || 'Not present'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400">Signer Common Name</dt>
                            <dd className="font-mono text-slate-100 mt-0.5 break-all">
                              {c2paResult.activeManifest.signerCommonName || 'Not present'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400">Claim Generator</dt>
                            <dd className="font-mono text-teal-300 mt-0.5 break-all">
                              {c2paResult.activeManifest.claimGenerator || 'Not present'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400">Signing Algorithm</dt>
                            <dd className="font-mono text-slate-200 mt-0.5">
                              {c2paResult.activeManifest.signingAlgorithm || 'Not present'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400">Signing Time</dt>
                            <dd className="font-mono text-slate-200 mt-0.5">
                              {c2paResult.activeManifest.signingTime || 'Not present'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-400">Redactions</dt>
                            <dd className="font-mono tabular-nums text-slate-200 mt-0.5">
                              {c2paResult.activeManifest.redactionsCount}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      {/* Actions */}
                      {c2paResult.activeManifest.actions.length > 0 && (
                        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5 text-xs">
                          <h3 className="font-semibold text-white">
                            Declared Actions ({c2paResult.activeManifest.actions.length})
                          </h3>
                          <div className="space-y-2">
                            {c2paResult.activeManifest.actions.map((act, idx) => (
                              <div
                                key={`${act.action}-${idx}`}
                                className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-1"
                              >
                                <div className="font-mono text-teal-300 font-semibold break-all">
                                  {act.action}
                                </div>
                                {act.digitalSourceType && (
                                  <div className="font-mono text-[11px] text-amber-200 break-all">
                                    digitalSourceType: {act.digitalSourceType}
                                  </div>
                                )}
                                <div className="flex flex-wrap gap-3 text-[11px] text-slate-400">
                                  {act.softwareAgent && <span>Agent: {act.softwareAgent}</span>}
                                  {act.when && <span>When: {act.when}</span>}
                                </div>
                                {act.description && (
                                  <p className="text-slate-300">{act.description}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Assertions & Ingredients */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                          <h3 className="font-semibold text-white">
                            Assertions ({c2paResult.activeManifest.assertions.length})
                          </h3>
                          {c2paResult.activeManifest.assertions.length === 0 ? (
                            <p className="text-slate-400">No assertion entries listed.</p>
                          ) : (
                            <ul className="space-y-2">
                              {c2paResult.activeManifest.assertions.map((assertion, idx) => (
                                <li
                                  key={`${assertion.label}-${idx}`}
                                  className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-1"
                                >
                                  <div className="font-mono text-teal-300 break-all">
                                    {assertion.label}
                                  </div>
                                  <div className="text-slate-300 break-words">
                                    {assertion.summary}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                          <h3 className="font-semibold text-white">
                            Ingredients ({c2paResult.activeManifest.ingredients.length})
                          </h3>
                          {c2paResult.activeManifest.ingredients.length === 0 ? (
                            <p className="text-slate-400">No parent or component ingredients listed.</p>
                          ) : (
                            <ul className="space-y-2">
                              {c2paResult.activeManifest.ingredients.map((ing, idx) => (
                                <li
                                  key={`${ing.title}-${idx}`}
                                  className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-1"
                                >
                                  <div className="font-medium text-slate-100 break-all">
                                    {ing.title}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-400">
                                    {ing.relationship || 'component'}
                                    {ing.format ? ` · ${ing.format}` : ''}
                                    {ing.hasRemoteReference ? ' · remote ref (not fetched)' : ''}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Validation Issues & Successes */}
                  {(c2paResult.validationFailures.length > 0 ||
                    c2paResult.validationSuccesses.length > 0) && (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5 text-xs">
                      <h3 className="font-semibold text-white">Validation Checks</h3>
                      {c2paResult.validationFailures.map((issue, idx) => (
                        <div
                          key={`fail-${issue.code}-${idx}`}
                          className="rounded-lg border border-red-500/30 bg-red-950/20 px-3 py-2 text-red-100"
                        >
                          <span className="font-mono text-red-300">{issue.code}: </span>
                          <span>{issue.explanation}</span>
                        </div>
                      ))}
                      {c2paResult.validationSuccesses.map((issue, idx) => (
                        <div
                          key={`ok-${issue.code}-${idx}`}
                          className="rounded-lg border border-emerald-500/25 bg-emerald-950/15 px-3 py-2 text-emerald-100"
                        >
                          <span className="font-mono text-emerald-300">{issue.code}: </span>
                          <span>{issue.explanation}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Disclosures */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5 text-xs text-slate-400">
                    <div className="font-semibold text-slate-300">Disclosures &amp; Scope</div>
                    <ul className="list-disc pl-5 space-y-1">
                      {c2paResult.disclosures.map((d, idx) => (
                        <li key={idx}>{d}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })()}

            {(c2paResult || c2paError) && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-c2pa-credentials"
                  buildRecord={() =>
                    buildC2paReportRecord({
                      fileInfo,
                      result: c2paResult,
                      errorMessage: c2paError,
                    })
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}

      {activeTool === 'screenshot-phishing' && (
        <ScreenshotPhishingPanel
          section="image"
          sharedFile={selectedFile}
          sharedFileInfo={fileInfo}
          onRecordCheck={onRecordCheck}
        />
      )}

      {activeTool === 'quality' && (
        <section role="tabpanel" aria-label="Image Quality Assessment" className="rounded-2xl border border-slate-800 bg-[#0c1328] p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 className="text-lg font-semibold text-white">Image Quality Assessment</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Measures decoded dimensions, Laplacian sharpness, luminance, and clipping locally in your browser via Canvas (bounded to {MAX_QUALITY_MEASURE_SIDE.toLocaleString()} px max side for pixel sampling).
              </p>
            </div>
            <StatusBadge status="connected" />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 text-xs text-slate-300 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Provides technical input quality indicators only. These measurements do not detect AI generation, tampering, or image authenticity, and heuristic thresholds are experimental and content-dependent.
            </p>
          </div>

          {!selectedFile ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-300 flex items-center gap-2.5">
              <Info className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
              <span>Please upload an image above before assessing image quality.</span>
            </div>
          ) : null}

          <div>
            <button
              type="button"
              onClick={handleAssessQuality}
              disabled={!selectedFile || isQualityLoading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              {isQualityLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Measuring Quality...</span>
                </>
              ) : (
                <>
                  <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                  <span>Assess Image Quality</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-4 pt-2 border-t border-slate-800/80">
            {qualityError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/30 bg-red-950/20 p-4 text-xs sm:text-sm text-red-100 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Unable to assess image quality</p>
                  <p className="text-xs text-red-200/90 mt-0.5">{qualityError}</p>
                </div>
              </div>
            )}

            {!qualityResult && !qualityError && !isQualityLoading && (
              <p className="text-xs text-slate-400">
                Click &quot;Assess Image Quality&quot; to compute decoded dimensions, Laplacian variance sharpness, mean luminance, and near-black/near-white percentages locally.
              </p>
            )}

            {qualityResult && (
              <div role="status" aria-live="polite" className="space-y-4">
                <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/50 space-y-1">
                    <dt className="font-semibold text-slate-300">Decoded Dimensions</dt>
                    <dd className="font-mono tabular-nums text-teal-300 text-sm font-semibold">
                      {qualityResult.originalWidth.toLocaleString()} × {qualityResult.originalHeight.toLocaleString()} px
                    </dd>
                    <dd className="text-[11px] text-slate-400 font-mono tabular-nums">
                      Measured at: {qualityResult.measuredWidth.toLocaleString()} × {qualityResult.measuredHeight.toLocaleString()} px
                      {qualityResult.wasDownscaled ? ' (downscaled)' : ' (full resolution)'}
                    </dd>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/50 space-y-1">
                    <dt className="font-semibold text-slate-300">Sharpness (Laplacian Variance)</dt>
                    <dd className="font-mono tabular-nums text-white text-sm font-semibold">
                      {qualityResult.laplacianVariance.toFixed(1)}
                    </dd>
                    <dd className="text-[11px] text-slate-400">
                      Experimental blur notice below {LOW_SHARPNESS_LAPLACIAN_VAR} (content-dependent)
                    </dd>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/50 space-y-1">
                    <dt className="font-semibold text-slate-300">Mean Luminance</dt>
                    <dd className="font-mono tabular-nums text-white text-sm font-semibold">
                      {qualityResult.meanLuminance.toFixed(1)} / 255 ({((qualityResult.meanLuminance / 255) * 100).toFixed(1)}%)
                    </dd>
                    <dd className="text-[11px] text-slate-400">
                      Experimental range: {DARK_MEAN_LUMINANCE_THRESHOLD}–{BRIGHT_MEAN_LUMINANCE_THRESHOLD}
                    </dd>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/50 space-y-1">
                    <dt className="font-semibold text-slate-300">Near-Black Pixels</dt>
                    <dd className="font-mono tabular-nums text-white text-sm font-semibold">
                      {qualityResult.nearBlackPercent.toFixed(1)}%
                    </dd>
                    <dd className="text-[11px] text-slate-400">
                      Luminance &lt; {NEAR_BLACK_LUMINANCE_CUTOFF} (notice above {EXTREME_CLIPPING_PERCENT_THRESHOLD}%)
                    </dd>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/50 space-y-1">
                    <dt className="font-semibold text-slate-300">Near-White Pixels</dt>
                    <dd className="font-mono tabular-nums text-white text-sm font-semibold">
                      {qualityResult.nearWhitePercent.toFixed(1)}%
                    </dd>
                    <dd className="text-[11px] text-slate-400">
                      Luminance &gt; {NEAR_WHITE_LUMINANCE_CUTOFF} (notice above {EXTREME_CLIPPING_PERCENT_THRESHOLD}%)
                    </dd>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950/50 space-y-1">
                    <dt className="font-semibold text-slate-300">Resolution Heuristic</dt>
                    <dd className="font-mono tabular-nums text-slate-200 text-sm font-semibold">
                      {(qualityResult.originalWidth * qualityResult.originalHeight / 1_000_000).toFixed(2)} MP
                    </dd>
                    <dd className="text-[11px] text-slate-400">
                      Low-res notice if short side &lt; {LOW_RESOLUTION_SHORT_SIDE_PX} px or &lt; {LOW_RESOLUTION_PIXELS.toLocaleString()} px
                    </dd>
                  </div>
                </dl>

                {qualityResult.notices.length === 0 ? (
                  <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-4 text-xs text-slate-200 flex items-start gap-2.5">
                    <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <p>
                      No experimental low-resolution, low-sharpness, or extreme exposure heuristics triggered at the measured {qualityResult.measuredWidth.toLocaleString()} × {qualityResult.measuredHeight.toLocaleString()} px scale.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {qualityResult.notices.map((notice) => (
                      <div
                        key={notice.id}
                        className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-4 text-xs text-amber-100 flex items-start gap-2.5"
                      >
                        <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <p className="font-semibold">{notice.label}</p>
                          <p className="text-amber-200/90 mt-0.5 leading-relaxed">{notice.message}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-xs text-slate-400">
                  Experimental, content-dependent heuristics: solid backgrounds, screenshots, or artistic lighting can trigger sharpness or exposure notices without indicating defects or manipulation.
                </p>
              </div>
            )}

            {(qualityResult || qualityError) && (
              <div className="pt-2">
                <DownloadReportButton
                  filenamePrefix="deepguard-image-quality"
                  buildRecord={() =>
                    buildImageQualityReportRecord({
                      fileInfo,
                      result: qualityResult,
                      errorMessage: qualityError,
                    })
                  }
                />
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
