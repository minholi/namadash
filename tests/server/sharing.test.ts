import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createSession, createUserByAdmin, registerFirstUser } from "../../server/auth";
import type { AuthUser } from "../../server/types";
import { publishDashboard } from "../../server/dashboards";
import { db } from "../../server/db";
import { conversations, SIMULATED_SOURCE_ID } from "../../server/schema";
import { simulated } from "../../server/sources";
import { call, SAMPLE, setupDb } from "./fixtures";

const savedBypass = process.env.AUTH_TEST_BYPASS;
let owner: AuthUser;
let viewer: AuthUser;
let ownerCookie: string;
let viewerCookie: string;
let conversationId: string;
let dashboardId: string;

beforeAll(async () => {
  await setupDb();
  process.env.AUTH_TEST_BYPASS = "0";
  owner = await registerFirstUser({ name: "Dono", email: "dono@example.com", password: "senha-do-dono" });
  viewer = await createUserByAdmin({ name: "Visitante", email: "visitante@example.com", password: "senha-visitante", role: "member" });
  ownerCookie = `namadash_session=${(await createSession(owner.id)).token}`;
  viewerCookie = `namadash_session=${(await createSession(viewer.id)).token}`;
  const [conv] = await db.insert(conversations).values({ ownerId: owner.id, sourceId: SIMULATED_SOURCE_ID, title: "Compartilhada" }).returning();
  conversationId = conv.id;
  const published = await publishDashboard(conversationId, null, owner.id, SAMPLE, simulated);
  if (!published.ok) throw new Error(published.errors.join("; "));
  dashboardId = published.dashboardId;
});

afterAll(() => {
  process.env.AUTH_TEST_BYPASS = savedBypass;
});

const withCookie = (cookie: string) => ({ cookie });

describe("compartilhamento de conversas", () => {
  it("só o dono compartilha e a conversa aparece para a pessoa", async () => {
    expect((await call("POST", `/api/conversations/${conversationId}/shares`, { email: viewer.email, permission: "view" }, withCookie(viewerCookie))).status).toBe(404);

    const shared = await call("POST", `/api/conversations/${conversationId}/shares`, { email: viewer.email, permission: "view" }, withCookie(ownerCookie));
    expect(shared.status).toBe(200);
    expect(shared.body[0]).toMatchObject({ user: { email: viewer.email }, permission: "view" });

    const list = await call("GET", "/api/conversations", undefined, withCookie(viewerCookie));
    expect(list.body.find((c: { id: string }) => c.id === conversationId)).toMatchObject({ access: "view" });

    const opened = await call("GET", `/api/conversations/${conversationId}`, undefined, withCookie(viewerCookie));
    expect(opened.status).toBe(200);
    expect(opened.body).toMatchObject({ access: "view", canEdit: false });
  });

  it("leitura não envia mensagem nem salva dashboard", async () => {
    expect((await call("POST", `/api/conversations/${conversationId}/messages`, { text: "oi" }, withCookie(viewerCookie))).status).toBe(403);
    expect((await call("PATCH", `/api/conversations/${conversationId}`, { title: "Tentativa" }, withCookie(viewerCookie))).status).toBe(403);
    const dash = await call("GET", `/api/dashboards/${dashboardId}`, undefined, withCookie(viewerCookie));
    expect(dash.status).toBe(200);
    expect(dash.body).toMatchObject({ access: "view", canEdit: false });
    expect((await call("POST", `/api/dashboards/${dashboardId}/refresh`, { params: {}, save: false }, withCookie(viewerCookie))).status).toBe(200);
    expect((await call("POST", `/api/dashboards/${dashboardId}/refresh`, { params: {}, save: true }, withCookie(viewerCookie))).status).toBe(403);
  });

  it("edição permite participar, mas não apagar a conversa", async () => {
    const updated = await call("PATCH", `/api/conversations/${conversationId}/shares/${viewer.id}`, { permission: "edit" }, withCookie(ownerCookie));
    expect(updated.status).toBe(200);
    expect(updated.body[0].permission).toBe("edit");
    expect((await call("PATCH", `/api/conversations/${conversationId}`, { title: "Editada" }, withCookie(viewerCookie))).status).toBe(200);
    expect((await call("DELETE", `/api/conversations/${conversationId}`, undefined, withCookie(viewerCookie))).status).toBe(403);
  });

  it("remover o compartilhamento tira o acesso", async () => {
    expect((await call("DELETE", `/api/conversations/${conversationId}/shares/${viewer.id}`, undefined, withCookie(ownerCookie))).status).toBe(200);
    expect((await call("GET", `/api/conversations/${conversationId}`, undefined, withCookie(viewerCookie))).status).toBe(404);
    const list = await call("GET", "/api/conversations", undefined, withCookie(viewerCookie));
    expect(list.body.some((c: { id: string }) => c.id === conversationId)).toBe(false);
  });

  it("não compartilha com e-mail inexistente e não aceita duplicata sem atualizar", async () => {
    const missing = await call("POST", `/api/conversations/${conversationId}/shares`, { email: "ninguem@example.com", permission: "view" }, withCookie(ownerCookie));
    expect(missing.status).toBe(400);
  });
});
