import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../server/db";
import { conversations, dataSources, SIMULATED_SOURCE_ID } from "../../server/schema";
import { createSession } from "../../server/auth";
import { oauthRedirectUrl } from "../../server/sources/oauth";
import { mcpClients } from "../../server/schema";
import { call, newConversation, setupDb, USER } from "./fixtures";

// Cadastro de fontes, isolamento por fonte e vínculo das conversas.

beforeAll(setupDb);

async function createSource(extra: Record<string, unknown> = {}) {
  const r = await call("POST", "/api/sources", {
    name: "Metabase de teste",
    url: "https://metabase.example.com/api/metabase-mcp",
    profile: "metabase",
    auth: "bearer",
    token: "segredo-123",
    ...extra,
  });
  expect(r.status).toBe(200);
  return r.body as { id: string; name: string; hasSecret: boolean; auth: string; isDefault: boolean };
}

describe("fontes de dados", () => {
  it("lista a fonte simulada embutida", async () => {
    const r = await call("GET", "/api/sources");
    expect(r.status).toBe(200);
    const simulated = (r.body as { id: string; kind: string; enabled: boolean }[]).find((s) => s.id === SIMULATED_SOURCE_ID);
    expect(simulated).toMatchObject({ kind: "simulated", enabled: true });
  });

  it("cadastra uma fonte sem devolver o segredo", async () => {
    const created = await createSource();
    expect(created.hasSecret).toBe(true);
    expect(created.auth).toBe("bearer");
    expect(JSON.stringify(created)).not.toContain("segredo-123");

    const detail = await call("GET", `/api/sources/${created.id}`);
    expect(detail.status).toBe(200);
    expect(JSON.stringify(detail.body)).not.toContain("segredo-123");
  });

  it("recusa URL repetida", async () => {
    const r = await call("POST", "/api/sources", {
      name: "Outra",
      url: "https://metabase.example.com/api/metabase-mcp",
      auth: "none",
    });
    expect(r.status).toBe(409);
  });

  it("recusa Bearer sem token", async () => {
    const r = await call("POST", "/api/sources", {
      name: "Sem token",
      url: "https://sem-token.example.com/mcp",
      auth: "bearer",
    });
    expect(r.status).toBe(422);
  });

  it("cria conversa na fonte pedida e mostra a fonte no cabeçalho", async () => {
    const source = await createSource({ name: "Fonte da conversa", url: "https://conversa.example.com/mcp", auth: "none" });
    const created = await call("POST", "/api/conversations", { sourceId: source.id });
    expect(created.status).toBe(200);
    const opened = await call("GET", `/api/conversations/${created.body.id}`);
    expect(opened.body.source).toMatchObject({ id: source.id, name: "Fonte da conversa", kind: "mcp" });
    const list = (await call("GET", "/api/conversations")).body as { id: string; sourceName: string }[];
    expect(list.find((c) => c.id === created.body.id)?.sourceName).toBe("Fonte da conversa");
  });

  it("esconde o caminho e o fragmento da URL para membros", async () => {
    const source = await createSource({
      name: "Segredo no caminho",
      url: "https://metabase.example.com/segredo-no-caminho/api/metabase-mcp#token",
      auth: "none",
    });
    const member = await call("POST", "/api/users", {
      name: "Membro",
      email: "membro-fonte@example.com",
      password: "senha-teste",
      role: "member",
    });
    expect(member.status).toBe(200);
    const session = await createSession(member.body.id);
    const list = await call("GET", "/api/sources", undefined, { cookie: `namadash_session=${session.token}` });
    const item = (list.body as { id: string; url: string | null }[]).find((entry) => entry.id === source.id);
    expect(item?.url).toBe("https://metabase.example.com/");
  });

  it("esquece o registro OAuth ao trocar a URL da fonte", async () => {
    const source = await createSource({
      name: "OAuth mutável",
      url: "https://oauth-a.example.com/mcp",
      auth: "oauth",
      token: undefined,
    });
    const redirect = oauthRedirectUrl(source.id);
    await db.insert(mcpClients).values({ redirectUrl: redirect, data: "registro-antigo" });
    const patched = await call("PATCH", `/api/sources/${source.id}`, { url: "https://oauth-b.example.com/mcp" });
    expect(patched.status).toBe(200);
    const rows = await db.select().from(mcpClients).where(eq(mcpClients.redirectUrl, redirect));
    expect(rows).toHaveLength(0);
  });

  it("não exclui fonte em uso, mas desativa", async () => {
    const source = await createSource({ name: "Em uso", url: "https://em-uso.example.com/mcp", auth: "none" });
    const conv = await call("POST", "/api/conversations", { sourceId: source.id });
    expect(conv.status).toBe(200);

    const removed = await call("DELETE", `/api/sources/${source.id}`);
    expect(removed.status).toBe(409);
    expect((await call("PATCH", `/api/sources/${source.id}`, { enabled: false })).status).toBe(200);
    expect((await call("POST", "/api/conversations", { sourceId: source.id })).status).toBe(400);

    await db.delete(conversations).where(eq(conversations.id, conv.body.id));
    expect((await call("DELETE", `/api/sources/${source.id}`)).status).toBe(200);
  });

  it("não exclui a fonte simulada", async () => {
    expect((await call("DELETE", `/api/sources/${SIMULATED_SOURCE_ID}`)).status).toBe(409);
  });

  it("edita nome, escopos e token sem vazar o segredo", async () => {
    const source = await createSource({ name: "Editável", url: "https://editavel.example.com/mcp", auth: "none" });
    const r = await call("PATCH", `/api/sources/${source.id}`, { name: "Renomeada", auth: "bearer", token: "novo-token", scopes: "read" });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe("Renomeada");
    expect(r.body.hasSecret).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain("novo-token");
    const [row] = await db.select().from(dataSources).where(eq(dataSources.id, source.id));
    expect(row.scopes).toBe("read");
  });

  it("guarda o vínculo da conversa criada sem fonte explícita", async () => {
    const id = await newConversation();
    const [row] = await db.select().from(conversations).where(eq(conversations.id, id));
    expect(row.ownerId).toBe(USER);
    expect(row.sourceId).toBeTruthy();
  });
});
