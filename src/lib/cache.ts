import "server-only";
import { getRedis } from "@/lib/redis";
import { AppError } from "@/lib/errors";

function cacheKey(key: string) {
  if (!key.trim() || key.length > 200) {
    throw new AppError("Cache key must be between 1 and 200 characters.", 400, "INVALID_CACHE_KEY");
  }
  return `faceweb:cache:${key}`;
}

export async function getCachedJson<T>(key: string): Promise<T | null> {
  const cached = await getRedis().get(cacheKey(key));
  if (cached === null) return null;

  try {
    return JSON.parse(cached) as T;
  } catch {
    throw new AppError("Cached data is invalid JSON.", 500, "INVALID_CACHE_DATA");
  }
}

export async function setCachedJson(
  key: string,
  value: unknown,
  ttlSeconds: number,
) {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 86_400) {
    throw new AppError(
      "Cache expiry must be between 1 and 86400 seconds.",
      400,
      "INVALID_CACHE_TTL",
    );
  }
  await getRedis().set(cacheKey(key), JSON.stringify(value), "EX", ttlSeconds);
}

export async function deleteCachedJson(key: string) {
  await getRedis().del(cacheKey(key));
}
