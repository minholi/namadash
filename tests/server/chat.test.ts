import { describe, expect, it } from "vitest";
import { prepareTools } from "../../server/chat";
import { simulated, type DataSource } from "../../server/sources";

// As ferramentas que a IA vê: só leitura, com o schema do servidor e a ferramenta de publicação.

const mcpSource: DataSource = {
  name: "mcp",
  kind: "mcp",
  auth: "none",
  simulated: false,
  sql: false,
  describe: async () => "",
  listTools: async () => [
    { name: "search", description: "busca", inputSchema: { type: "object" }, readOnly: true, queryCapable: false },
    { name: "execute_query", description: "consulta", inputSchema: { type: "object" }, readOnly: true, queryCapable: true },
    { name: "dashboard_write", description: "escrita", inputSchema: { type: "object" }, readOnly: false, queryCapable: false },
  ],
  callTool: async () => ({ columns: [], rows: [], truncated: false, tabular: false }),
  runQuery: async () => ({ columns: [], rows: [], truncated: false }),
};

describe("prepareTools", () => {
  it("na fonte simulada expõe descrever, consultar e publicar", async () => {
    const prepared = await prepareTools(simulated);
    expect(prepared.defs.map((d) => d.name)).toEqual(["describe_data", "run_query", "publish_dashboard"]);
    expect(prepared.publishKind).toBe("sql");
  });

  it("na fonte MCP expõe só leitura, renomeia com prefixo e bloqueia escrita", async () => {
    const prepared = await prepareTools(mcpSource);
    const names = prepared.defs.map((d) => d.name);
    expect(names).toContain("mcp_search");
    expect(names).toContain("mcp_execute_query");
    expect(names).not.toContain("mcp_dashboard_write");
    expect(prepared.mcpNames.get("mcp_execute_query")).toBe("execute_query");
    expect(prepared.queryTools).toEqual(["execute_query"]);
  });

  it("o schema de publicação aponta para as ferramentas de consulta", async () => {
    const prepared = await prepareTools(mcpSource);
    const publish = prepared.defs.find((d) => d.name === "publish_dashboard")!;
    const queries = (publish.input_schema.properties as Record<string, any>).queries;
    expect(queries.items.properties.tool.enum).toEqual(["execute_query"]);
    expect(publish.input_schema.required).toContain("components");
  });
});
