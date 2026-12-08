const PRESENCE_TTL_SECONDS = 45;
const PRESENCE_TTL_MS = PRESENCE_TTL_SECONDS * 1_000;

const PRESENCE_SCRIPT = `
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
  redis.call('ZADD', KEYS[1], ARGV[2], ARGV[4])
  redis.call('EXPIRE', KEYS[1], ARGV[3])
  return redis.call('ZCARD', KEYS[1])
`;

const COUNT_SCRIPT = `
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
  redis.call('EXPIRE', KEYS[1], ARGV[2])
  return redis.call('ZCARD', KEYS[1])
`;

const LEAVE_SCRIPT = `
  redis.call('ZREM', KEYS[1], ARGV[1])
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[2])
  redis.call('EXPIRE', KEYS[1], ARGV[3])
  return redis.call('ZCARD', KEYS[1])
`;

export interface ViewerDependencies {
  now?: () => number;
  kvUrl?: string;
  kvToken?: string;
  fetchImpl?: typeof fetch;
}

export interface ViewerResult {
  count: number;
  persistence: "kv" | "memory";
}

export function sanitizeViewerId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.length >= 8 && cleaned.length <= 120 ? cleaned : null;
}

export function sanitizeMatchRoom(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned.length > 0 && cleaned.length <= 120 ? cleaned : null;
}

export function createViewers(deps: ViewerDependencies = {}) {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const kvUrl = (deps.kvUrl ?? process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL)?.trim();
  const kvToken = (deps.kvToken ?? process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  const useKv = Boolean(kvUrl && kvToken);
  const memory = new Map<string, Map<string, number>>();

  async function kvCommand(args: Array<string | number>): Promise<unknown> {
    if (!kvUrl || !kvToken) return null;
    const res = await fetchImpl(kvUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kvToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
    const body = (await res.json()) as { result?: unknown };
    return body?.result ?? null;
  }

  function key(match: string): string {
    return `eddysports:viewers:${match}`;
  }

  function prune(room: Map<string, number>, current: number): void {
    for (const [viewer, expiresAt] of room) {
      if (expiresAt <= current) room.delete(viewer);
    }
  }

  function memoryCount(match: string, viewer?: string, touch = false): ViewerResult {
    const current = now();
    const room = memory.get(match) ?? new Map<string, number>();
    prune(room, current);
    if (viewer && touch) room.set(viewer, current + PRESENCE_TTL_MS);
    if (room.size > 0) memory.set(match, room);
    else memory.delete(match);
    return { count: room.size, persistence: "memory" };
  }

  async function heartbeat(match: string, viewer: string): Promise<ViewerResult> {
    if (useKv) {
      try {
        const result = await kvCommand([
          "EVAL",
          PRESENCE_SCRIPT,
          1,
          key(match),
          now(),
          now() + PRESENCE_TTL_MS,
          PRESENCE_TTL_SECONDS,
          viewer,
        ]);
        return { count: Math.max(0, Number(result) || 0), persistence: "kv" };
      } catch {
        // A temporary KV failure should not make the player fail.
      }
    }
    return memoryCount(match, viewer, true);
  }

  async function getCount(match: string): Promise<ViewerResult> {
    if (useKv) {
      try {
        const result = await kvCommand([
          "EVAL",
          COUNT_SCRIPT,
          1,
          key(match),
          now(),
          PRESENCE_TTL_SECONDS,
        ]);
        return { count: Math.max(0, Number(result) || 0), persistence: "kv" };
      } catch {
        // Fall back to the local count on a transient KV failure.
      }
    }
    return memoryCount(match);
  }

  async function leave(match: string, viewer: string): Promise<ViewerResult> {
    if (useKv) {
      try {
        const result = await kvCommand([
          "EVAL",
          LEAVE_SCRIPT,
          1,
          key(match),
          viewer,
          now(),
          PRESENCE_TTL_SECONDS,
        ]);
        return { count: Math.max(0, Number(result) || 0), persistence: "kv" };
      } catch {
        // Fall back to removing the local copy.
      }
    }
    const room = memory.get(match);
    room?.delete(viewer);
    return memoryCount(match);
  }

  return { heartbeat, getCount, leave };
}

export const viewerPresence = {
  ttlSeconds: PRESENCE_TTL_SECONDS,
};
