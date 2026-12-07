import { asc, eq } from "drizzle-orm";
import { db } from "../db";
import { conversations, dashboards, dataSources, SIMULATED_SOURCE_ID } from "../schema";
import { sourceFromEnv, sourceFromRow, type SourceRow } from "./config";
import type { DataSource } from "./sql";

// Registro das fontes cadastradas. Cada fonte vira um adapter MCP (ou simulado) sob demanda;
// o cache é invalidado quando a linha muda, para uma edição na tela valer sem reiniciar o app.

type CacheEntry = { updatedAt: number; source: DataSource };
const cache = new Map<string, CacheEntry>();

export async function listSourceRows(): Promise<SourceRow[]> {
  return db.select().from(dataSources).orderBy(asc(dataSources.createdAt));
}

export async function sourceRowById(id: string): Promise<SourceRow | null> {
  const [row] = await db.select().from(dataSources).where(eq(dataSources.id, id));
  return row ?? null;
}

/** Fonte padrão para novas conversas: a semeada pelo ambiente e, depois, a primeira MCP ativa. */
export async function defaultSourceRow(): Promise<SourceRow | null> {
  const rows = await listSourceRows();
  return (
    rows.find((r) => r.enabled && r.origin === "env") ??
    rows.find((r) => r.enabled && r.kind !== "simulated") ??
    rows.find((r) => r.enabled) ??
    null
  );
}

export async function defaultSourceId(): Promise<string> {
  const row = await defaultSourceRow();
  if (!row) throw new Error("Nenhuma fonte de dados ativa.");
  return row.id;
}

export async function getSource(id: string): Promise<DataSource> {
  const row = await sourceRowById(id);
  if (!row) throw new Error("Fonte de dados não encontrada.");
  if (!row.enabled) throw new Error(`A fonte "${row.name}" está desativada.`);
  const cached = cache.get(row.id);
  if (cached && cached.updatedAt === row.updatedAt.getTime()) return cached.source;
  await closeSource(row.id);
  const source = sourceFromRow(row);
  cache.set(row.id, { updatedAt: row.updatedAt.getTime(), source });
  return source;
}

export async function defaultSource(): Promise<DataSource> {
  return getSource(await defaultSourceId());
}

/** Fecha o adapter e esquece o cache; chamar depois de editar ou excluir a fonte. */
export async function closeSource(id: string) {
  const entry = cache.get(id);
  cache.delete(id);
  await entry?.source.close?.().catch(() => undefined);
}

export async function closeAllSources() {
  await Promise.all([...cache.keys()].map((id) => closeSource(id)));
}

async function ensureSimulated() {
  await db
    .insert(dataSources)
    .values({
      id: SIMULATED_SOURCE_ID,
      name: "Dados simulados",
      kind: "simulated",
      profile: "simulated",
      auth: "none",
      enabled: true,
      origin: "builtin",
      createdBy: "system",
    })
    .onConflictDoNothing();
}

/** Aplica a fonte simulação e faz o backfill de conversas/dashboards antigos para `source_id`. */
export async function backfillSourceIds() {
  const rows = await listSourceRows();
  const simulatedRow = rows.find((r) => r.id === SIMULATED_SOURCE_ID);
  if (!simulatedRow) return;

  const byName = new Map<string, SourceRow>();
  for (const row of rows) {
    byName.set(row.name.trim().toLowerCase(), row);
    byName.set(row.profile.trim().toLowerCase(), row);
  }

  const legacy = new Map<string, SourceRow>();
  const dashRows = await db.select({ id: dashboards.id, sourceName: dashboards.sourceName, sourceId: dashboards.sourceId }).from(dashboards);
  for (const dash of dashRows) {
    // Só a primeira migração mexe: dashboards já ligados a uma fonte ficam como estão.
    if (dash.sourceId !== SIMULATED_SOURCE_ID) continue;
    const key = dash.sourceName.trim().toLowerCase();
    if (key === "simulated" || key === "simulada") continue;
    let target = byName.get(key);
    if (!target) {
      target = legacy.get(key);
      if (!target) {
        const [created] = await db
          .insert(dataSources)
          .values({
            name: dash.sourceName,
            kind: "mcp",
            profile: "legacy",
            auth: "none",
            enabled: false,
            origin: "legacy",
            createdBy: "system",
          })
          .returning();
        target = created;
        legacy.set(key, created);
        byName.set(key, created);
      }
    }
    await db.update(dashboards).set({ sourceId: target.id }).where(eq(dashboards.id, dash.id));
  }

  // Conversas sem dashboard ficam na fonte simulada; as demais herdam a fonte do dashboard mais recente.
  const allDashes = await db
    .select({ conversationId: dashboards.conversationId, sourceId: dashboards.sourceId, createdAt: dashboards.createdAt })
    .from(dashboards)
    .orderBy(asc(dashboards.createdAt));
  const latest = new Map<string, string>();
  for (const dash of allDashes) latest.set(dash.conversationId, dash.sourceId);
  const convs = await db.select({ id: conversations.id, sourceId: conversations.sourceId }).from(conversations);
  for (const conv of convs) {
    const sourceId = latest.get(conv.id);
    if (sourceId && sourceId !== SIMULATED_SOURCE_ID && conv.sourceId === SIMULATED_SOURCE_ID) {
      await db.update(conversations).set({ sourceId }).where(eq(conversations.id, conv.id));
    }
  }
}

let bootstrapped: Promise<void> | null = null;

/**
 * Primeira subida depois da atualização: garante a fonte simulada, semeia a fonte do `.env`
 * uma única vez e liga conversas/dashboards antigos à fonte certa. Depois disso o `.env`
 * não é mais consultado para cadastrar fontes.
 */
export function bootstrapSources(): Promise<void> {
  bootstrapped ??= (async () => {
    await ensureSimulated();
    const seed = sourceFromEnv();
    if (seed?.url) {
      const [existing] = await db.select().from(dataSources).where(eq(dataSources.url, seed.url));
      if (!existing) await db.insert(dataSources).values(seed);
    }
    await backfillSourceIds();
  })();
  return bootstrapped;
}
