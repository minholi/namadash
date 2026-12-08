import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSession, getSessionUser, hashPasswordForTest, verifyPasswordForTest } from "../../server/auth";
import { db } from "../../server/db";
import { users } from "../../server/schema";
import { call, newConversation, setupDb } from "./fixtures";

// A suíte normal roda com AUTH_TEST_BYPASS=1. Aqui desligamos o bypass para exercitar o login de verdade.

const savedBypass = process.env.AUTH_TEST_BYPASS;

beforeAll(async () => {
  await setupDb();
  process.env.AUTH_TEST_BYPASS = "0";
});

afterAll(() => {
  process.env.AUTH_TEST_BYPASS = savedBypass;
});

const user = { name: "Ana", email: "ana@example.com", password: "senha-segura-123" };
const cookieOf = (headers: Headers) => headers.get("set-cookie")?.split(";")[0] ?? "";

describe("senhas", () => {
  it("gera hash diferente e confere a senha", async () => {
    const hash = await hashPasswordForTest("segredo");
    expect(hash).not.toContain("segredo");
    await expect(verifyPasswordForTest("segredo", hash)).resolves.toBe(true);
    await expect(verifyPasswordForTest("errado", hash)).resolves.toBe(false);
  });
});

describe("primeiro acesso", () => {
  it("exige login nas rotas protegidas", async () => {
    expect((await call("GET", "/api/conversations")).status).toBe(401);
  });

  it("mostra que ainda não há usuários", async () => {
    const r = await call("GET", "/api/auth/me");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ user: null, hasUsers: false });
  });

  it("cria o primeiro admin, loga e assume os dados locais", async () => {
    const localConv = await newConversation();
    const created = await call("POST", "/api/auth/register", user);
    expect(created.status).toBe(200);
    expect(created.body.user).toMatchObject({ name: "Ana", email: "ana@example.com", role: "admin" });
    const cookie = cookieOf(created.headers);
    expect(cookie).toContain("namadash_session=");

    const me = await call("GET", "/api/auth/me", undefined, { cookie });
    expect(me.body.user).toMatchObject({ email: "ana@example.com", role: "admin" });
    expect(me.body.hasUsers).toBe(true);

    const list = await call("GET", "/api/conversations", undefined, { cookie });
    expect(list.status).toBe(200);
    expect((list.body as { id: string }[]).some((c) => c.id === localConv)).toBe(true);

    const [sessionUser] = await Promise.all([getSessionUser(cookie.replace("namadash_session=", ""))]);
    expect(sessionUser?.email).toBe("ana@example.com");
  });

  it("recusa um segundo cadastro", async () => {
    const r = await call("POST", "/api/auth/register", { ...user, email: "outra@example.com" });
    expect(r.status).toBe(409);
  });

  it("dá acesso de leitura ao membro, mas não permite gerenciar fontes", async () => {
    const [member] = await db
      .insert(users)
      .values({ name: "Membro", email: "membro@example.com", passwordHash: "x", role: "member" })
      .returning();
    const session = await createSession(member.id);
    const cookie = `namadash_session=${session.token}`;
    expect((await call("GET", "/api/sources", undefined, { cookie })).status).toBe(200);
    const blocked = await call("POST", "/api/sources", { name: "X", url: "https://x.example.com/mcp", auth: "none" }, { cookie });
    expect(blocked.status).toBe(403);
  });

  it("faz login, recusa senha errada e encerra a sessão", async () => {
    const wrong = await call("POST", "/api/auth/login", { email: user.email, password: "errada" });
    expect(wrong.status).toBe(401);

    const login = await call("POST", "/api/auth/login", { email: user.email, password: user.password });
    expect(login.status).toBe(200);
    const cookie = cookieOf(login.headers);

    expect((await call("POST", "/api/auth/logout", undefined, { cookie })).status).toBe(200);
    expect((await call("GET", "/api/conversations", undefined, { cookie })).status).toBe(401);
  });

  it("valida senha curta no cadastro", async () => {
    // O usuário já existe; a validação de corpo acontece antes da regra de "já existe".
    const r = await call("POST", "/api/auth/register", { name: "X", email: "x@example.com", password: "123" });
    expect(r.status).toBe(422);
  });
});
