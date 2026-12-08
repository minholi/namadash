import { describe, expect, it } from "vitest";
import { createRateLimit } from "../../server/rate-limit";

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
