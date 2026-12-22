import { AnalysisResponse, DetectorMetadata } from '../types';

/**
 * Audio Deepfake / Synthetic Voice Detector Module
 *
 * Intended Integration (Milestone 2+):
 * - Mel-spectrogram spectral inversion anomaly detection
 * - Voice cloning and vocoder phase discontinuity analysis
 * - Raw audio waveform models (e.g., RawNet2, AASIST, Wav2Vec 2.0 synthetic speech classifiers)
 *
 * Current Status:
 * - Milestone 1: Interface and backend validation pipeline established.
 * - Detection model not connected yet.
 */

export const MAX_AUDIO_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mpeg',
  'audio/mp3',
  'audio/x-mp3'
];

export async function processAudioAnalysis(file?: Express.Multer.File): Promise<AnalysisResponse> {
  const timestamp = new Date().toISOString();

  if (!file) {
    return {
      status: 'error',
      message: 'No audio file was provided for analysis.',
      analysisType: 'audio',
      timestamp,
      error: 'MISSING_FILE'
    };
  }

  if (file.size > MAX_AUDIO_SIZE_BYTES) {
    return {
      status: 'error',
      message: `Audio exceeds maximum allowed size of 15 MB (${(file.size / (1024 * 1024)).toFixed(2)} MB received).`,
      analysisType: 'audio',
      timestamp,
      error: 'FILE_TOO_LARGE'
    };
  }

  const normalizedMime = file.mimetype.toLowerCase();
  const hasValidMime = ALLOWED_AUDIO_MIME_TYPES.some((type) => normalizedMime.includes(type) || normalizedMime === type);
  const hasValidExt = /\.(wav|mp3)$/i.test(file.originalname);

  if (!hasValidMime && !hasValidExt) {
    return {
      status: 'error',
      message: `Unsupported audio format (${file.mimetype}). Supported formats: WAV, MP3.`,
      analysisType: 'audio',
      timestamp,
      error: 'INVALID_MIME_TYPE'
    };
  }

  // Model hook placeholder for Milestone 2.
  // Note: Model is not connected. In accordance with requirements, no simulated or random scores are generated.
  const details: DetectorMetadata = {
    detectorModule: 'server/detectors/audioDetector.ts',
    expectedIntegration: 'AASIST / RawNet2 Spectral Synthetic Voice Classifier',
    filename: file.originalname,
    fileSizeBytes: file.size,
    mimeType: file.mimetype,
    receivedAt: timestamp
  };

  return {
    status: 'not_configured',
    message: 'Detection model not connected yet.',
    analysisType: 'audio',
    timestamp,
    details
  };
}
