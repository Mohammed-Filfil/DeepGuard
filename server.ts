import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { analysisRouter } from './server/routes/analysisRoutes';
import multer from 'multer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';

  // Tight body limits for URL check, sentiment, toxicity, and phishing routes; standard limit for other endpoints
  app.use('/api/url/check', express.json({ limit: '16kb' }));
  app.use('/api/text/sentiment', express.json({ limit: '64kb' }));
  app.use('/api/text/toxicity', express.json({ limit: '64kb' }));
  app.use('/api/analyze/text/phishing', express.json({ limit: '64kb' }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Explicitly set JSON header for all /api requests
  app.use('/api', (req, res, next) => {
    res.setHeader('Content-Type', 'application/json');
    next();
  });

  // Mount API Router
  app.use('/api', analysisRouter);

  // Catch-all for any unhandled /api or /api/* route - ALWAYS return JSON 404
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      status: 'error',
      message: 'API route not found.',
      errorCode: 'NOT_FOUND',
      timestamp: new Date().toISOString()
    });
  });

  // Centralized API error handler - ALWAYS return JSON
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    const isApiRequest =
      req.originalUrl.startsWith('/api') || req.path.startsWith('/api');

    if (isApiRequest) {
      res.setHeader('Content-Type', 'application/json');

      if (err instanceof multer.MulterError) {
        const statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        res.status(statusCode).json({
          status: 'error',
          message: err.code === 'LIMIT_FILE_SIZE'
            ? 'The uploaded file exceeds the maximum allowed payload limit.'
            : `File upload error: ${err.message}`,
          errorCode: err.code,
          error: err.code,
          timestamp: new Date().toISOString()
        });
        return;
      }

      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({
          status: 'error',
          message: 'Malformed JSON payload received.',
          errorCode: 'BAD_REQUEST',
          error: 'BAD_REQUEST',
          timestamp: new Date().toISOString()
        });
        return;
      }

      if (
        typeof err === 'object' &&
        err !== null &&
        'type' in err &&
        (err as { type?: string }).type === 'entity.too.large'
      ) {
        res.status(413).json({
          status: 'error',
          message: 'Request body exceeds the maximum allowed size limit.',
          errorCode: 'PAYLOAD_TOO_LARGE',
          error: 'PAYLOAD_TOO_LARGE',
          timestamp: new Date().toISOString()
        });
        return;
      }

      const message = err instanceof Error ? err.message : 'Internal Server Error';
      res.status(500).json({
        status: 'error',
        message: 'An internal server error occurred while processing the request.',
        errorCode: 'INTERNAL_ERROR',
        error: message,
        timestamp: new Date().toISOString()
      });
      return;
    }

    next(err);
  });

  // Defensive guard ensuring no /api request can ever reach Vite/SPA HTML fallback
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.originalUrl.startsWith('/api') || req.path.startsWith('/api')) {
      res.status(404).json({
        status: 'error',
        message: 'API route not found.',
        errorCode: 'NOT_FOUND',
        timestamp: new Date().toISOString()
      });
      return;
    }
    next();
  });

  // Frontend Serving (SPA fallback)
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        port: PORT,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[DeepGuard] Full-stack server running on http://0.0.0.0:${PORT} [${isProduction ? 'prod' : 'dev'}]`);
  });
}

startServer().catch((err) => {
  console.error('[DeepGuard] Failed to start server:', err);
  process.exit(1);
});
