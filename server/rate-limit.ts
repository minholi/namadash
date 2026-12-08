export type RateLimitResult = { ok: true; remaining: number } | { ok: false; retryAfterMs: number };

/** Janela fixa em memória. Suficiente para uma instância; um cluster precisaria de store compartilhado. */
export function createRateLimit({ limit, windowMs }: { limit: number; windowMs: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const max = Math.max(1, Math.floor(limit));
  const window = Math.max(1, Math.floor(windowMs));

  return {
    check(key: string, now = Date.now()): RateLimitResult {
      const current = hits.get(key);
      if (!current || current.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + window });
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
