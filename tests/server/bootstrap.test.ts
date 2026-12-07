import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../server/db";
import { conversations, dashboards, dataSources, SIMULATED_SOURCE_ID } from "../../server/schema";
import { bootstrapSources, defaultSourceId } from "../../server/sources";
import { setupDb, USER } from "./fixtures";

// A ponte entre o `.env` antigo e o banco novo: semear a fonte e ligar o histórico a ela.

const saved = { ...process.env };

beforeAll(async () => {
  await setupDb();
});

afterAll(() => {
  process.env = { ...saved };
});

async function conversation() {
  const [row] = await db.insert(conversations).values({ ownerId: USER }).returning();
  return row.id;
}

async function dashboard(conversationId: string, sourceName: string) {
  const [row] = await db
    .insert(dashboards)
    .values({
      conversationId,
      title: `Antiga ${sourceName}`,
      components: [],
      queries: [{ id: "q", title: "Q", tool: "sql", args: { sql: "select 1" } }],
      paramDefs: [],
      sourceName,
    })
    .returning();
  return row.id;
}

describe("bootstrap das fontes", () => {
  it("semeia a Metabase do .env e liga conversas/dashboards antigos", async () => {
    const metabaseConv = await conversation();
    const metabaseDash = await dashboard(metabaseConv, "metabase");
    const legacyConv = await conversation();
    const legacyDash = await dashboard(legacyConv, "worldbank-api");
    const emptyConv = await conversation();

    process.env.DATA_SOURCE = "mcp";
    process.env.MCP_URL = "https://metabase.example.com/api/metabase-mcp";
    process.env.MCP_PROFILE = "metabase";
    process.env.MCP_AUTH = "oauth";
    await bootstrapSources();

    const rows = await db.select().from(dataSources);
    const metabase = rows.find((r) => r.origin === "env");
    expect(metabase).toMatchObject({
      name: "Metabase",
      profile: "metabase",
      auth: "oauth",
      enabled: true,
      url: "https://metabase.example.com/api/metabase-mcp",
    });
    expect(rows.filter((r) => r.id === SIMULATED_SOURCE_ID)).toHaveLength(1);

    const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, metabaseDash));
    expect(dash.sourceId).toBe(metabase!.id);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, metabaseConv));
    expect(conv.sourceId).toBe(metabase!.id);

    const legacy = rows.find((r) => r.name === "worldbank-api");
    expect(legacy).toMatchObject({ origin: "legacy", enabled: false });
    const [oldDash] = await db.select().from(dashboards).where(eq(dashboards.id, legacyDash));
    expect(oldDash.sourceId).toBe(legacy!.id);
    const [oldConv] = await db.select().from(conversations).where(eq(conversations.id, legacyConv));
    expect(oldConv.sourceId).toBe(legacy!.id);

    const [empty] = await db.select().from(conversations).where(eq(conversations.id, emptyConv));
    expect(empty.sourceId).toBe(SIMULATED_SOURCE_ID);
    expect(await defaultSourceId()).toBe(metabase!.id);
  });

  it("não duplica a fonte semeada nem reescreve a fonte de conversas novas", async () => {
    await bootstrapSources();
    const rows = await db.select().from(dataSources);
    expect(rows.filter((r) => r.origin === "env")).toHaveLength(1);

    const [conv] = await db.insert(conversations).values({ ownerId: USER, sourceId: SIMULATED_SOURCE_ID }).returning();
    await bootstrapSources();
    const [again] = await db.select().from(conversations).where(eq(conversations.id, conv.id));
    expect(again.sourceId).toBe(SIMULATED_SOURCE_ID);
  });
});
