import express, { Request, Response, NextFunction } from 'express';
import { analysisRouter } from './routes/analysisRoutes';
import multer from 'multer';

export const app = express();

// Parse JSON and URL-encoded bodies for text analysis routes (limit set to 1MB which is plenty for 10k chars)
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Mount analysis routes
app.use('/api', analysisRouter);

// Specific Multer and validation error handler
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({
        status: 'error',
        message: 'The uploaded file exceeds the maximum server payload limit.',
        error: err.code,
        timestamp: new Date().toISOString()
      });
      return;
    }
    res.status(400).json({
      status: 'error',
      message: `File upload error: ${err.message}`,
      error: err.code,
      timestamp: new Date().toISOString()
    });
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      status: 'error',
      message: 'Invalid JSON payload received.',
      timestamp: new Date().toISOString()
    });
    return;
  }

  next(err);
});
