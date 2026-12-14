const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/+$/, "");
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || "";

export function isRedisConfigured(): boolean {
  return Boolean(REDIS_URL && REDIS_TOKEN);
}

async function redisCommand<T = unknown>(command: (string | number)[]): Promise<T | null> {
  if (!isRedisConfigured()) return null;
  try {
    const res = await fetch(REDIS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T };
    return json.result ?? null;
  } catch {
    return null;
  }
}

export async function redisGetJson<T>(key: string): Promise<T | null> {
  const raw = await redisCommand<string>(["GET", key]);
  if (!raw || typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function redisSetNx(
  key: string,
  value: string,
  ttlSeconds: number
): Promise<boolean | null> {
  // Returns true = acquired, false = already held, null = Redis unavailable/error.
  if (!isRedisConfigured()) return null;
  try {
    const res = await fetch(REDIS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", key, value, "EX", ttlSeconds, "NX"]),
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: string | null };
    return json.result === "OK";
  } catch {
    return null;
  }
}

export async function redisSetJson(
  key: string,
  value: unknown,
  ttlSeconds?: number
): Promise<boolean> {
  const serialized = JSON.stringify(value);
  const cmd: (string | number)[] = ttlSeconds
    ? ["SET", key, serialized, "EX", ttlSeconds]
    : ["SET", key, serialized];
  const result = await redisCommand<string>(cmd);
  return result === "OK";
}

export async function redisDel(key: string): Promise<void> {
  await redisCommand(["DEL", key]);
}
