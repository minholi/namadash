import { beforeAll, describe, expect, it } from "vitest";
import {
  MAX_DASHBOARDS_PER_CONVERSATION,
  MAX_DASHBOARD_SNAPSHOTS,
  publishDashboard,
  refreshDashboard,
  snapshotsOf,
} from "../../server/dashboards";
import { publicCacheBytesSize, publicCacheSize } from "../../server/public-dashboards";
import { simulated } from "../../server/sources";
import { db } from "../../server/db";
import { dashboards, messages } from "../../server/schema";
import { eq } from "drizzle-orm";
import { call, newConversation, SAMPLE, setupDb, USER } from "./fixtures";

beforeAll(setupDb);

describe("limites de dashboards e versões", () => {
  it("mantém no máximo o número configurado de versões", async () => {
    const conv = await newConversation();
    const published = await publishDashboard(conv, null, USER, SAMPLE, simulated);
    if (!published.ok) throw new Error(published.errors.join("; "));
    for (let i = 0; i < MAX_DASHBOARD_SNAPSHOTS + 3; i++) {
      await refreshDashboard(published.dashboardId, USER, {}, true, `v${i}`, simulated);
    }
    const versions = await snapshotsOf(published.dashboardId);
    expect(versions.length).toBeLessThanOrEqual(MAX_DASHBOARD_SNAPSHOTS);
  });

  it("limita a quantidade de dashboards por conversa", async () => {
    const conv = await newConversation();
    for (let i = 0; i < MAX_DASHBOARDS_PER_CONVERSATION; i++) {
      const result = await publishDashboard(conv, null, USER, { ...SAMPLE, title: `Dashboard ${i}` }, simulated);
      expect(result.ok).toBe(true);
    }
    const extra = await publishDashboard(conv, null, USER, { ...SAMPLE, title: "Dashboard extra" }, simulated);
    expect(extra.ok).toBe(false);
  });

  it("limita atualizações pelo endpoint de refresh", async () => {
    const conv = await newConversation();
    const published = await publishDashboard(conv, null, USER, SAMPLE, simulated);
    if (!published.ok) throw new Error(published.errors.join("; "));
    let last;
    for (let i = 0; i < 31; i++) {
      last = await call("POST", `/api/dashboards/${published.dashboardId}/refresh`, { save: false, params: {} });
    }
    expect(last?.status).toBe(429);
  });

  it("invalida o cache público ao apagar a dashboard", async () => {
    const conv = await newConversation();
    const published = await publishDashboard(conv, null, USER, { ...SAMPLE, refreshMinutes: 5 }, simulated);
    if (!published.ok) throw new Error(published.errors.join("; "));
    const link = await call("POST", `/api/dashboards/${published.dashboardId}/share/public`, { expiresInDays: 30 });
    expect(link.status).toBe(200);
    const token = String(link.body.url).split("/p/").pop();
    const publicView = await call("GET", `/api/public/dashboards/${token}`);
    expect(publicView.status).toBe(200);
    expect(publicCacheSize()).toBeGreaterThan(0);
    expect(publicCacheBytesSize()).toBeGreaterThan(0);
    const deleted = await call("DELETE", `/api/dashboards/${published.dashboardId}`);
    expect(deleted.status).toBe(200);
    expect(publicCacheSize()).toBe(0);
    expect(publicCacheBytesSize()).toBe(0);
  });

  it("invalida o cache público ao apagar a mensagem que publicou a dashboard", async () => {
    const conv = await newConversation();
    const [msg] = await db.insert(messages).values({ conversationId: conv, role: "assistant", content: "publicada" }).returning();
    const published = await publishDashboard(conv, msg.id, USER, { ...SAMPLE, refreshMinutes: 5 }, simulated);
    if (!published.ok) throw new Error(published.errors.join("; "));
    const link = await call("POST", `/api/dashboards/${published.dashboardId}/share/public`, { expiresInDays: 30 });
    const token = String(link.body.url).split("/p/").pop();
    expect((await call("GET", `/api/public/dashboards/${token}`)).status).toBe(200);
    expect(publicCacheSize()).toBeGreaterThan(0);
    const removed = await call("DELETE", `/api/conversations/${conv}/messages/${msg.id}`);
    expect(removed.status).toBe(200);
    expect((removed.body as { deletedDashboards: string[] }).deletedDashboards).toContain(published.dashboardId);
    expect(publicCacheSize()).toBe(0);
    expect((await db.select().from(dashboards).where(eq(dashboards.id, published.dashboardId)))).toHaveLength(0);
  });

  it("invalida o cache público ao apagar uma versão", async () => {
    const conv = await newConversation();
    const published = await publishDashboard(conv, null, USER, { ...SAMPLE, refreshMinutes: 5 }, simulated);
    if (!published.ok) throw new Error(published.errors.join("; "));
    const refreshed = await refreshDashboard(published.dashboardId, USER, {}, true, "segunda");
    const link = await call("POST", `/api/dashboards/${published.dashboardId}/share/public`, { expiresInDays: 30 });
    const token = String(link.body.url).split("/p/").pop();
    expect((await call("GET", `/api/public/dashboards/${token}`)).status).toBe(200);
    expect(publicCacheSize()).toBeGreaterThan(0);
    const removed = await call("DELETE", `/api/dashboards/${published.dashboardId}/snapshots/${refreshed.id}`);
    expect(removed.status).toBe(200);
    expect(publicCacheSize()).toBe(0);
  });

  it("invalida o cache público ao rotacionar o link", async () => {
    const conv = await newConversation();
    const published = await publishDashboard(conv, null, USER, { ...SAMPLE, refreshMinutes: 5 }, simulated);
    if (!published.ok) throw new Error(published.errors.join("; "));
    const first = await call("POST", `/api/dashboards/${published.dashboardId}/share/public`, { expiresInDays: 30 });
    const token = String(first.body.url).split("/p/").pop();
    expect((await call("GET", `/api/public/dashboards/${token}`)).status).toBe(200);
    expect(publicCacheSize()).toBeGreaterThan(0);
    const rotated = await call("POST", `/api/dashboards/${published.dashboardId}/share/public`, { expiresInDays: 30 });
    expect(rotated.status).toBe(200);
    expect(publicCacheSize()).toBe(0);
  });
});
