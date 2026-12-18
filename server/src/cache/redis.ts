import { Redis } from 'ioredis';
import { config } from '../config.js';

export type CacheMode = 'redis' | 'memory-redis';

export interface ScoredMember {
  member: string;
  score: number;
}

export interface CacheClient {
  mode: CacheMode;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(...keys: string[]): Promise<number>;
  incrWithExpiry(key: string, windowSeconds: number): Promise<{ count: number; ttlSeconds: number }>;
  zadd(key: string, score: number, member: string): Promise<void>;
  zrevrangeWithScores(key: string, start: number, stop: number): Promise<ScoredMember[]>;
  zrevrank(key: string, member: string): Promise<number | null>;
  zscore(key: string, member: string): Promise<number | null>;
  zcard(key: string): Promise<number>;
  hset(key: string, field: string, value: string): Promise<void>;
  hgetall(key: string): Promise<Record<string, string>>;
  lpushTrim(key: string, value: string, maxLen: number): Promise<void>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
  keys(pattern: string): Promise<string[]>;
  close(): Promise<void>;
}

const INCR_EXPIRE_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call('TTL', KEYS[1])
return {count, ttl}
`;

function createIoRedisClient(redis: Redis): CacheClient {
  return {
    mode: 'redis',
    async get(key) {
      return redis.get(key);
    },
    async set(key, value, ttlSeconds) {
      if (ttlSeconds && ttlSeconds > 0) {
        await redis.set(key, value, 'EX', ttlSeconds);
      } else {
        await redis.set(key, value);
      }
    },
    async del(...keys) {
      if (keys.length === 0) return 0;
      return redis.del(...keys);
    },
    async incrWithExpiry(key, windowSeconds) {
      const res = (await redis.eval(INCR_EXPIRE_LUA, 1, key, windowSeconds)) as [number, number];
      return {
        count: Number(res[0]),
        ttlSeconds: Math.max(1, Number(res[1])),
      };
    },
    async zadd(key, score, member) {
      await redis.zadd(key, score, member);
    },
    async zrevrangeWithScores(key, start, stop) {
      const raw = await redis.zrevrange(key, start, stop, 'WITHSCORES');
      const items: ScoredMember[] = [];
      for (let i = 0; i < raw.length; i += 2) {
        const member = raw[i];
        const scoreStr = raw[i + 1];
        if (member !== undefined && scoreStr !== undefined) {
          items.push({ member, score: Number(scoreStr) });
        }
      }
      return items;
    },
    async zrevrank(key, member) {
      return redis.zrevrank(key, member);
    },
    async zscore(key, member) {
      const raw = await redis.zscore(key, member);
      return raw === null ? null : Number(raw);
    },
    async zcard(key) {
      return redis.zcard(key);
    },
    async hset(key, field, value) {
      await redis.hset(key, field, value);
    },
    async hgetall(key) {
      return redis.hgetall(key);
    },
    async lpushTrim(key, value, maxLen) {
      const pipeline = redis.pipeline();
      pipeline.lpush(key, value);
      pipeline.ltrim(key, 0, Math.max(0, maxLen - 1));
      await pipeline.exec();
    },
    async lrange(key, start, stop) {
      return redis.lrange(key, start, stop);
    },
    async keys(pattern) {
      return redis.keys(pattern);
    },
    async close() {
      await redis.quit();
    },
  };
}

export function createMemoryRedisClient(): CacheClient {
  const strings = new Map<string, { value: string; expiresAt: number | null }>();
  const zsets = new Map<string, Map<string, number>>();
  const hashes = new Map<string, Map<string, string>>();
  const lists = new Map<string, string[]>();

  function getAliveEntry(key: string) {
    const entry = strings.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
      strings.delete(key);
      return null;
    }
    return entry;
  }

  function sortedEntries(key: string): ScoredMember[] {
    const map = zsets.get(key);
    if (!map) return [];
    return [...map.entries()]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.member.localeCompare(a.member)));
  }

  function globToRegex(pattern: string): RegExp {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp(`^${escaped}$`);
  }

  return {
    mode: 'memory-redis',
    async get(key) {
      return getAliveEntry(key)?.value ?? null;
    },
    async set(key, value, ttlSeconds) {
      strings.set(key, {
        value,
        expiresAt: ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
      });
    },
    async del(...keys) {
      let deleted = 0;
      for (const k of keys) {
        if (strings.delete(k)) deleted++;
        if (zsets.delete(k)) deleted++;
        if (hashes.delete(k)) deleted++;
        if (lists.delete(k)) deleted++;
      }
      return deleted;
    },
    async incrWithExpiry(key, windowSeconds) {
      const existing = getAliveEntry(key);
      if (!existing) {
        const expiresAt = Date.now() + windowSeconds * 1000;
        strings.set(key, { value: '1', expiresAt });
        return { count: 1, ttlSeconds: windowSeconds };
      }
      const next = Number(existing.value || '0') + 1;
      existing.value = String(next);
      const ttlSeconds =
        existing.expiresAt !== null ? Math.max(1, Math.ceil((existing.expiresAt - Date.now()) / 1000)) : windowSeconds;
      return { count: next, ttlSeconds };
    },
    async zadd(key, score, member) {
      let set = zsets.get(key);
      if (!set) {
        set = new Map();
        zsets.set(key, set);
      }
      set.set(member, score);
    },
    async zrevrangeWithScores(key, start, stop) {
      const list = sortedEntries(key);
      const end = stop < 0 ? list.length + stop + 1 : stop + 1;
      return list.slice(Math.max(0, start), Math.max(0, end));
    },
    async zrevrank(key, member) {
      const list = sortedEntries(key);
      const idx = list.findIndex((item) => item.member === member);
      return idx === -1 ? null : idx;
    },
    async zscore(key, member) {
      const val = zsets.get(key)?.get(member);
      return val === undefined ? null : val;
    },
    async zcard(key) {
      return zsets.get(key)?.size ?? 0;
    },
    async hset(key, field, value) {
      let h = hashes.get(key);
      if (!h) {
        h = new Map();
        hashes.set(key, h);
      }
      h.set(field, value);
    },
    async hgetall(key) {
      const h = hashes.get(key);
      if (!h) return {};
      return Object.fromEntries(h.entries());
    },
    async lpushTrim(key, value, maxLen) {
      const list = lists.get(key) ?? [];
      list.unshift(value);
      if (list.length > maxLen) {
        list.length = maxLen;
      }
      lists.set(key, list);
    },
    async lrange(key, start, stop) {
      const list = lists.get(key) ?? [];
      const end = stop < 0 ? list.length + stop + 1 : stop + 1;
      return list.slice(Math.max(0, start), Math.max(0, end));
    },
    async keys(pattern) {
      const re = globToRegex(pattern);
      const allKeys = new Set<string>([
        ...strings.keys(),
        ...zsets.keys(),
        ...hashes.keys(),
        ...lists.keys(),
      ]);
      return [...allKeys].filter((k) => re.test(k));
    },
    async close() {
      strings.clear();
      zsets.clear();
      hashes.clear();
      lists.clear();
    },
  };
}

export interface RedisOptions {
  redisUrl?: string;
  useMemoryRedis?: 'auto' | 'true' | 'false';
}

export async function initCache(options: RedisOptions = {}): Promise<CacheClient> {
  const redisUrl = options.redisUrl ?? config.redisUrl;
  const useMemory = options.useMemoryRedis ?? config.useMemoryRedis;

  if (useMemory === 'true') {
    console.warn('[Redis] USE_MEMORY_REDIS=true — running in-memory Redis-compatible Sorted Set & rate-limit store');
    return createMemoryRedisClient();
  }

  if (redisUrl) {
    const requireRedis = useMemory === 'false' || config.isProd;
    const isTls = redisUrl.startsWith('rediss://');
    const client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: requireRedis ? 3 : 1,
      connectTimeout: requireRedis ? 10000 : 2000,
      ...(isTls ? { tls: { rejectUnauthorized: false } } : {}),
      retryStrategy: requireRedis
        ? (times) => Math.min(times * 250, 3000)
        : () => null,
    });
    client.on('error', (err) => {
      if (requireRedis) {
        console.warn('[Redis] Connection warning:', err.message);
      }
    });
    try {
      await client.connect();
      await client.ping();
      console.info('[Redis] Connected to Redis');
      return createIoRedisClient(client);
    } catch (err) {
      client.disconnect();
      if (useMemory === 'false' || config.isProd) {
        throw new Error(`Redis connection failed and fallback is disabled: ${(err as Error).message}`);
      }
      console.warn(
        `[Redis] Redis unavailable (${(err as Error).message}). Falling back to in-memory Redis store`,
      );
      return createMemoryRedisClient();
    }
  }

  if (useMemory === 'false' || config.isProd) {
    throw new Error('REDIS_URL is required when in-memory Redis fallback is disabled');
  }

  console.warn('[Redis] No REDIS_URL configured. Using in-memory Redis store');
  return createMemoryRedisClient();
}
