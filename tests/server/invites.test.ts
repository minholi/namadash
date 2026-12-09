import { beforeAll, describe, expect, it } from "vitest";
import { acceptInvite } from "../../server/invites";
import { createSession, getSessionUser, resetUserPassword } from "../../server/auth";
import { call, setupDb } from "./fixtures";

beforeAll(setupDb);

describe("convites", () => {
  it("cria, consulta e aceita um convite de uso único", async () => {
    const created = await call("POST", "/api/invites", { email: "convite@example.com", role: "member" });
    expect(created.status).toBe(200);
    expect(created.body.token).toBeTruthy();
    expect(created.body.url).toContain(`/convite/${created.body.token}`);

    const info = await call("GET", `/api/invites/${created.body.token}`);
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ email: "convite@example.com", role: "member" });

    const accepted = await call("POST", `/api/invites/${created.body.token}/accept`, {
      name: "Pessoa Convidada",
      password: "senha-do-convite",
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body.user).toMatchObject({ name: "Pessoa Convidada", email: "convite@example.com", role: "member" });
    expect(accepted.headers.get("set-cookie")).toContain("namadash_session=");

    const reused = await call("POST", `/api/invites/${created.body.token}/accept`, {
      name: "Outra Pessoa",
      password: "outra-senha",
    });
    expect(reused.status).toBe(409);

    const login = await call("POST", "/api/auth/login", { email: "convite@example.com", password: "senha-do-convite" });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe("convite@example.com");
  });

  it("amarra a sessão do convite à versão da conta criada", async () => {
    const created = await call("POST", "/api/invites", { email: "convite-race@example.com", role: "member" });
    const user = await acceptInvite(created.body.token, { name: "Corrida", password: "senha-do-convite" });
    await resetUserPassword(user.id, "senha-resetada");
    const session = await createSession(user.id, user.credentialVersion);
    expect(await getSessionUser(session.token)).toBeNull();
  });

  it("recusa token inválido e e-mail já cadastrado", async () => {
    expect((await call("GET", "/api/invites/token-invalido")).status).toBe(404);

    await call("POST", "/api/invites", { email: "repetido@example.com", role: "member" });
    const duplicate = await call("POST", "/api/invites", { email: "repetido@example.com", role: "admin" });
    expect(duplicate.status).toBe(200);
    const user = await call("POST", `/api/invites/${duplicate.body.token}/accept`, { name: "Repetido", password: "senha-repetida" });
    expect(user.status).toBe(200);
    const third = await call("POST", "/api/invites", { email: "repetido@example.com", role: "member" });
    expect(third.status).toBe(409);
  });
});
