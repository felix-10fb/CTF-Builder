import crypto from 'node:crypto';
import { config } from '../config.js';

export function generateSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashFlag(flag: string, salt: string): string {
  const normalized = flag.trim();
  return crypto
    .createHmac('sha256', config.flagHmacSecret)
    .update(`${salt}:${normalized}`, 'utf8')
    .digest('hex');
}

export function constantTimeEqualHex(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) {
    return false;
  }
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length !== bBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

/**
 * Generates a high-entropy random CTF flag suitable for static or dynamic challenge setup.
 */
export function generateRandomFlag(prefix = 'CTF{', label = 'mission'): string {
  const cleanPrefix = prefix.includes('{') ? prefix : `${prefix}{`;
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18) || 'sector';
  const token = crypto.randomBytes(6).toString('hex');
  return `${cleanPrefix}${slug}_${token}}`;
}

/**
 * Derives a deterministic, cryptographically signed per-team dynamic flag.
 * Only derived on the server for validation or admin preview — never sent to participant challenge endpoints.
 */
export function deriveDynamicTeamFlag(
  challengeId: string,
  flagSalt: string,
  prefix: string,
  teamId: string,
): string {
  const cleanPrefix = prefix.includes('{') ? prefix : `${prefix}{`;
  const token = crypto
    .createHmac('sha256', config.flagHmacSecret)
    .update(`dyn:${challengeId}:${flagSalt}:${teamId}`, 'utf8')
    .digest('hex')
    .slice(0, 16);
  return `${cleanPrefix}${token}}`;
}

export function verifyChallengeFlag(params: {
  candidateFlag: string;
  flagMode: 'static' | 'dynamic';
  flagSalt: string;
  flagHash: string;
  dynamicPrefix: string;
  challengeId: string;
  teamId: string;
}): boolean {
  const candidate = params.candidateFlag.trim();
  if (!candidate) return false;

  if (params.flagMode === 'dynamic') {
    const expected = deriveDynamicTeamFlag(
      params.challengeId,
      params.flagSalt,
      params.dynamicPrefix,
      params.teamId,
    );
    const candidateHash = hashFlag(candidate, params.flagSalt);
    const expectedHash = hashFlag(expected, params.flagSalt);
    return constantTimeEqualHex(candidateHash, expectedHash);
  }

  const candidateHash = hashFlag(candidate, params.flagSalt);
  return constantTimeEqualHex(candidateHash, params.flagHash);
}
