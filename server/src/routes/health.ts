import { Router } from 'express';
import { DatabaseClient } from '../db/client.js';
import { CacheClient } from '../cache/redis.js';

export function createHealthRouter(db: DatabaseClient, cache: CacheClient): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({
      status: 'ok',
      service: 'ctf-builder-api',
      databaseMode: db.mode,
      cacheMode: cache.mode,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
