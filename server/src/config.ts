import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../.env');
const serverEnvPath = path.resolve(__dirname, '../.env');

dotenv.config({ path: rootEnvPath });
dotenv.config({ path: serverEnvPath, override: false });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:5174'),
  JWT_SECRET: z.string().min(16).optional(),
  FLAG_HMAC_SECRET: z.string().min(16).optional(),
  DATABASE_URL: z.string().optional(),
  USE_EMBEDDED_PG: z.enum(['auto', 'true', 'false']).default('auto'),
  EMBEDDED_PG_DIR: z.string().optional(),
  REDIS_URL: z.string().optional(),
  USE_MEMORY_REDIS: z.enum(['auto', 'true', 'false']).default('auto'),
  RATE_LIMIT_CHALLENGE_MAX: z.coerce.number().int().min(1).default(5),
  RATE_LIMIT_CHALLENGE_WINDOW_SEC: z.coerce.number().int().min(1).default(60),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().min(1).default(20),
  RATE_LIMIT_GLOBAL_WINDOW_SEC: z.coerce.number().int().min(1).default(60),
  UPLOAD_DIR: z.string().optional(),
  SEED_ON_STARTUP: z.enum(['auto', 'true', 'false']).default('auto'),
  SEED_ADMIN_EMAIL: z.string().email().default('commander@ctfbuilder.dev'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('Commander!2026'),
  SEED_PLAYER1_EMAIL: z.string().email().default('player1@ctfbuilder.dev'),
  SEED_PLAYER1_PASSWORD: z.string().min(8).default('Crewmate!2026'),
  SEED_PLAYER2_EMAIL: z.string().email().default('player2@ctfbuilder.dev'),
  SEED_PLAYER2_PASSWORD: z.string().min(8).default('Crewmate!2026'),
});

const parsed = envSchema.parse(process.env);

if (parsed.NODE_ENV === 'production') {
  if (!parsed.JWT_SECRET || parsed.JWT_SECRET.startsWith('dev-only')) {
    throw new Error('JWT_SECRET must be set to a strong non-default secret in production');
  }
  if (!parsed.FLAG_HMAC_SECRET || parsed.FLAG_HMAC_SECRET.startsWith('dev-only')) {
    throw new Error('FLAG_HMAC_SECRET must be set to a strong non-default secret in production');
  }
}

export const config = {
  port: parsed.PORT,
  nodeEnv: parsed.NODE_ENV,
  isProd: parsed.NODE_ENV === 'production',
  corsOrigins: parsed.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  jwtSecret: parsed.JWT_SECRET ?? 'dev-only-change-me-ctf-builder-jwt-secret-key',
  flagHmacSecret: parsed.FLAG_HMAC_SECRET ?? 'dev-only-change-me-ctf-builder-flag-hmac-secret',
  databaseUrl: parsed.DATABASE_URL ?? '',
  useEmbeddedPg: parsed.USE_EMBEDDED_PG,
  embeddedPgDir:
    parsed.EMBEDDED_PG_DIR ?? path.resolve(__dirname, '../.data/pglite'),
  redisUrl: parsed.REDIS_URL ?? '',
  useMemoryRedis: parsed.USE_MEMORY_REDIS,
  rateLimit: {
    challengeMax: parsed.RATE_LIMIT_CHALLENGE_MAX,
    challengeWindowSec: parsed.RATE_LIMIT_CHALLENGE_WINDOW_SEC,
    globalMax: parsed.RATE_LIMIT_GLOBAL_MAX,
    globalWindowSec: parsed.RATE_LIMIT_GLOBAL_WINDOW_SEC,
  },
  uploadDir: parsed.UPLOAD_DIR ?? path.resolve(__dirname, '../uploads'),
  seedOnStartup: parsed.SEED_ON_STARTUP,
  seed: {
    adminEmail: parsed.SEED_ADMIN_EMAIL,
    adminPassword: parsed.SEED_ADMIN_PASSWORD,
    player1Email: parsed.SEED_PLAYER1_EMAIL,
    player1Password: parsed.SEED_PLAYER1_PASSWORD,
    player2Email: parsed.SEED_PLAYER2_EMAIL,
    player2Password: parsed.SEED_PLAYER2_PASSWORD,
  },
} as const;
