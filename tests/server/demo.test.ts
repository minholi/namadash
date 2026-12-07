import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { demoDashboardFor, publishDemo } from "../../server/demo";
import { db } from "../../server/db";
import { conversations, dashboards, messages } from "../../server/schema";
import { simulated, type DataSource } from "../../server/sources";
import { newConversation, setupDb, USER } from "./fixtures";

beforeAll(setupDb);

const worldbank: DataSource = {
  name: "worldbank",
  kind: "mcp",
  auth: "none",
  simulated: false,
  sql: false,
  describe: async () => "",
  listTools: async () => [
    { name: "data360_get_data", description: "dados", inputSchema: { type: "object" }, readOnly: true, queryCapable: true },
    { name: "data360_search_indicators", description: "busca", inputSchema: { type: "object" }, readOnly: true, queryCapable: false },
  ],
  callTool: async () => ({ columns: [], rows: [], truncated: false, tabular: false }),
  runQuery: async (def) => {
    if (def.id === "comparacao") {
      return {
        columns: ["REF_AREA_NAME", "TIME_PERIOD", "OBS_VALUE"],
        rows: ["Brasil", "EUA", "Quênia", "Alemanha", "França", "Índia"].map((name, i) => ({
          REF_AREA_NAME: name,
          TIME_PERIOD: "2024",
          OBS_VALUE: String(1000 + i * 500),
          UNIT_MEASURE_NAME: "US$",
        })),
        truncated: false,
      };
    }
    return {
      columns: ["REF_AREA_NAME", "TIME_PERIOD", "OBS_VALUE"],
      rows: Array.from({ length: 10 }, (_, i) => ({
        REF_AREA_NAME: "Brasil",
        TIME_PERIOD: String(2024 - i),
        OBS_VALUE: String(9000 + i * 100),
        UNIT_MEASURE_NAME: "US$",
      })),
      truncated: false,
    };
  },
  probe: async () => ({ ok: true, tools: 2 }),
};

describe("demoDashboardFor", () => {
  it("usa o exemplo simulado quando a fonte é simulada", async () => {
    const demo = await demoDashboardFor(simulated);
    expect(demo?.dashboard.title).toContain("Pedidos");
  });

  it("usa o exemplo do Banco Mundial quando data360_get_data está disponível", async () => {
    const demo = await demoDashboardFor(worldbank);
    expect(demo?.dashboard.title).toContain("Banco Mundial");
    expect((demo?.dashboard.queries as { tool: string }[])[0].tool).toBe("data360_get_data");
  });

  it("não inventa exemplo para uma fonte MCP desconhecida", async () => {
    const other: DataSource = {
      ...worldbank,
      name: "outra",
      listTools: async () => [
        { name: "search", description: "busca", inputSchema: { type: "object" }, readOnly: true, queryCapable: false },
      ],
    };
    expect(await demoDashboardFor(other)).toBeNull();
  });
});

describe("publishDemo", () => {
  it("publica a dashboard do Banco Mundial, com consulta e mensagem", async () => {
    const conv = await newConversation();
    const result = await publishDemo(conv, USER, worldbank);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, result.dashboardId));
    expect(dash.title).toContain("Banco Mundial");
    expect(dash.sourceName).toBe("worldbank");
    expect(dash.queries[0]).toMatchObject({ tool: "data360_get_data" });

    const [message] = await db.select().from(messages).where(eq(messages.id, result.messageId));
    expect(message.role).toBe("assistant");
    expect(message.content).toContain("Banco Mundial");
  });

  it("publica o exemplo simulado quando a fonte é simulada", async () => {
    const conv = await newConversation();
    const result = await publishDemo(conv, USER, simulated);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, result.dashboardId));
    expect(dash.title).toContain("Pedidos");
  });

  it("recusa uma fonte sem exemplo", async () => {
    const conv = await newConversation();
    const other: DataSource = {
      ...worldbank,
      name: "outra",
      listTools: async () => [
        { name: "search", description: "busca", inputSchema: { type: "object" }, readOnly: true, queryCapable: false },
      ],
    };
    const result = await publishDemo(conv, USER, other);
    expect(result.ok).toBe(false);
    expect((await db.select().from(messages).where(eq(messages.conversationId, conv))).length).toBe(0);
    expect((await db.select().from(conversations).where(eq(conversations.id, conv))).length).toBe(1);
  });
});
