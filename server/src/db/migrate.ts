import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseClient, initDatabase } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(db: DatabaseClient): Promise<void> {
  const candidates = [
    path.resolve(__dirname, 'schema.sql'),
    path.resolve(__dirname, '../../src/db/schema.sql'),
  ];
  let schemaPath: string | null = null;
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      schemaPath = candidate;
      break;
    } catch {
      // Try next location
    }
  }
  if (!schemaPath) {
    throw new Error(`Unable to locate schema.sql in: ${candidates.join(', ')}`);
  }
  const sql = await fs.readFile(schemaPath, 'utf8');
  await db.exec(sql);
}

// Allow running standalone via `npm run db:migrate`
const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntry) {
  (async () => {
    const db = await initDatabase();
    try {
      await runMigrations(db);
      console.info(`[Migrate] Schema applied cleanly (${db.mode})`);
    } finally {
      await db.close();
    }
  })().catch((err) => {
    console.error('[Migrate] Failed:', err);
    process.exit(1);
  });
}
