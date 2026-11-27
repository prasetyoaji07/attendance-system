import cors from 'cors';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import { config } from './core/config';
import { pool } from './core/db';
import { errorHandler, notFoundHandler } from './core/middleware/error';
import { apiRouter } from './modules';

const allowedOrigins = config.CORS_ORIGIN.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

async function health(_req: Request, res: Response) {
  let db: 'ok' | 'down' = 'ok';
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('db timeout')), 4000);
      }),
    ]);
  } catch {
    db = 'down';
  } finally {
    clearTimeout(timer);
  }
  // 503 saat database tidak terjangkau, supaya pemanggil (tombol bangun server demo, monitor) tidak menganggap server siap.
  res.set('Cache-Control', 'no-store');
  res.status(db === 'ok' ? 200 : 503).json({
    status: db === 'ok' ? 'ok' : 'degraded',
    db,
    time: new Date().toISOString(),
  });
}

export function createApp() {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.get(['/health', '/api/health'], health);

  app.use('/api', apiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}