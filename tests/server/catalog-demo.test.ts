import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { publishCatalogDemo } from "../../server/catalog-demo";
import { db } from "../../server/db";
import { dashboards, messages } from "../../server/schema";
import { simulated } from "../../server/sources";
import { call, newConversation, setupDb, USER } from "./fixtures";

beforeAll(setupDb);

const EXPECTED = [
  "Column",
  "Row",
  "Card",
  "Text",
  "Divider",
  "Button",
  "Tabs",
  "Stat",
  "Progress",
  "Insight",
  "BarChart",
  "LineChart",
  "AreaChart",
  "ComposedChart",
  "PieChart",
  "ScatterChart",
  "RadarChart",
  "FunnelChart",
  "Treemap",
  "Heatmap",
  "WaterfallChart",
  "SankeyChart",
  "BoxPlot",
  "DataTable",
];

describe("catálogo de componentes", () => {
  it("publica uma dashboard com todos os tipos de componente", async () => {
    const conv = await newConversation();
    const result = await publishCatalogDemo(conv, USER, simulated);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, result.dashboardId));
    const names = new Set((dash.components as { component: string }[]).map((c) => c.component));
    for (const name of EXPECTED) expect(names, `falta ${name}`).toContain(name);
    expect(dash.sourceName).toBe("simulated");
    expect(dash.queries).toHaveLength(15);
    expect((await db.select().from(messages).where(eq(messages.id, result.messageId)))[0].content).toContain("catálogo visual");
  });

  it("cria pelo mesmo caminho da tela", async () => {
    const conv = await newConversation();
    const r = await call("POST", `/api/conversations/${conv}/catalogo`);
    expect(r.status).toBe(200);
    expect(r.body.title).toBe("Catálogo de componentes");
    const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, r.body.dashboardId));
    expect(dash.components.length).toBeGreaterThan(30);
  });

  it("recusa uma fonte que não é simulada", async () => {
    const conv = await newConversation();
    const mcp = { ...simulated, simulated: false, kind: "mcp" as const };
    const result = await publishCatalogDemo(conv, USER, mcp);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/simulados/);
  });
});
