import "server-only";
import Redis from "ioredis";
import { serviceUnavailable } from "@/lib/errors";

let redis: Redis | undefined;

export function getRedis() {
  if (!process.env.REDIS_URL) {
    throw serviceUnavailable("Redis is required but REDIS_URL is not configured.");
  }

  redis ??= new Redis(process.env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
  });
  return redis;
}

const fixedWindowScript = `
  local count = redis.call("INCR", KEYS[1])
  if count == 1 then
    redis.call("EXPIRE", KEYS[1], ARGV[1])
  end
  local ttl = redis.call("TTL", KEYS[1])
  return { count, ttl }
`;

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
) {
  const result = (await getRedis().eval(
    fixedWindowScript,
    1,
    `faceweb:ratelimit:${key}`,
    String(windowSeconds),
  )) as [number, number];

  const [count, ttl] = result;
  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetAfterSeconds: Math.max(0, ttl),
  };
}
