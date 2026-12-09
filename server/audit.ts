import { isIP } from "node:net";
import { getConnInfo } from "@hono/node-server/conninfo";
import { desc, eq, lt, sql } from "drizzle-orm";
import type { Context } from "hono";
import { db } from "./db";
import { logger } from "./logger";
import { auditLog } from "./schema";
import type { AppEnv } from "./types";

/** Remove tokens de capacidade de caminhos que vão para logs e auditoria. */
export function safeLogPath(path: string): string {
  return path
    .replace(/^\/api\/invites\/[^/]+/, "/api/invites/:token")
    .replace(/^\/api\/public\/dashboards\/[^/]+/, "/api/public/dashboards/:token");
}

/** IP do proxy confiável (se configurado) ou do socket; nunca confie no header por padrão. */
export function pickClientIp(
  headers: { get: (name: string) => string | null },
  remote: string | null,
  trustProxy: boolean,
  hops = 1,
): string | null {
  if (!trustProxy) return remote;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length) {
      const hop = Math.max(1, Math.min(parts.length, Math.trunc(hops) || 1));
      const candidate = parts[parts.length - hop] ?? null;
      if (candidate && isIP(candidate)) return candidate;
    }
  }
  const real = headers.get("x-real-ip")?.trim();
  if (real && isIP(real)) return real;
  return remote;
}

export type AuditInput = {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  method: string;
  path: string;
  status?: number | null;
  ip?: string | null;
  metadata?: Record<string, unknown> | null;
};

/** Nunca deixe uma falha de auditoria derrubar a ação principal. */
export async function logAudit(input: AuditInput): Promise<void> {
  try {
    await db.insert(auditLog).values({
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? null,
      action: input.action,
      method: input.method,
      path: safeLogPath(input.path),
      status: input.status ?? null,
      ip: input.ip ?? null,
      metadata: input.metadata ?? null,
    });
  } catch (e) {
    logger.error({ message: e instanceof Error ? e.message : String(e), action: input.action }, "falha ao gravar auditoria");
  }
}

/** Remove registros de auditoria mais antigos que a retenção configurada. */
export async function pruneAudit(retentionDays: number): Promise<number> {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) return 0;
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
  const removed = await db.delete(auditLog).where(lt(auditLog.createdAt, cutoff)).returning({ id: auditLog.id });
  return removed.length;
}

export type AuditFilter = { limit: number; offset: number; action?: string };

export async function listAudit(filter: AuditFilter) {
  const where = filter.action ? eq(auditLog.action, filter.action) : undefined;
  const items = await db
    .select()
    .from(auditLog)
    .where(where)
    .orderBy(desc(auditLog.createdAt))
    .limit(filter.limit)
    .offset(filter.offset);
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(where);
  return { items, total };
}

export function clientIp(c: Context<AppEnv>): string | null {
  let remote: string | null = null;
  try {
    remote = getConnInfo(c).remote.address ?? null;
  } catch {
    remote = null;
  }
  const hops = Number(process.env.TRUST_PROXY_HOPS ?? "1");
  return pickClientIp(c.req.raw.headers, remote, process.env.TRUST_PROXY === "1", Number.isFinite(hops) ? hops : 1);
}
