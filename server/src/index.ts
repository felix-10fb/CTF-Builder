import http from 'node:http';
import type { Server as SocketIOServer } from 'socket.io';
import { config } from './config.js';
import { initDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { initCache } from './cache/redis.js';
import { ensureUploadDir } from './lib/uploads.js';
import { createApp } from './app.js';
import { createSocketServer } from './sockets/index.js';

async function bootstrap() {
  await ensureUploadDir().catch(() => {});
  const db = await initDatabase();
  const cache = await initCache();

  await runMigrations(db);
  const shouldSeed =
    config.seedOnStartup === 'true' || (!config.isProd && config.seedOnStartup === 'auto');
  if (shouldSeed) {
    const seedRes = await seedDatabase(db);
    if (seedRes.seeded) {
      console.info('[Startup] Seeded Demo Event and initial accounts');
    }
  }

  let ioRef: SocketIOServer | null = null;
  const app = createApp({
    db,
    cache,
    getIo: () => ioRef,
  });

  const httpServer = http.createServer(app);
  ioRef = createSocketServer(httpServer, db);

  httpServer.listen(config.port, () => {
    console.info(
      `[CTF-Builder] API + Socket.io listening on http://localhost:${config.port} (DB: ${db.mode}, Cache: ${cache.mode})`,
    );
  });

  const shutdown = async () => {
    console.info('[CTF-Builder] Shutting down gracefully...');
    ioRef?.close();
    httpServer.close();
    await cache.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[CTF-Builder] Fatal startup failure:', err);
  process.exit(1);
});
