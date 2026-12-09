import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  changeOwnPassword,
  createSession,
  createUserByAdmin,
  getSessionUser,
  hashPasswordForTest,
  resetUserPassword,
  verifyPasswordForTest,
} from "../../server/auth";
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

  it("admin cria membro, que não acessa a gestão de usuários", async () => {
    const adminLogin = await call("POST", "/api/auth/login", { email: user.email, password: user.password });
    const adminCookie = cookieOf(adminLogin.headers);

    const created = await call(
      "POST",
      "/api/users",
      { name: "Bruno", email: "bruno@example.com", password: "senha-do-bruno", role: "member" },
      { cookie: adminCookie },
    );
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ name: "Bruno", email: "bruno@example.com", role: "member" });

    const memberLogin = await call("POST", "/api/auth/login", { email: "bruno@example.com", password: "senha-do-bruno" });
    const memberCookie = cookieOf(memberLogin.headers);
    expect(memberLogin.status).toBe(200);
    expect((await call("GET", "/api/sources", undefined, { cookie: memberCookie })).status).toBe(200);
    expect((await call("GET", "/api/users", undefined, { cookie: memberCookie })).status).toBe(403);
  });

  it("admin redefine a senha e invalida as sessões antigas", async () => {
    const adminLogin = await call("POST", "/api/auth/login", { email: user.email, password: user.password });
    const adminCookie = cookieOf(adminLogin.headers);
    const list = await call("GET", "/api/users", undefined, { cookie: adminCookie });
    const bruno = (list.body as { id: string; email: string }[]).find((u) => u.email === "bruno@example.com")!;
    const oldLogin = await call("POST", "/api/auth/login", { email: "bruno@example.com", password: "senha-do-bruno" });
    const oldCookie = cookieOf(oldLogin.headers);

    const reset = await call("POST", `/api/users/${bruno.id}/password`, { password: "senha-nova-do-bruno" }, { cookie: adminCookie });
    expect(reset.status).toBe(200);
    expect((await call("GET", "/api/conversations", undefined, { cookie: oldCookie })).status).toBe(401);
    expect((await call("POST", "/api/auth/login", { email: "bruno@example.com", password: "senha-nova-do-bruno" })).status).toBe(200);
  });

  it("troca a própria senha e recusa a senha atual errada", async () => {
    const login = await call("POST", "/api/auth/login", { email: user.email, password: user.password });
    const cookie = cookieOf(login.headers);
    const wrong = await call("POST", "/api/auth/password", { currentPassword: "errada", newPassword: "outra-senha-123" }, { cookie });
    expect(wrong.status).toBe(400);
    const ok = await call("POST", "/api/auth/password", { currentPassword: user.password, newPassword: "outra-senha-123" }, { cookie });
    expect(ok.status).toBe(200);
    expect((await call("POST", "/api/auth/login", { email: user.email, password: "outra-senha-123" })).status).toBe(200);
  });

  it("bloqueia depois de tentativas de login erradas", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await call("POST", "/api/auth/login", { email: "brute@example.com", password: "errada" });
      expect(r.status).toBe(401);
    }
    const blocked = await call("POST", "/api/auth/login", { email: "brute@example.com", password: "errada" });
    expect(blocked.status).toBe(429);
  });
});

describe("troca de senha", () => {
  it("confere a senha atual contra o hash vigente depois de um reset", async () => {
    const created = await createUserByAdmin({
      name: "Troca",
      email: "troca-senha@example.com",
      password: "senha-antiga-123",
      role: "member",
    });
    await resetUserPassword(created.id, "senha-resetada-123");
    await expect(changeOwnPassword(created.id, "senha-antiga-123", "senha-nova-123")).rejects.toThrow(/atual/);
    const version = await changeOwnPassword(created.id, "senha-resetada-123", "senha-nova-123");
    const session = await createSession(created.id, version);
    expect((await getSessionUser(session.token))?.id).toBe(created.id);
  });
});
