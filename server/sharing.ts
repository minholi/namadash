import { and, desc, eq } from "drizzle-orm";
import { db } from "./db";
import { conversationShares, conversations, dashboardShares, dashboards, users, type SharePermission } from "./schema";

// Compartilhamento de conversas: o dono continua sendo o único que exclui a conversa,
// mas pode dar acesso de leitura ou edição a outras contas.

export type Access = "owner" | "edit" | "view";

export async function accessTo(userId: string, conversationId: string): Promise<Access | null> {
  const [conv] = await db
    .select({ ownerId: conversations.ownerId })
    .from(conversations)
    .where(eq(conversations.id, conversationId));
  if (!conv) return null;
  if (conv.ownerId === userId) return "owner";
  const [share] = await db
    .select({ permission: conversationShares.permission })
    .from(conversationShares)
    .where(and(eq(conversationShares.conversationId, conversationId), eq(conversationShares.userId, userId)));
  if (!share) return null;
  return share.permission === "edit" ? "edit" : "view";
}

export async function listConversationShares(conversationId: string) {
  const rows = await db
    .select({
      user: { id: users.id, name: users.name, email: users.email },
      permission: conversationShares.permission,
      createdAt: conversationShares.createdAt,
    })
    .from(conversationShares)
    .innerJoin(users, eq(conversationShares.userId, users.id))
    .where(eq(conversationShares.conversationId, conversationId))
    .orderBy(users.name);
  return rows.map((row) => ({
    user: row.user,
    permission: row.permission as SharePermission,
    createdAt: row.createdAt,
  }));
}

export async function shareConversation(conversationId: string, email: string, permission: SharePermission, createdBy: string) {
  const [target] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  if (!target) throw new Error("Não existe conta com esse e-mail. Peça ao administrador para criar a pessoa primeiro.");
  const [conv] = await db.select({ ownerId: conversations.ownerId }).from(conversations).where(eq(conversations.id, conversationId));
  if (!conv) throw new Error("Conversa não encontrada.");
  if (conv.ownerId === target.id) throw new Error("A conversa já pertence a essa pessoa.");
  await db
    .insert(conversationShares)
    .values({ conversationId, userId: target.id, permission, createdBy })
    .onConflictDoUpdate({
      target: [conversationShares.conversationId, conversationShares.userId],
      set: { permission },
    });
  return { id: target.id, name: target.name, email: target.email };
}

export async function updateConversationShare(conversationId: string, userId: string, permission: SharePermission) {
  const updated = await db
    .update(conversationShares)
    .set({ permission })
    .where(and(eq(conversationShares.conversationId, conversationId), eq(conversationShares.userId, userId)))
    .returning({ userId: conversationShares.userId });
  return updated.length > 0;
}

export async function removeConversationShare(conversationId: string, userId: string) {
  const removed = await db
    .delete(conversationShares)
    .where(and(eq(conversationShares.conversationId, conversationId), eq(conversationShares.userId, userId)))
    .returning({ userId: conversationShares.userId });
  return removed.length > 0;
}

/** Acesso direto de leitura a uma dashboard, independente do acesso à conversa. */
export async function dashboardShareForUser(userId: string, dashboardId: string): Promise<"view" | null> {
  const [row] = await db
    .select({ permission: dashboardShares.permission })
    .from(dashboardShares)
    .where(and(eq(dashboardShares.dashboardId, dashboardId), eq(dashboardShares.userId, userId)));
  return row ? "view" : null;
}

export async function listDashboardShares(dashboardId: string) {
  const rows = await db
    .select({
      user: { id: users.id, name: users.name, email: users.email },
      permission: dashboardShares.permission,
      createdAt: dashboardShares.createdAt,
    })
    .from(dashboardShares)
    .innerJoin(users, eq(dashboardShares.userId, users.id))
    .where(eq(dashboardShares.dashboardId, dashboardId))
    .orderBy(users.name);
  return rows.map((row) => ({
    user: row.user,
    permission: row.permission as SharePermission,
    createdAt: row.createdAt,
  }));
}

export async function shareDashboard(dashboardId: string, email: string, createdBy: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const [target] = await db.select({ id: users.id }).from(users).where(eq(users.email, normalized));
  if (!target) throw new Error("Não existe uma conta com esse e-mail.");
  const [dash] = await db.select({ conversationId: dashboards.conversationId }).from(dashboards).where(eq(dashboards.id, dashboardId));
  if (!dash) throw new Error("Dashboard não encontrada.");
  const [conv] = await db.select({ ownerId: conversations.ownerId }).from(conversations).where(eq(conversations.id, dash.conversationId));
  if (conv?.ownerId === target.id) throw new Error("Essa pessoa já é a dona da dashboard.");
  await db
    .insert(dashboardShares)
    .values({ dashboardId, userId: target.id, permission: "view", createdBy })
    .onConflictDoUpdate({
      target: [dashboardShares.dashboardId, dashboardShares.userId],
      set: { permission: "view", createdBy },
    });
}

export async function removeDashboardShare(dashboardId: string, userId: string): Promise<boolean> {
  const rows = await db
    .delete(dashboardShares)
    .where(and(eq(dashboardShares.dashboardId, dashboardId), eq(dashboardShares.userId, userId)))
    .returning({ id: dashboardShares.id });
  return rows.length > 0;
}

export async function listSharedDashboards(userId: string) {
  const rows = await db
    .select({
      id: dashboards.id,
      title: dashboards.title,
      sourceName: dashboards.sourceName,
      createdAt: dashboards.createdAt,
      ownerId: conversations.ownerId,
    })
    .from(dashboardShares)
    .innerJoin(dashboards, eq(dashboardShares.dashboardId, dashboards.id))
    .innerJoin(conversations, eq(dashboards.conversationId, conversations.id))
    .where(eq(dashboardShares.userId, userId))
    .orderBy(desc(dashboards.createdAt));
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    sourceName: row.sourceName,
    createdAt: row.createdAt,
    ownerName: row.ownerId === userId ? "Você" : "Outra pessoa",
  }));
}
