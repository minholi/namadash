import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { conversationShares, conversations, users, type SharePermission } from "./schema";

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
