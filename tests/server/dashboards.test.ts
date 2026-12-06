import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { freezeDashboard, publishDashboard, refreshDashboard, snapshotsOf } from "../../server/dashboards";
import { db } from "../../server/db";
import { dashboards } from "../../server/schema";
import { newConversation, SAMPLE, setupDb, USER } from "./fixtures";

// Publicar o que a IA propõe, o intervalo de atualização e "congelar", contra os dados simulados.

beforeAll(setupDb);

const intervalOf = async (id: string) =>
  (await db.select({ m: dashboards.refreshMinutes }).from(dashboards).where(eq(dashboards.id, id)))[0].m;

async function publish(conversationId: string, extra: Record<string, unknown> = {}) {
  const r = await publishDashboard(conversationId, null, USER, { ...SAMPLE, ...extra });
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.dashboardId;
}

describe("publishDashboard", () => {
  it("salva a dashboard com a primeira versão dos números", async () => {
    const id = await publish(await newConversation());
    const versions = await snapshotsOf(id);
    expect(versions).toHaveLength(1);
    expect(versions[0].label).toBe("Geração inicial");
  });

  it("nasce congelada quando ninguém pediu atualização automática", async () => {
    expect(await intervalOf(await publish(await newConversation()))).toBeNull();
  });

  it("recusa consulta que altera dados", async () => {
    const r = await publishDashboard(await newConversation(), null, USER, {
      ...SAMPLE,
      queries: [{ id: "totais", title: "x", sql: "delete from demo.pedidos" }],
    });
    expect(r.ok).toBe(false);
  });

  it("recusa parâmetro usado no SQL sem ter sido declarado", async () => {
    const r = await publishDashboard(await newConversation(), null, USER, {
      ...SAMPLE,
      params: [],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/\{\{canal\}\}/);
  });

  it("recusa intervalo de atualização fora da lista", async () => {
    const r = await publishDashboard(await newConversation(), null, USER, { ...SAMPLE, refreshMinutes: 7 });
    expect(r.ok).toBe(false);
  });

  it("guarda o intervalo pedido pela IA", async () => {
    expect(await intervalOf(await publish(await newConversation(), { refreshMinutes: 60 }))).toBe(60);
  });

  it("ao republicar, mantém o intervalo da versão anterior, a menos que a IA peça outro", async () => {
    const conv = await newConversation();
    await publish(conv, { refreshMinutes: 15 });
    expect(await intervalOf(await publish(conv))).toBe(15);
    expect(await intervalOf(await publish(conv, { refreshMinutes: null }))).toBeNull();
    expect(await intervalOf(await publish(conv))).toBeNull();
  });
});

describe("refreshDashboard", () => {
  it("roda de novo sem salvar (prévia / atualização automática)", async () => {
    const id = await publish(await newConversation());
    const snap = await refreshDashboard(id, USER, { canal: "Parcerias" }, false);
    expect(snap.id).toBeNull();
    expect(snap.params).toEqual({ canal: "Parcerias" });
    expect(Number((snap.data.totais[0] as { pedidos: unknown }).pedidos)).toBeGreaterThan(0);
    expect(await snapshotsOf(id)).toHaveLength(1);
  });

  it("salva uma nova versão quando pedido", async () => {
    const id = await publish(await newConversation());
    const snap = await refreshDashboard(id, USER, {}, true, "Fechamento");
    expect(snap.seq).toBe(2);
    expect(snap.label).toBe("Fechamento");
  });

  it("recusa filtro com valor fora das opções", async () => {
    const id = await publish(await newConversation());
    await expect(refreshDashboard(id, USER, { canal: "Inventado" }, false)).rejects.toThrow(/Canal/);
  });
});

describe("freezeDashboard (congelar)", () => {
  it("guarda os números de agora como versão e desliga a atualização automática", async () => {
    const id = await publish(await newConversation(), { refreshMinutes: 5 });
    const snap = await freezeDashboard(id, USER, { canal: "Orgânico" });
    expect(snap.id).not.toBeNull();
    expect(snap.label).toBe("Congelada");
    expect(snap.params).toEqual({ canal: "Orgânico" });
    expect(await intervalOf(id)).toBeNull();
    expect(await snapshotsOf(id)).toHaveLength(2);
  });
});
