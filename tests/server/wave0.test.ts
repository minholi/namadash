import { beforeAll, describe, expect, it } from "vitest";
import { pickClientIp, safeLogPath } from "../../server/audit";
import { app, call, setupDb } from "./fixtures";

beforeAll(setupDb);

describe("proteções de borda (onda 0)", () => {
  it("rejeita corpo acima de 16 KiB nas rotas de autenticação", async () => {
    const body = "x".repeat(32 * 1024);
    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(body.length) },
      body,
    });
    expect(res.status).toBe(413);
  });

  it("rejeita corpo acima de 512 KiB na API", async () => {
    const body = "x".repeat(600 * 1024);
    const res = await app.request("/api/conversations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(res.status).toBe(413);
  });

  it("mantém o login normal funcionando", async () => {
    const res = await call("POST", "/api/auth/login", { email: "ninguem@example.com", password: "errada" });
    expect(res.status).toBe(401);
  });

  it("envia headers de segurança básicos", async () => {
    const res = await app.request("/api/health");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  });

  it("redige tokens de convite e de link público em logs/auditoria", () => {
    expect(safeLogPath("/api/invites/abc123")).toBe("/api/invites/:token");
    expect(safeLogPath("/api/invites/abc123/accept")).toBe("/api/invites/:token/accept");
    expect(safeLogPath("/api/public/dashboards/segredo")).toBe("/api/public/dashboards/:token");
  });

  it("só confia em X-Forwarded-For com proxy explícito e usa o hop correto", () => {
    const headers = new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" });
    expect(pickClientIp(headers, "127.0.0.1", false)).toBe("127.0.0.1");
    expect(pickClientIp(headers, "127.0.0.1", true, 1)).toBe("10.0.0.1");
    expect(pickClientIp(headers, "127.0.0.1", true, 2)).toBe("9.9.9.9");
    expect(pickClientIp(new Headers({ "x-forwarded-for": "not-an-ip" }), "127.0.0.1", true)).toBe("127.0.0.1");
  });
});
