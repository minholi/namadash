export type RateLimitResult = { ok: true; remaining: number } | { ok: false; retryAfterMs: number };

/** Map limitado: remove entradas expiradas e, se ainda estiver cheio, a mais antiga. */
export class BoundedMap<V> {
  private readonly map = new Map<string, V>();

  constructor(
    private readonly max = 10_000,
    private readonly expires?: (value: V) => number,
  ) {}

  get size() {
    return this.map.size;
  }

  get(key: string) {
    return this.map.get(key);
  }

  set(key: string, value: V) {
    if (!this.map.has(key) && this.map.size >= this.max) {
      const now = Date.now();
      if (this.expires) {
        for (const [candidate, entry] of this.map) {
          if (this.expires(entry) <= now) this.map.delete(candidate);
        }
      }
      if (this.map.size >= this.max) {
        const oldest = this.map.keys().next().value;
        if (oldest !== undefined) this.map.delete(oldest);
      }
    }
    this.map.set(key, value);
    return this;
  }

  delete(key: string) {
    return this.map.delete(key);
  }

  clear() {
    this.map.clear();
  }
}

/** Janela fixa em memória, com limite de chaves para não crescer sem controle. */
export function createRateLimit({
  limit,
  windowMs,
  maxKeys = 10_000,
}: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
}) {
  const hits = new BoundedMap<{ count: number; resetAt: number }>(maxKeys, (entry) => entry.resetAt);
  const max = Math.max(1, Math.floor(limit));
  const window = Math.max(1, Math.floor(windowMs));

  return {
    check(key: string, now = Date.now()): RateLimitResult {
      const boundedKey = key.slice(0, 256);
      const current = hits.get(boundedKey);
      if (!current || current.resetAt <= now) {
        hits.set(boundedKey, { count: 1, resetAt: now + window });
        return { ok: true, remaining: Math.max(0, max - 1) };
      }
      if (current.count >= max) return { ok: false, retryAfterMs: Math.max(1, current.resetAt - now) };
      current.count += 1;
      return { ok: true, remaining: Math.max(0, max - current.count) };
    },
    reset() {
      hits.clear();
    },
  };
}
