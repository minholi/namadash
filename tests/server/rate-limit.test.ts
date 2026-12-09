import { describe, expect, it } from "vitest";
import { BoundedMap, createRateLimit } from "../../server/rate-limit";

describe("rate limit em memória", () => {
  it("permite até o limite e informa quando volta a aceitar", () => {
    const limiter = createRateLimit({ limit: 2, windowMs: 1000 });
    expect(limiter.check("a", 0)).toEqual({ ok: true, remaining: 1 });
    expect(limiter.check("a", 100)).toEqual({ ok: true, remaining: 0 });
    expect(limiter.check("a", 200)).toEqual({ ok: false, retryAfterMs: 800 });
    expect(limiter.check("b", 200)).toEqual({ ok: true, remaining: 1 });
    expect(limiter.check("a", 1001)).toEqual({ ok: true, remaining: 1 });
  });
});

describe("mapa limitado", () => {
  it("não cresce além do máximo e descarta a chave mais antiga", () => {
    const map = new BoundedMap<{ resetAt: number }>(2, (entry) => entry.resetAt);
    map.set("a", { resetAt: Date.now() + 60_000 });
    map.set("b", { resetAt: Date.now() + 60_000 });
    map.set("c", { resetAt: Date.now() + 60_000 });
    expect(map.size).toBe(2);
    expect(map.get("a")).toBeUndefined();
    expect(map.get("b")).toBeDefined();
    expect(map.get("c")).toBeDefined();
  });
});
