import { beforeAll, describe, expect, it } from "vitest";
import { authenticate, createSession, getSessionUser, registerFirstUser, resetUserPassword } from "../../server/auth";
import { setupDb } from "./fixtures";

beforeAll(setupDb);

describe("versão de credencial da sessão", () => {
  it("rejeita uma sessão criada com a versão anterior após o reset", async () => {
    const user = await registerFirstUser({ name: "Reset", email: "reset-session@example.com", password: "senha-antiga-123" });
    const before = await authenticate("reset-session@example.com", "senha-antiga-123");
    await resetUserPassword(user.id, "senha-nova-123");
    const stale = await createSession(user.id, before.credentialVersion);
    expect(await getSessionUser(stale.token)).toBeNull();
    const after = await authenticate("reset-session@example.com", "senha-nova-123");
    const fresh = await createSession(user.id, after.credentialVersion);
    expect((await getSessionUser(fresh.token))?.id).toBe(user.id);
  });
});
