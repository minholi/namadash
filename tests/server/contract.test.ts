import { beforeAll, describe, expect, it } from "vitest";
import { publishDashboard } from "../../server/dashboards";
import { call, newConversation, SAMPLE, setupDb, USER } from "./fixtures";

// Contratos de resposta: dados internos (segredos, hashes, SQL e argumentos) nunca podem
// chegar ao navegador. Os testes percorrem as respostas reais das rotas.

beforeAll(setupDb);

function findKey(value: unknown, key: string, path = "$"): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findKey(value[i], key, `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === key) return `${path}.${k}`;
    const found = findKey(v, key, `${path}.${k}`);
    if (found) return found;
  }
  return null;
}

async function mcpSource() {
  const created = await call("POST", "/api/sources", {
    name: "Fonte de contrato",
    url: "https://contract.example.com/mcp",
    profile: "generic",
    auth: "bearer",
    token: "segredo-que-nunca-pode-sair",
  });
  expect(created.status).toBe(200);
  return created.body as { id: string };
}

describe("contratos de resposta", () => {
  it("a fonte nunca devolve o segredo, só hasSecret", async () => {
    const source = await mcpSource();
    const list = await call("GET", "/api/sources");
    const one = await call("GET", `/api/sources/${source.id}`);

    expect(list.status).toBe(200);
    expect(one.status).toBe(200);
    expect(findKey(list.body, "secret")).toBeNull();
    expect(findKey(list.body, "token")).toBeNull();
    expect(findKey(one.body, "secret")).toBeNull();
    expect(findKey(one.body, "token")).toBeNull();
    const row = (list.body as { id: string; hasSecret: boolean }[]).find((s) => s.id === source.id);
    expect(row?.hasSecret).toBe(true);
  });

  it("a dashboard devolve consultas sem SQL nem argumentos", async () => {
    const conversationId = await newConversation();
    const published = await publishDashboard(conversationId, null, USER, SAMPLE);
    if (!published.ok) throw new Error(published.errors.join("; "));

    const dash = await call("GET", `/api/dashboards/${published.dashboardId}`);
    expect(dash.status).toBe(200);
    expect(findKey(dash.body.queries, "sql")).toBeNull();
    expect(findKey(dash.body.queries, "args")).toBeNull();
    for (const query of dash.body.queries as Record<string, unknown>[]) {
      expect(Object.keys(query).sort()).toEqual(["id", "title"]);
    }
  });

  it("conversas, usuários e autenticação não devolvem hash nem token", async () => {
    const conversationId = await newConversation();
    const conversation = await call("GET", `/api/conversations/${conversationId}`);
    const users = await call("GET", "/api/users");
    const me = await call("GET", "/api/auth/me");

    expect(conversation.status).toBe(200);
    expect(users.status).toBe(200);
    expect(me.status).toBe(200);
    for (const body of [conversation.body, users.body, me.body]) {
      expect(findKey(body, "passwordHash")).toBeNull();
      expect(findKey(body, "password_hash")).toBeNull();
      expect(findKey(body, "token")).toBeNull();
    }
  });

  it("o resumo de uso não inclui conteúdo de mensagens nem prompts", async () => {
    const usage = await call("GET", "/api/admin/usage?days=7");
    expect(usage.status).toBe(200);
    expect(findKey(usage.body, "prompt")).toBeNull();
    expect(findKey(usage.body, "completion")).toBeNull();
    expect(findKey(usage.body, "content")).toBeNull();
    expect(findKey(usage.body, "messages")).toBeNull();
  });

  it("erros de validação não devolvem stack nem detalhes internos", async () => {
    const bad = await call("POST", "/api/sources", { name: "" });
    expect(bad.status).toBe(422);
    expect(findKey(bad.body, "stack")).toBeNull();
    expect(JSON.stringify(bad.body)).not.toMatch(/\bat\s+\w+.*\(.*:\d+:\d+\)/);
  });
});
