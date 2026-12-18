import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_EXTENSIONS = new Set([
  '.pcap',
  '.pcapng',
  '.bin',
  '.elf',
  '.exe',
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.py',
  '.c',
  '.h',
  '.js',
  '.ts',
  '.zip',
  '.gz',
  '.tar',
  '.png',
  '.jpg',
  '.jpeg',
  '.log',
  '.eml',
  '.pem',
  '.key',
  '.http',
]);

export function sanitizeDisplayFilename(rawName: string): string {
  const base = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const trimmed = base.replace(/^\.+/, '');
  return trimmed.slice(0, 120) || 'artifact.bin';
}

export function getValidatedExtension(rawName: string): string {
  const base = path.basename(rawName).toLowerCase();
  const ext = path.extname(base);
  if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported attachment type "${ext || 'none'}". Allowed: ${[...ALLOWED_EXTENSIONS].join(', ')}`,
    );
  }
  return ext;
}

export async function ensureUploadDir(uploadRoot = config.uploadDir): Promise<string> {
  const resolved = path.resolve(uploadRoot);
  await fs.mkdir(resolved, { recursive: true });
  return resolved;
}

export async function saveSafeAttachmentBuffer(
  buffer: Buffer,
  originalFilename: string,
  uploadRoot = config.uploadDir,
): Promise<{
  originalName: string;
  storedName: string;
  sizeBytes: number;
  sha256: string;
}> {
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new Error(`Attachment exceeds maximum size of ${MAX_ATTACHMENT_BYTES} bytes`);
  }
  const ext = getValidatedExtension(originalFilename);
  const originalName = sanitizeDisplayFilename(originalFilename);
  const storedName = `${crypto.randomUUID()}${ext}`;
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  // Best-effort disk copy for local convenience; primary durability lives in PostgreSQL BYTEA
  try {
    const root = await ensureUploadDir(uploadRoot);
    const targetPath = path.resolve(root, storedName);
    if (targetPath.startsWith(root + path.sep)) {
      await fs.writeFile(targetPath, buffer);
    }
  } catch {
    // Ignore read-only/ephemeral filesystem errors in cloud environments
  }
  return {
    originalName,
    storedName,
    sizeBytes: buffer.length,
    sha256,
  };
}

export function resolveSafeAttachmentPath(storedName: string, uploadRoot = config.uploadDir): string {
  const root = path.resolve(uploadRoot);
  const cleanName = path.basename(storedName);
  const resolved = path.resolve(root, cleanName);
  if (!resolved.startsWith(root + path.sep)) {
    throw new Error('Path traversal attempt blocked');
  }
  return resolved;
}

export const attachmentUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_ATTACHMENT_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    try {
      getValidatedExtension(file.originalname);
      cb(null, true);
    } catch (err) {
      cb(err as Error);
    }
  },
});
