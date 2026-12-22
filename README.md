# DeepGuard: Deepfake & Synthetic Media Detection Platform

An open-source academic research platform designed for multi-modal synthetic media and deepfake detection, built for a university capstone/research project.

---

## 📌 Project Overview

**DeepGuard** provides a standardized ingestion and forensic analysis framework capable of receiving, validating, and preprocessing four core digital media types:
1. **Still Images**: Facial synthesis, GAN artifacts, and diffusion checkerboard signatures.
2. **Video Streams**: Temporal incoherence, eye-blink irregularities, and lip-sync mismatch.
3. **Audio Recordings**: Voice cloning, synthetic speech artifacts, and vocoder anomalies.
4. **Textual Content**: Independent evaluation for AI-generated text estimation and phishing/social engineering vectors.

---

## 🚀 Milestone 1 Status & Scope

This codebase represents **Milestone 1**:
- ✅ Responsive web interface with dark navy theme (`#080d1a`) and teal accents (`#14b8a6`).
- ✅ Multi-modal dashboard with direct section routing.
- ✅ In-browser media previews:
  - Image previews with dimension extraction.
  - Video previews with full native HTML5 playback controls (scrub, play/pause, volume, fullscreen).
  - Audio playback controls with spectrum visualization representation.
  - Text input with live character counter (`X / 10,000`) and sample text presets.
- ✅ Dual-tier validation (strict limits enforced on both client and Express server):
  - **Images**: JPG, JPEG, PNG, WebP (Max **10 MB**)
  - **Videos**: MP4, WebM (Max **25 MB**)
  - **Audio**: WAV, MP3 (Max **15 MB**)
  - **Text**: Up to **10,000 characters**
- ✅ Modular backend architecture with separate detectors and REST endpoints.
- ✅ **Deterministic Status**: No detection model is connected yet in Milestone 1. When an analysis button is clicked, the backend returns:
  ```json
  {
    "status": "not_configured",
    "message": "Detection model not connected yet.",
    "analysisType": "<type>",
    "timestamp": "<iso_timestamp>",
    "details": { ... }
  }
  ```
  *In accordance with project integrity requirements, no random scores, fake predictions, or hardcoded classifications are generated.*
- ✅ **Ephemeral In-Memory Handling**: No files or texts are stored permanently.

---

## 🏗️ Directory & Code Structure

```text
├── index.html                   # HTML entry point with synchronized metadata
├── metadata.json                # AI Studio application metadata
├── package.json                 # Dependencies and execution scripts
├── tsconfig.json                # TypeScript compiler configuration
├── vite.config.ts               # Vite configuration with Express API plugin
├── server.ts                    # Full-stack Node.js server entry point
├── server/
│   ├── app.ts                   # Express application setup & middleware
│   ├── types.ts                 # Shared backend data contracts & types
│   ├── routes/
│   │   └── analysisRoutes.ts    # REST API endpoints for all media modalities
│   └── detectors/
│       ├── imageDetector.ts     # Image validation & model integration hook
│       ├── videoDetector.ts     # Video validation & model integration hook
│       ├── audioDetector.ts     # Audio validation & model integration hook
│       ├── aiTextDetector.ts    # AI-generated text validation & model hook
│       └── phishingDetector.ts  # Phishing analysis validation & model hook
└── src/
    ├── main.tsx                 # React application mounting
    ├── App.tsx                  # Top-level navigation coordinator
    ├── index.css                # Tailwind CSS styling & dark navy palette
    ├── types.ts                 # Frontend type definitions
    └── components/
        ├── Header.tsx           # Responsive navigation header & mobile drawer
        ├── Dashboard.tsx        # Overview, pipeline diagram & modality cards
        ├── ImageAnalysis.tsx    # Image upload, validation, preview & trigger
        ├── VideoAnalysis.tsx    # Video upload, HTML5 player & trigger
        ├── AudioAnalysis.tsx    # Audio upload, playback controls & trigger
        ├── TextAnalysis.tsx     # Text area, sample loader, dual independent triggers
        ├── ResultCard.tsx       # Standardized response visualizer
        └── Footer.tsx           # University research attribution footer
```

---

## 🔌 API Endpoints & Routes

| Endpoint | Method | Input Type | Validation Limit | Handler Module |
| :--- | :--- | :--- | :--- | :--- |
| `/api/status` | `GET` | None | N/A | `server/routes/analysisRoutes.ts` |
| `/api/analyze/image` | `POST` | `multipart/form-data` (`image`) | JPG, JPEG, PNG, WebP (≤ 10 MB) | `server/detectors/imageDetector.ts` |
| `/api/analyze/video` | `POST` | `multipart/form-data` (`video`) | MP4, WebM (≤ 25 MB) | `server/detectors/videoDetector.ts` |
| `/api/analyze/audio` | `POST` | `multipart/form-data` (`audio`) | WAV, MP3 (≤ 15 MB) | `server/detectors/audioDetector.ts` |
| `/api/analyze/text/ai-generated` | `POST` | `application/json` (`{ text }`) | 1 to 10,000 characters | `server/detectors/aiTextDetector.ts` |
| `/api/analyze/text/phishing` | `POST` | `application/json` (`{ text }`) | 1 to 10,000 characters | `server/detectors/phishingDetector.ts` |

---

## 🧠 Where to Add Real Detector Integrations (Milestone 2)

Each modality has a dedicated module inside the `server/detectors/` directory. When training or exporting detection models, place your inference logic inside the respective function:

1. **Image Detector** (`server/detectors/imageDetector.ts`):
   - **Target Integration**: ONNX Runtime Node (`onnxruntime-node`) or PyTorch TorchScript via a Python microservice.
   - **Models**: EfficientNet-B4, MesoNet, Swin Transformer trained on FaceForensics++ or DFDC.
   - **Function to Update**: `processImageAnalysis(file)`

2. **Video Detector** (`server/detectors/videoDetector.ts`):
   - **Target Integration**: Frame extraction (via `ffmpeg` or `fluent-ffmpeg`), face tracking, and 3D Convolutional Neural Network inference.
   - **Models**: SlowFast, I3D, or LipSync-Net.
   - **Function to Update**: `processVideoAnalysis(file)`

3. **Audio Detector** (`server/detectors/audioDetector.ts`):
   - **Target Integration**: Mel-spectrogram generation and spectral anomaly scoring.
   - **Models**: AASIST, RawNet2, or Wav2Vec 2.0 fine-tuned for ASVspoof.
   - **Function to Update**: `processAudioAnalysis(file)`

4. **AI-Generated Text Detector** (`server/detectors/aiTextDetector.ts`):
   - **Target Integration**: Contrastive perplexity scoring or fine-tuned RoBERTa/DeBERTa classifier.
   - **Function to Update**: `processAiTextAnalysis(rawText)`

5. **Phishing Detector** (`server/detectors/phishingDetector.ts`):
   - **Target Integration**: NLP intent extraction, deceptive urgency heuristics, URL reputation checks.
   - **Function to Update**: `processPhishingAnalysis(rawText)`

---

## 💻 How to Run the Application

### Development Mode (Frontend & Backend via Vite):
```bash
npm run dev
```
The application starts at `http://localhost:3000`. Vite automatically proxies and executes the Express API routes defined in `server/app.ts`.

### Full-Stack Production Build:
```bash
npm run build
npm start
```
Compiles client assets with Vite and launches the full Node.js Express server (`server.ts`) listening on `PORT` (defaults to `3000`).

### Lint & Type Check:
```bash
npm run lint
```

---

## 🔒 Security & Privacy Policy

- **Zero Permanent Storage**: Incoming media files are processed solely in memory via `multer.memoryStorage()`. No uploaded images, videos, audio clips, or text bodies are written to the disk or stored in any database.
- **Academic Rigor**: The application will not output random scores or speculative predictions until empirical neural models are connected.
