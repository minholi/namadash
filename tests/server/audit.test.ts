import { beforeAll, describe, expect, it } from "vitest";
import { call, setupDb } from "./fixtures";
import { db } from "../../server/db";
import { auditLog } from "../../server/schema";
import { pruneAudit } from "../../server/audit";

beforeAll(setupDb);

describe("auditoria", () => {
  it("registra mutações administrativas com autor e status", async () => {
    const created = await call("POST", "/api/sources", {
      name: "Fonte auditada",
      url: "https://audit.example.com/mcp",
      profile: "generic",
      auth: "none",
    });
    expect(created.status).toBe(200);

    const audit = await call("GET", "/api/audit?limit=20");
    expect(audit.status).toBe(200);
    const entry = (audit.body.items as { action: string; path: string; status: number; actorEmail: string | null }[]).find(
      (item) => item.action === "POST /api/sources" && item.path === "/api/sources",
    );
    expect(entry).toMatchObject({ status: 200, actorEmail: "teste@local" });
    expect(audit.body.total).toBeGreaterThan(0);
  });

  it("registra tentativa de login com e-mail, sem senha", async () => {
    const failed = await call("POST", "/api/auth/login", { email: "ninguem@example.com", password: "errada" });
    expect(failed.status).toBe(401);

    const audit = await call("GET", "/api/audit?limit=20&action=auth.login_failed");
    expect(audit.status).toBe(200);
    const entry = (audit.body.items as { actorEmail: string | null; metadata: Record<string, unknown> | null }[]).find(
      (item) => item.actorEmail === "ninguem@example.com",
    );
    expect(entry).toMatchObject({ metadata: { reason: "credenciais" } });
    expect(JSON.stringify(audit.body)).not.toContain("errada");
  });
});

describe("retenção de auditoria", () => {
  it("remove registros mais antigos que a janela", async () => {
    await db.insert(auditLog).values({
      action: "registro-antigo",
      method: "GET",
      path: "/antigo",
      createdAt: new Date(Date.now() - 100 * 86_400_000),
    });
    const removed = await pruneAudit(90);
    expect(removed).toBeGreaterThan(0);
  });
});
