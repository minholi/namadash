import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createSession } from "../../server/auth";
import { publishDashboard } from "../../server/dashboards";
import { db } from "../../server/db";
import { dashboardPublicLinks } from "../../server/schema";
import { call, newConversation, SAMPLE, setupDb, USER } from "./fixtures";

beforeAll(setupDb);

async function dashboard(extra: Record<string, unknown> = {}) {
  const r = await publishDashboard(await newConversation(), null, USER, { ...SAMPLE, ...extra });
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.dashboardId;
}

async function userWithSession(email: string) {
  const created = await call("POST", "/api/users", { name: email.split("@")[0], email, password: "senha-teste", role: "member" });
  expect(created.status).toBe(200);
  const session = await createSession(created.body.id);
  return { id: created.body.id as string, cookie: `namadash_session=${session.token}` };
}

describe("link público de dashboard", () => {
  it("cria, lê sem sessão e não vaza campos internos", async () => {
    const id = await dashboard({
      components: [...SAMPLE.components, { id: "acoes", component: "Row", children: ["acao"] }, { id: "acao", component: "Button", child: "acao_label", action: { event: { name: "drill_down", context: { pedido: "detalhar" } } } }, { id: "acao_label", component: "Text", text: "Ver mais" }],
    });
    const created = await call("POST", `/api/dashboards/${id}/share/public`, { expiresInDays: 30 });
    expect(created.status).toBe(200);
    expect(created.body.url).toContain("/p/");
    const token = String(created.body.url).split("/p/").pop();

    const publicView = await call("GET", `/api/public/dashboards/${token}`);
    expect(publicView.status).toBe(200);
    expect(publicView.body).toMatchObject({ title: SAMPLE.title, refreshMinutes: null, hasErrors: false });
    expect(publicView.body.components.some((c: { component?: string }) => c.component === "Button")).toBe(false);
    const raw = JSON.stringify(publicView.body);
    expect(raw).not.toMatch(/"sql"|"args"|"sourceId"|"conversationId"|"queries"|"secret"|"errors"|"refreshError"/);

    expect((await call("DELETE", `/api/dashboards/${id}/share/public`)).status).toBe(200);
    expect((await call("GET", `/api/public/dashboards/${token}`)).status).toBe(404);
  });

  it("rotaciona o link sem deixar o anterior válido", async () => {
    const id = await dashboard();
    const first = await call("POST", `/api/dashboards/${id}/share/public`, { expiresInDays: 30 });
    const firstToken = String(first.body.url).split("/p/").pop();
    const second = await call("POST", `/api/dashboards/${id}/share/public`, { expiresInDays: 7 });
    const secondToken = String(second.body.url).split("/p/").pop();
    expect(firstToken).not.toBe(secondToken);
    expect((await call("GET", `/api/public/dashboards/${firstToken}`)).status).toBe(404);
    expect((await call("GET", `/api/public/dashboards/${secondToken}`)).status).toBe(200);
  });

  it("segue a atualização automática configurada na dashboard", async () => {
    const id = await dashboard({ refreshMinutes: 5 });
    const created = await call("POST", `/api/dashboards/${id}/share/public`, { expiresInDays: 30 });
    const token = String(created.body.url).split("/p/").pop();
    const publicView = await call("GET", `/api/public/dashboards/${token}`);
    expect(publicView.status).toBe(200);
    expect(publicView.body.refreshMinutes).toBe(5);
    expect(publicView.body.data.totais.length).toBeGreaterThan(0);
  });

  it("expirado não abre", async () => {
    const id = await dashboard();
    const created = await call("POST", `/api/dashboards/${id}/share/public`, { expiresInDays: 7 });
    const token = String(created.body.url).split("/p/").pop();
    await db.update(dashboardPublicLinks).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(dashboardPublicLinks.dashboardId, id));
    expect((await call("GET", `/api/public/dashboards/${token}`)).status).toBe(404);
  });
});

describe("compartilhamento com pessoas", () => {
  it("dá leitura sem abrir a conversa e permite remover", async () => {
    const id = await dashboard();
    const shared = await userWithSession("leitora@example.com");
    const other = await userWithSession("outra@example.com");

    const added = await call("POST", `/api/dashboards/${id}/share/users`, { email: "leitora@example.com" });
    expect(added.status).toBe(200);
    expect(added.body).toHaveLength(1);

    const view = await call("GET", `/api/dashboards/${id}`, undefined, { cookie: shared.cookie });
    expect(view.status).toBe(200);
    expect(view.body.canEdit).toBe(false);
    const mine = await call("GET", "/api/dashboards/shared", undefined, { cookie: shared.cookie });
    expect(mine.status).toBe(200);
    expect((mine.body.items as { id: string }[]).some((item) => item.id === id)).toBe(true);
    expect((await call("GET", `/api/dashboards/${id}`, undefined, { cookie: other.cookie })).status).toBe(404);

    const removed = await call("DELETE", `/api/dashboards/${id}/share/users/${shared.id}`);
    expect(removed.status).toBe(200);
    expect((await call("GET", `/api/dashboards/${id}`, undefined, { cookie: shared.cookie })).status).toBe(404);
  });
});
