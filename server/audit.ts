import { desc, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { logger } from "./logger";
import { auditLog } from "./schema";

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
      path: input.path,
      status: input.status ?? null,
      ip: input.ip ?? null,
      metadata: input.metadata ?? null,
    });
  } catch (e) {
    logger.error({ message: e instanceof Error ? e.message : String(e), action: input.action }, "falha ao gravar auditoria");
  }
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

export function clientIp(headers: { get: (name: string) => string | null }): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip") || null;
}
