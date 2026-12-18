import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseClient, initDatabase } from './client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(db: DatabaseClient): Promise<void> {
  const schemaPath = path.resolve(__dirname, 'schema.sql');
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
