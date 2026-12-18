import { CacheClient } from './redis.js';
import { config } from '../config.js';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  scope: 'challenge' | 'global';
}

export async function checkFlagSubmissionRateLimit(
  cache: CacheClient,
  userId: string,
  challengeId: string,
): Promise<RateLimitResult> {
  const globalKey = `rl:flag:global:${userId}`;
  const globalRes = await cache.incrWithExpiry(globalKey, config.rateLimit.globalWindowSec);
  if (globalRes.count > config.rateLimit.globalMax) {
    return {
      allowed: false,
      limit: config.rateLimit.globalMax,
      remaining: 0,
      retryAfterSeconds: globalRes.ttlSeconds,
      scope: 'global',
    };
  }

  const chalKey = `rl:flag:chal:${userId}:${challengeId}`;
  const chalRes = await cache.incrWithExpiry(chalKey, config.rateLimit.challengeWindowSec);
  if (chalRes.count > config.rateLimit.challengeMax) {
    return {
      allowed: false,
      limit: config.rateLimit.challengeMax,
      remaining: 0,
      retryAfterSeconds: chalRes.ttlSeconds,
      scope: 'challenge',
    };
  }

  return {
    allowed: true,
    limit: config.rateLimit.challengeMax,
    remaining: Math.max(0, config.rateLimit.challengeMax - chalRes.count),
    retryAfterSeconds: 0,
    scope: 'challenge',
  };
}
