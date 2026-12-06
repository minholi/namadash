import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createMcpSource } from "../../server/sources/mcp";

// Integração HTTP: um servidor MCP real (SDK) numa porta efêmera, consumido pelo cliente da fonte.

let http: HttpServer;
let source: ReturnType<typeof createMcpSource>;
let transport: StreamableHTTPServerTransport;
let seenAuth = "";

beforeAll(async () => {
  const server = new Server(
    { name: "http-fake", version: "1.0.0" },
    { capabilities: { tools: {} }, instructions: "Servidor de teste HTTP." },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "execute_query",
        description: "Consulta de leitura.",
        inputSchema: { type: "object", properties: { sql: { type: "string" } }, required: ["sql"] },
        annotations: { readOnlyHint: true },
      },
      {
        name: "question_write",
        description: "Escreve uma pergunta.",
        inputSchema: { type: "object", properties: {} },
        annotations: { readOnlyHint: false },
      },
    ],
  }));
  server.setRequestHandler(CallToolRequestSchema, async () => ({
    content: [],
    structuredContent: { columns: ["pedidos"], rows: [{ pedidos: 99 }] },
  }));

  transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
  await server.connect(transport);
  http = createServer(async (req, res) => {
    seenAuth = String(req.headers.authorization ?? "");
    if (req.url?.startsWith("/mcp")) {
      await transport.handleRequest(req, res);
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("porta do teste indisponível");
  source = createMcpSource({
    url: `http://127.0.0.1:${address.port}/mcp`,
    auth: "bearer",
    token: "segredo-de-teste",
  });
});

afterAll(async () => {
  await source?.close?.();
  await transport?.close().catch(() => undefined);
  await new Promise<void>((resolve) => http?.close(() => resolve()));
});

describe("fonte MCP via HTTP", () => {
  it("conecta, envia o bearer e descobre ferramentas", async () => {
    const tools = await source.listTools();
    expect(tools.map((t) => t.name)).toContain("execute_query");
    expect(tools.find((t) => t.name === "execute_query")?.readOnly).toBe(true);
    expect(tools.find((t) => t.name === "question_write")?.readOnly).toBe(false);
    expect(seenAuth).toBe("Bearer segredo-de-teste");
  });

  it("roda uma consulta e normaliza as linhas", async () => {
    const result = await source.runQuery({ id: "x", title: "X", tool: "execute_query", args: { sql: "select 1" } }, {});
    expect(result.rows).toEqual([{ pedidos: 99 }]);
  });

  it("recusa ferramenta de escrita", async () => {
    await expect(source.callTool("question_write", {})).rejects.toThrow(/escrita/);
  });
});
