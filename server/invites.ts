import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { createUserByAdmin } from "./auth";
import { db } from "./db";
import { invites, users } from "./schema";
import type { UserRole } from "./schema";

const INVITE_DAYS = 7;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function inviteUrl(token: string): string {
  const base = (process.env.PUBLIC_URL ?? process.env.APP_URL ?? "http://localhost:5173").replace(/\/$/, "");
  return `${base}/convite/${token}`;
}

export async function createInvite(input: { email: string; role: UserRole; createdBy: string }) {
  const email = normalizeEmail(input.email);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing) throw new Error("Já existe uma conta com esse e-mail.");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  const [row] = await db
    .insert(invites)
    .values({
      tokenHash: hashToken(token),
      email,
      role: input.role,
      createdBy: input.createdBy,
      expiresAt,
    })
    .returning();
  return { token, url: inviteUrl(token), expiresAt: row.expiresAt, email, role: input.role };
}

export async function inviteInfo(token: string) {
  const [row] = await db
    .select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt })
    .from(invites)
    .where(and(eq(invites.tokenHash, hashToken(token)), isNull(invites.usedAt), gt(invites.expiresAt, new Date())));
  return row ?? null;
}

export async function acceptInvite(token: string, input: { name: string; password: string }) {
  const info = await inviteInfo(token);
  if (!info) throw new Error("Convite inválido, expirado ou já utilizado.");
  // Marca antes de criar a conta para dois cliques simultâneos não consumirem o mesmo convite.
  const [claimed] = await db
    .update(invites)
    .set({ usedAt: new Date() })
    .where(and(eq(invites.id, info.id), isNull(invites.usedAt)))
    .returning({ id: invites.id });
  if (!claimed) throw new Error("Convite inválido, expirado ou já utilizado.");
  try {
    return await createUserByAdmin({
      name: input.name,
      email: info.email,
      password: input.password,
      role: info.role as UserRole,
    });
  } catch (e) {
    await db.update(invites).set({ usedAt: null }).where(eq(invites.id, info.id));
    throw e;
  }
}
