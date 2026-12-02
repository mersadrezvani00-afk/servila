import { createHash } from "node:crypto";
import { createClient } from "redis";

type RedisClient = ReturnType<typeof createClient>;

type RateLimitState = {
  client?: RedisClient;
  clientPromise?: Promise<RedisClient | null>;
  memory: Map<string, { count: number; expiresAt: number }>;
};

const globalForRateLimit = globalThis as typeof globalThis & {
  securityRateLimitState?: RateLimitState;
};

const state =
  globalForRateLimit.securityRateLimitState ??
  { memory: new Map<string, { count: number; expiresAt: number }>() };

globalForRateLimit.securityRateLimitState = state;

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

export function clientIpFromHeaders(headers: Headers) {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (
    forwarded ||
    headers.get("x-real-ip")?.trim() ||
    headers.get("cf-connecting-ip")?.trim() ||
    "unknown"
  );
}

export function opaqueRateLimitIdentifier(value: string) {
  return digest(value.trim().toLowerCase());
}

async function connectSecurityRedis() {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) return null;

  const client = createClient({ url: redisUrl });
  client.on("error", (error) => {
    console.error("[security-rate-limit] Redis error", error);
  });

  try {
    await client.connect();
    state.client = client;
    return client;
  } catch (error) {
    console.error("[security-rate-limit] Redis unavailable; using local limits", error);
    await client.disconnect().catch(() => undefined);
    return null;
  }
}

export async function getSecurityRedisClient() {
  if (state.client?.isOpen) return state.client;
  state.clientPromise ??= connectSecurityRedis();
  const client = await state.clientPromise;
  state.clientPromise = undefined;
  return client;
}

function pruneMemory(now: number) {
  if (state.memory.size < 5_000) return;
  for (const [key, entry] of state.memory) {
    if (entry.expiresAt <= now) state.memory.delete(key);
  }
}

export async function checkRateLimit(input: {
  identifier: string;
  limit: number;
  scope: string;
  windowMs: number;
}) {
  const now = Date.now();
  const windowStart = Math.floor(now / input.windowMs) * input.windowMs;
  const expiresAt = windowStart + input.windowMs;
  const key = `security:rate:${input.scope}:${digest(input.identifier)}:${windowStart}`;
  const redis = await getSecurityRedisClient();

  if (redis?.isOpen) {
    try {
      const count = Number(
        await redis.eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n",
          { keys: [key], arguments: [String(input.windowMs)] },
        ),
      );
      return {
        allowed: count <= input.limit,
        remaining: Math.max(0, input.limit - count),
        retryAfterSeconds: Math.max(1, Math.ceil((expiresAt - now) / 1_000)),
      };
    } catch (error) {
      console.error("[security-rate-limit] Redis check failed; using local limits", error);
    }
  }

  pruneMemory(now);
  const current = state.memory.get(key);
  const count = current && current.expiresAt > now ? current.count + 1 : 1;
  state.memory.set(key, { count, expiresAt });

  return {
    allowed: count <= input.limit,
    remaining: Math.max(0, input.limit - count),
    retryAfterSeconds: Math.max(1, Math.ceil((expiresAt - now) / 1_000)),
  };
}
