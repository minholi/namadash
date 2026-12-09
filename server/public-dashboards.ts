import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { decrypt, encrypt } from "./crypto";
import { db } from "./db";
import { refreshDashboard } from "./dashboards";
import { logger } from "./logger";
import { dashboardPublicLinks, dashboardSnapshots, dashboards, users } from "./schema";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function publicDashboardUrl(token: string): string {
  const base = (process.env.PUBLIC_URL ?? process.env.APP_URL ?? "http://localhost:5173").replace(/\/$/, "");
  return `${base}/p/${token}`;
}

function expiry(days: number | null | undefined): Date | null {
  if (days === null || days === undefined) return null;
  return new Date(Date.now() + Math.max(1, days) * 86_400_000);
}

export async function createOrRotatePublicLink(dashboardId: string, createdBy: string, days: number | null) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const [row] = await db
    .insert(dashboardPublicLinks)
    .values({
      dashboardId,
      tokenHash: hashToken(token),
      tokenEnc: encrypt(token),
      createdBy,
      expiresAt: expiry(days),
      revokedAt: null,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: dashboardPublicLinks.dashboardId,
      set: {
        tokenHash: hashToken(token),
        tokenEnc: encrypt(token),
        createdBy,
        expiresAt: expiry(days),
        revokedAt: null,
        createdAt: now,
      },
    })
    .returning();
  clearPublicCache(dashboardId);
  return { token, url: publicDashboardUrl(token), expiresAt: row.expiresAt, createdAt: row.createdAt };
}

export async function getPublicLink(dashboardId: string) {
  const [row] = await db.select().from(dashboardPublicLinks).where(eq(dashboardPublicLinks.dashboardId, dashboardId));
  if (!row || row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt <= new Date()) return null;
  let token: string;
  try {
    token = decrypt(row.tokenEnc);
  } catch {
    return null;
  }
  return { url: publicDashboardUrl(token), expiresAt: row.expiresAt, createdAt: row.createdAt };
}

export async function revokePublicLink(dashboardId: string): Promise<boolean> {
  const rows = await db
    .update(dashboardPublicLinks)
    .set({ revokedAt: new Date() })
    .where(and(eq(dashboardPublicLinks.dashboardId, dashboardId), isNull(dashboardPublicLinks.revokedAt)))
    .returning({ id: dashboardPublicLinks.id });
  clearPublicCache(dashboardId);
  return rows.length > 0;
}

type CachedSnapshot = {
  data: Record<string, unknown[]>;
  params: Record<string, unknown>;
  errors: Record<string, string> | null;
  createdAt: Date;
};

const MAX_PUBLIC_CACHE = 50;
const configuredEntryBytes = Number(process.env.MAX_PUBLIC_CACHE_ENTRY_BYTES ?? 2 * 1024 * 1024);
const configuredTotalBytes = Number(process.env.MAX_PUBLIC_CACHE_BYTES ?? 16 * 1024 * 1024);
const MAX_PUBLIC_CACHE_ENTRY_BYTES =
  Number.isFinite(configuredEntryBytes) && configuredEntryBytes > 0 ? Math.floor(configuredEntryBytes) : 2 * 1024 * 1024;
const MAX_PUBLIC_CACHE_BYTES =
  Number.isFinite(configuredTotalBytes) && configuredTotalBytes > 0 ? Math.floor(configuredTotalBytes) : 16 * 1024 * 1024;
const MAX_PUBLIC_INFLIGHT = Math.max(1, Math.floor(MAX_PUBLIC_CACHE_BYTES / MAX_PUBLIC_CACHE_ENTRY_BYTES));
const publicCache = new Map<string, { snapshot: CachedSnapshot; fetchedAt: number; size: number }>();
let publicCacheBytes = 0;
let inflightBytes = 0;
// Dashboards cujo refresh produziu uma entrada acima do limite: não repetir a consulta
// a cada leitura; a última versão é servida até a janela expirar.
const oversizeUntil = new Map<string, number>();
const inflight = new Map<string, { epoch: number; promise: Promise<CachedSnapshot> }>();
// Invalidação é rara: uma época global basta para impedir que um refresh em voo
// repovoe o cache depois de um delete/revogação/rotação, sem mapa por dashboard.
let cacheEpoch = 0;

function cacheBytes(value: { snapshot: CachedSnapshot }) {
  return Buffer.byteLength(JSON.stringify(value.snapshot), "utf8");
}

function cachePut(dashboardId: string, value: { snapshot: CachedSnapshot; fetchedAt: number }) {
  const size = cacheBytes(value);
  // Uma entrada gigante não fica no processo; a próxima leitura pública recalcula.
  if (size > MAX_PUBLIC_CACHE_ENTRY_BYTES || size > MAX_PUBLIC_CACHE_BYTES) return;
  const previous = publicCache.get(dashboardId);
  if (previous) {
    publicCache.delete(dashboardId);
    publicCacheBytes -= previous.size;
  }
  while (publicCache.size >= MAX_PUBLIC_CACHE) {
    const oldest = publicCache.keys().next().value;
    if (oldest === undefined) break;
    const entry = publicCache.get(oldest);
    if (entry) publicCacheBytes -= entry.size;
    publicCache.delete(oldest);
  }
  while (publicCacheBytes + size > MAX_PUBLIC_CACHE_BYTES && publicCache.size > 0) {
    const oldest = publicCache.keys().next().value;
    if (oldest === undefined) break;
    const entry = publicCache.get(oldest);
    if (entry) publicCacheBytes -= entry.size;
    publicCache.delete(oldest);
  }
  publicCache.set(dashboardId, { ...value, size });
  publicCacheBytes += size;
}

/** Invalida o cache público ao apagar uma dashboard ou conversa, ou ao rotacionar o link. */
export function clearPublicCache(dashboardId: string) {
  const entry = publicCache.get(dashboardId);
  if (entry) publicCacheBytes -= entry.size;
  publicCache.delete(dashboardId);
  cacheEpoch += 1;
  inflight.delete(dashboardId);
  oversizeUntil.delete(dashboardId);
}

export function publicCacheSize() {
  return publicCache.size;
}

export function publicCacheBytesSize() {
  return publicCacheBytes;
}

function stripActions(components: unknown[]): unknown[] {
  type C = Record<string, unknown> & { id?: string; component?: string; children?: unknown[] };
  let list = components.filter((c): c is C => Boolean(c) && typeof c === "object") as C[];
  const buttons = new Set(list.filter((c) => c.component === "Button").map((c) => String(c.id)));
  list = list
    .filter((c) => !buttons.has(String(c.id)))
    .map((c) => {
      const next = { ...c };
      if (Array.isArray(next.children)) next.children = next.children.filter((id) => !buttons.has(String(id)));
      delete next.action;
      return next;
    });

  // Remove wrappers que ficaram vazios depois de tirar os botões de aprofundamento.
  let changed = true;
  while (changed) {
    changed = false;
    const empty = new Set(
      list
        .filter((c) => ["Row", "Column", "Card"].includes(String(c.component)) && Array.isArray(c.children) && c.children.length === 0)
        .map((c) => String(c.id)),
    );
    if (!empty.size) break;
    list = list
      .filter((c) => !empty.has(String(c.id)))
      .map((c) => (Array.isArray(c.children) ? { ...c, children: c.children.filter((id) => !empty.has(String(id))) } : c));
    changed = true;
  }
  return list;
}

async function refreshedSnapshot(
  dashboardId: string,
  userId: string,
  params: Record<string, unknown>,
  minutes: number,
  latestBytes: number,
): Promise<CachedSnapshot> {
  const cached = publicCache.get(dashboardId);
  if (cached && Date.now() - cached.fetchedAt < Math.max(1000, minutes * 60_000 - 1000)) return cached.snapshot;
  const running = inflight.get(dashboardId);
  if (running) return running.promise;
  if ((oversizeUntil.get(dashboardId) ?? 0) > Date.now()) {
    throw new Error("A última versão é grande demais para atualização automática; servindo a versão salva.");
  }
  // Não inicia uma atualização que já nasce acima do limite de uma entrada.
  if (latestBytes > MAX_PUBLIC_CACHE_ENTRY_BYTES) {
    throw new Error("A versão salva é grande demais para atualização automática; servindo a versão salva.");
  }
  if (inflight.size >= MAX_PUBLIC_INFLIGHT || inflightBytes + latestBytes > MAX_PUBLIC_CACHE_BYTES) {
    throw new Error("Muitas atualizações públicas grandes ao mesmo tempo. Tente de novo em instantes.");
  }
  const epoch = cacheEpoch;
  inflightBytes += latestBytes;
  let promise!: Promise<CachedSnapshot>;
  promise = refreshDashboard(dashboardId, userId, params, false)
    .then((snapshot) => {
      const value: CachedSnapshot = {
        data: snapshot.data,
        params: snapshot.params,
        errors: snapshot.errors,
        createdAt: snapshot.createdAt,
      };
      const size = cacheBytes({ snapshot: value });
      if (size > MAX_PUBLIC_CACHE_ENTRY_BYTES) {
        oversizeUntil.set(dashboardId, Date.now() + Math.max(60_000, minutes * 60_000));
        if (oversizeUntil.size > 1000) {
          const oldest = oversizeUntil.keys().next().value;
          if (oldest !== undefined) oversizeUntil.delete(oldest);
        }
      }
      // Só cacheia se nada invalidou o cache enquanto a consulta rodava.
      if (cacheEpoch === epoch) cachePut(dashboardId, { snapshot: value, fetchedAt: Date.now() });
      return value;
    })
    .finally(() => {
      inflightBytes = Math.max(0, inflightBytes - latestBytes);
      if (inflight.get(dashboardId)?.promise === promise) inflight.delete(dashboardId);
    });
  inflight.set(dashboardId, { epoch, promise });
  return promise;
}

/** Payload público: nunca inclui SQL, fonte, conversa, segredos ou histórico de versões. */
export async function publicDashboard(token: string) {
  const [link] = await db
    .select()
    .from(dashboardPublicLinks)
    .where(and(eq(dashboardPublicLinks.tokenHash, hashToken(token)), isNull(dashboardPublicLinks.revokedAt)));
  if (!link || (link.expiresAt && link.expiresAt <= new Date())) return null;

  const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, link.dashboardId));
  if (!dash) return null;
  const [latest] = await db
    .select()
    .from(dashboardSnapshots)
    .where(eq(dashboardSnapshots.dashboardId, dash.id))
    .orderBy(desc(dashboardSnapshots.seq))
    .limit(1);
  if (!latest) return null;

  let snapshot: CachedSnapshot = {
    data: latest.data,
    params: latest.params,
    errors: latest.errors,
    createdAt: latest.createdAt,
  };
  let refreshFailed = false;
  if (dash.refreshMinutes !== null) {
    try {
      const latestBytes = Buffer.byteLength(
        JSON.stringify({ data: latest.data, params: latest.params, errors: latest.errors }),
        "utf8",
      );
      snapshot = await refreshedSnapshot(dash.id, dash.createdBy, latest.params, dash.refreshMinutes, latestBytes);
    } catch (e) {
      refreshFailed = true;
      logger.warn({ dashboardId: dash.id, message: e instanceof Error ? e.message : String(e) }, "falha ao atualizar dashboard público");
    }
  }

  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const [owner] = uuid.test(dash.createdBy) ? await db.select({ name: users.name }).from(users).where(eq(users.id, dash.createdBy)) : [];

  return {
    title: dash.title,
    components: stripActions(dash.components),
    params: snapshot.params,
    data: snapshot.data,
    hasErrors: Boolean(snapshot.errors && Object.keys(snapshot.errors).length),
    dataAt: snapshot.createdAt.toISOString(),
    refreshMinutes: dash.refreshMinutes,
    ownerName: owner?.name ?? "namadash",
    expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
    refreshFailed,
  };
}
