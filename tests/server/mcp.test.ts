import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createMcpSource, normalizeToolResult } from "../../server/sources/mcp";
import type { DataSource } from "../../server/sources";

// Servidor MCP falso em processo: testa descoberta, allowlist, normalização e replay sem rede.

type Fake = { client: Client; close: () => Promise<void> };

async function fakeServer(): Promise<Fake> {
  const server = new Server(
    { name: "fake-mcp", version: "1.0.0" },
    { capabilities: { tools: {} }, instructions: "Prefira execute_query antes de executar SQL." },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "browse_data",
        description: "Lista tabelas e colunas disponíveis.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
      {
        name: "execute_query",
        description: "Executa uma consulta de leitura e devolve rows.",
        inputSchema: {
          type: "object",
          properties: { sql: { type: "string" }, filtro: { type: "object" } },
          required: ["sql"],
        },
        annotations: { readOnlyHint: true },
      },
      {
        name: "text_tool",
        description: "Devolve um texto livre.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
      {
        name: "array_rows",
        description: "Devolve colunas e linhas no formato cols/rows.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
      {
        name: "empty_rows",
        description: "Devolve uma tabela vazia.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
      {
        name: "dashboard_write",
        description: "Cria uma dashboard no servidor.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: false },
      },
      {
        name: "send_alert",
        description: "Envia um alerta.",
        inputSchema: { type: "object", properties: {} },
      },
      {
        name: "broken_tool",
        description: "Sempre falha.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: true },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const a = (args ?? {}) as Record<string, unknown>;
    if (name === "browse_data") {
      return {
        content: [],
        structuredContent: { columns: ["tabela", "linhas"], rows: [{ tabela: "pedidos", linhas: 8000 }] },
      };
    }
    if (name === "execute_query") {
      const filtro = (a.filtro ?? {}) as { canal?: string };
      return {
        content: [],
        structuredContent: { columns: ["pedidos", "canal"], rows: [{ pedidos: filtro.canal ? 7 : 42, canal: filtro.canal ?? "todos" }] },
      };
    }
    if (name === "text_tool") return { content: [{ type: "text", text: "texto livre" }] };
    if (name === "array_rows") {
      return {
        content: [],
        structuredContent: { cols: [{ name: "canal" }, { name: "pedidos" }], rows: [["Orgânico", 10], ["Parcerias", 5]] },
      };
    }
    if (name === "empty_rows") {
      return { content: [], structuredContent: { columns: ["pedidos"], rows: [] } };
    }
    if (name === "broken_tool") return { content: [{ type: "text", text: "falhou de propósito" }], isError: true };
    return { content: [{ type: "text", text: `chamou ${name}` }] };
  });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "namadash-test", version: "1.0.0" });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    },
  };
}

let fake: Fake;
let source: DataSource;

beforeAll(async () => {
  fake = await fakeServer();
  source = createMcpSource({
    url: "http://fake.local/mcp",
    auth: "none",
    clientFactory: async () => fake.client,
  });
});

afterAll(async () => {
  await source.close?.();
  await fake?.close();
});

describe("descoberta e allowlist", () => {
  it("descobre as ferramentas e marca escrita como não liberada", async () => {
    const tools = await source.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.browse_data.readOnly).toBe(true);
    expect(byName.execute_query.readOnly).toBe(true);
    expect(byName.execute_query.queryCapable).toBe(true);
    expect(byName.dashboard_write.readOnly).toBe(false);
    expect(byName.send_alert.readOnly).toBe(false);
  });

  it("explica o uso e as ferramentas no texto para o modelo", async () => {
    const text = await source.describe();
    expect(text).toContain("Prefira execute_query");
    expect(text).toContain("execute_query");
    expect(text).toContain("$param");
    expect(text).not.toContain("dashboard_write");
  });

  it("testa a conexão e devolve as instruções", async () => {
    const probe = await source.probe?.();
    expect(probe?.ok).toBe(true);
    expect(probe?.tools).toBeGreaterThan(0);
    expect(probe?.instructions).toContain("execute_query");
  });
});

describe("execução de ferramentas", () => {
  it("normaliza uma tabela com columns/rows", async () => {
    const r = await source.callTool("browse_data", {});
    expect(r.columns).toEqual(["tabela", "linhas"]);
    expect(r.rows).toEqual([{ tabela: "pedidos", linhas: 8000 }]);
  });

  it("normaliza cols/rows com linhas em array", async () => {
    const r = await source.callTool("array_rows", {});
    expect(r.rows).toEqual([
      { canal: "Orgânico", pedidos: 10 },
      { canal: "Parcerias", pedidos: 5 },
    ]);
  });

  it("devolve texto quando a ferramenta não devolve tabela", async () => {
    const r = await source.callTool("text_tool", {});
    expect(r.rows).toEqual([]);
    expect(r.text).toBe("texto livre");
  });

  it("recusa ferramenta de escrita mesmo se o modelo tentar", async () => {
    await expect(source.callTool("dashboard_write", {})).rejects.toThrow(/escrita/);
    await expect(source.callTool("send_alert", {})).rejects.toThrow(/escrita/);
  });

  it("transforma erro da ferramenta em exceção", async () => {
    await expect(source.callTool("broken_tool", {})).rejects.toThrow(/falhou/);
  });
});

describe("consulta de dashboard", () => {
  it("resolve $param dentro dos argumentos e devolve tabela", async () => {
    const r = await source.runQuery(
      { id: "totais", title: "Totais", tool: "execute_query", args: { sql: "select 1", filtro: { canal: { $param: "canal" } } } },
      { canal: "Parcerias" },
    );
    expect(r.rows).toEqual([{ pedidos: 7, canal: "Parcerias" }]);
  });

  it("recusa ferramenta que não alimenta dashboards", async () => {
    await expect(source.runQuery({ id: "x", title: "X", tool: "browse_data", args: {} }, {})).rejects.toThrow(/alimentar dashboards/);
  });

  it("recusa $param que não foi informado", async () => {
    await expect(
      source.runQuery({ id: "x", title: "X", tool: "execute_query", args: { sql: "select 1", filtro: { canal: { $param: "sumiu" } } } }, {}),
    ).rejects.toThrow(/sumiu/);
  });

  it("aceita tabela vazia (filtro sem resultados)", async () => {
    const r = await source.runQuery({ id: "vazia", title: "Vazia", tool: "empty_rows", args: {} }, {});
    expect(r.rows).toEqual([]);
    expect(r.columns).toEqual(["pedidos"]);
  });
});

describe("normalizeToolResult", () => {
  it("aceita structuredContent livre", () => {
    expect(normalizeToolResult({ structuredContent: { meta: 1 } })).toMatchObject({ data: { meta: 1 }, rows: [] });
  });

  it("acha a tabela dentro de uma chave própria (groups, procurements...)", () => {
    expect(normalizeToolResult({ structuredContent: { groups: [{ país: "Brasil", valor: 1 }] } })).toMatchObject({
      columns: ["país", "valor"],
      rows: [{ país: "Brasil", valor: 1 }],
      tabular: true,
    });
  });

  it("recusa resultado com isError", () => {
    expect(() => normalizeToolResult({ isError: true, content: [{ type: "text", text: "deu erro" }] })).toThrow(/deu erro/);
  });

  it("recusa resposta grande demais", () => {
    expect(() => normalizeToolResult({ content: [{ type: "text", text: "x".repeat(1_500_001) }] })).toThrow(/grande demais/);
  });
});

describe("timeout de ferramenta MCP", () => {
  it("interrompe uma chamada que não responde", async () => {
    const fakeClient = {
      listTools: async () => ({
        tools: [{ name: "slow", description: "demora", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } }],
      }),
      callTool: (_params: unknown, _schema: unknown, options?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }),
      getInstructions: () => undefined,
      close: async () => undefined,
    } as unknown as Client;
    const slow = createMcpSource({
      url: "https://slow.example.com/mcp",
      auth: "none",
      clientFactory: async () => fakeClient,
      callTimeoutMs: 25,
    });
    await expect(slow.callTool("slow", {})).rejects.toThrow(/demorou mais/);
    await slow.close?.();
  });
});
