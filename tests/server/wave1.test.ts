import { beforeAll, describe, expect, it } from "vitest";
import { registerFirstUser } from "../../server/auth";
import { resetLoginAttemptsForTest } from "../../server/routes";
import { call, setupDb } from "./fixtures";

beforeAll(async () => {
  await setupDb();
  resetLoginAttemptsForTest();
});

describe("limite global de login por IP", () => {
  it("bloqueia muitas tentativas do mesmo IP mesmo com e-mails diferentes", async () => {
    let last;
    for (let i = 0; i < 31; i++) {
      last = await call("POST", "/api/auth/login", { email: `ninguem${i}@example.com`, password: "errada" });
    }
    expect(last?.status).toBe(429);
  });

  it("não zera o contador de falhas por IP depois de um login bem-sucedido", async () => {
    resetLoginAttemptsForTest();
    await registerFirstUser({ name: "Admin", email: "admin-wave1@example.com", password: "senha-teste" });
    for (let i = 0; i < 29; i++) {
      await call("POST", "/api/auth/login", { email: `falha${i}@example.com`, password: "errada" });
    }
    const success = await call("POST", "/api/auth/login", { email: "admin-wave1@example.com", password: "senha-teste" });
    expect(success.status).toBe(200);
    const thirtieth = await call("POST", "/api/auth/login", { email: "outra-falha@example.com", password: "errada" });
    expect(thirtieth.status).toBe(401);
    const blocked = await call("POST", "/api/auth/login", { email: "mais-uma@example.com", password: "errada" });
    expect(blocked.status).toBe(429);
  });
});
