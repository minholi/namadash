import { beforeAll, describe, expect, it } from "vitest";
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
});
