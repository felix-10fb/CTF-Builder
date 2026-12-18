import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import type { Server as SocketIOServer } from 'socket.io';
import { config } from './config.js';
import { DatabaseClient } from './db/client.js';
import { CacheClient } from './cache/redis.js';
import { createHealthRouter } from './routes/health.js';
import { createAuthRouter } from './routes/auth.js';
import { createAdminRouter } from './routes/admin.js';
import { createEventsRouter } from './routes/events.js';
import { createSandboxRouter } from './routes/sandbox.js';

export interface AppDependencies {
  db: DatabaseClient;
  cache: CacheClient;
  getIo: () => SocketIOServer | null;
}

export function createApp({ db, cache, getIo }: AppDependencies) {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
      exposedHeaders: ['X-Airlock-Token', 'X-Crew-Sector', 'Retry-After', 'Content-Disposition'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', createHealthRouter(db, cache));
  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/admin', createAdminRouter(db, cache, getIo));
  app.use('/api/events', createEventsRouter(db, cache, getIo));
  app.use('/sandbox', createSandboxRouter());

  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found', code: 'NOT_FOUND' });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err instanceof multer.MulterError) {
        res.status(400).json({ error: err.message, code: 'UPLOAD_ERROR' });
        return;
      }
      if (err instanceof Error && err.message.startsWith('Unsupported attachment type')) {
        res.status(400).json({ error: err.message, code: 'INVALID_FILE_TYPE' });
        return;
      }
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ error: 'Malformed JSON request body', code: 'INVALID_JSON' });
        return;
      }

      console.error('[API Error]', err instanceof Error ? err.message : 'Unknown error');
      res.status(500).json({
        error: 'Internal server error',
        code: 'INTERNAL_ERROR',
      });
    },
  );

  return app;
}
