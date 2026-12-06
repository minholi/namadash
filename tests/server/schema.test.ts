import { beforeAll, describe, expect, it } from "vitest";
import { db, migrateDb } from "../../server/db";
import { conversations, dashboardSnapshots, dashboards } from "../../server/schema";

beforeAll(async () => {
  await migrateDb();
});

describe("schema", () => {
  it("cria a conversa com dono local e dashboard congelada por padrão", async () => {
    const [conv] = await db.insert(conversations).values({ title: "Conversa de teste" }).returning();
    expect(conv.ownerId).toBe("local");

    const [dash] = await db
      .insert(dashboards)
      .values({
        conversationId: conv.id,
        title: "Dashboard de teste",
        components: [],
        queries: [],
        paramDefs: [],
      })
      .returning();

    expect(dash.refreshMinutes).toBeNull();
    expect(dash.sourceName).toBe("simulated");
    expect(dash.createdBy).toBe("local");
  });

  it("impede duas versões com o mesmo número na mesma dashboard", async () => {
    const [conv] = await db.insert(conversations).values({ title: "Versões" }).returning();
    const [dash] = await db
      .insert(dashboards)
      .values({ conversationId: conv.id, title: "D", components: [], queries: [], paramDefs: [] })
      .returning();

    await db.insert(dashboardSnapshots).values({ dashboardId: dash.id, seq: 1, params: {}, data: {} });
    await expect(db.insert(dashboardSnapshots).values({ dashboardId: dash.id, seq: 1, params: {}, data: {} })).rejects.toThrow();
  });
});
