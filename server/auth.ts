import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { eq, sql } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { db } from "./db";
import {
  conversations,
  dashboardSnapshots,
  dashboards,
  dataDictionaries,
  dataSources,
  messages,
  sessions,
  users,
  type UserRole,
} from "./schema";
import type { AppEnv, AuthUser } from "./types";

// Autenticação da v1: e-mail + senha, sessão em cookie HttpOnly.
// O primeiro cadastro vira administrador e herda os dados do antigo usuário local.

const scryptAsync = promisify(scrypt);
const SESSION_DAYS = 7;
const SESSION_COOKIE = "namadash_session";
const TEST_USER: AuthUser = { id: "local", name: "Teste", email: "teste@local", role: "admin" };

export type SessionUser = AuthUser;
export type AuthState = { user: AuthUser | null; hasUsers: boolean };

export function currentUser(c: Context<AppEnv>): AuthUser {
  const user = c.get("user");
  if (!user) throw new HTTPException(401, { message: "Faça login para continuar." });
  return user;
}

export function sessionUser(c: Context<AppEnv>): AuthUser | null {
  return c.get("user") ?? null;
}

export function testUser() {
  return TEST_USER;
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltText, hashText] = stored.split("$");
  if (algo !== "scrypt" || !saltText || !hashText) return false;
  const salt = Buffer.from(saltText, "base64url");
  const expected = Buffer.from(hashText, "base64url");
  const actual = (await scryptAsync(password, salt, expected.length)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function countUsers(): Promise<number> {
  const rows = await db.select({ id: users.id }).from(users);
  return rows.length;
}

function setupTokenMatches(input: string | undefined, expected: string): boolean {
  if (!input) return false;
  const actual = createHash("sha256").update(input).digest();
  const wanted = createHash("sha256").update(expected).digest();
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

export async function registerFirstUser(input: { name: string; email: string; password: string; setupToken?: string }): Promise<AuthUser> {
  const expectedSetupToken = process.env.SETUP_TOKEN;
  if (expectedSetupToken && !setupTokenMatches(input.setupToken, expectedSetupToken)) {
    throw new Error("Token de configuração inválido.");
  }
  const [existingUser] = await db.select({ id: users.id }).from(users).limit(1);
  if (existingUser) throw new Error("Já existe uma conta. Faça login.");
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    // Serializa a criação do primeiro admin mesmo com várias conexões concorrentes.
    await tx.execute(sql`select pg_advisory_xact_lock(734201)`);
    const [existing] = await tx.select({ id: users.id }).from(users).limit(1);
    if (existing) throw new Error("Já existe uma conta. Faça login.");
    const [user] = await tx
      .insert(users)
      .values({ email, name: input.name.trim(), passwordHash, role: "admin" satisfies UserRole })
      .returning();
    // Os dados da v1 anterior eram todos do usuário "local"; o primeiro admin assume esse acervo.
    await tx.update(conversations).set({ ownerId: user.id }).where(eq(conversations.ownerId, "local"));
    await tx.update(messages).set({ authorId: user.id }).where(eq(messages.authorId, "local"));
    await tx.update(dashboards).set({ createdBy: user.id }).where(eq(dashboards.createdBy, "local"));
    await tx.update(dashboardSnapshots).set({ createdBy: user.id }).where(eq(dashboardSnapshots.createdBy, "local"));
    await tx.update(dataSources).set({ createdBy: user.id }).where(eq(dataSources.createdBy, "local"));
    await tx.update(dataDictionaries).set({ createdBy: user.id }).where(eq(dataDictionaries.createdBy, "local"));
    return { id: user.id, name: user.name, email: user.email, role: user.role as UserRole };
  });
}

export type UserSummary = AuthUser & { createdAt: Date };

export async function listUsers(): Promise<UserSummary[]> {
  const rows = await db.select().from(users).orderBy(users.name);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role as UserRole,
    createdAt: row.createdAt,
  }));
}

export async function createUserByAdmin(input: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}): Promise<AuthenticatedUser> {
  const email = normalizeEmail(input.email);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing) throw new Error("Já existe uma conta com esse e-mail.");
  const passwordHash = await hashPassword(input.password);
  const [row] = await db
    .insert(users)
    .values({ email, name: input.name.trim(), passwordHash, role: input.role })
    .returning();
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role as UserRole,
    credentialVersion: row.credentialVersion,
  };
}

export async function resetUserPassword(userId: string, password: string): Promise<boolean> {
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({ passwordHash, updatedAt: new Date(), credentialVersion: sql`${users.credentialVersion} + 1` })
      .where(eq(users.id, userId))
      .returning({ id: users.id });
    if (!row) return false;
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    return true;
  });
}

export async function changeOwnPassword(userId: string, currentPassword: string, newPassword: string): Promise<number> {
  const passwordHash = await hashPassword(newPassword);
  return db.transaction(async (tx) => {
    // Trava a linha antes de conferir a senha: um reset concorrente não pode ser
    // sobrescrito pela troca que leu o hash antigo.
    const [row] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!row) throw new Error("Conta não encontrada.");
    if (!(await verifyPassword(currentPassword, row.passwordHash))) throw new Error("A senha atual está incorreta.");
    const [updated] = await tx
      .update(users)
      .set({ passwordHash, updatedAt: new Date(), credentialVersion: sql`${users.credentialVersion} + 1` })
      .where(eq(users.id, userId))
      .returning({ version: users.credentialVersion });
    if (!updated) throw new Error("Conta não encontrada.");
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    return updated.version;
  });
}

export type AuthenticatedUser = AuthUser & { credentialVersion: number };

export async function authenticate(email: string, password: string): Promise<AuthenticatedUser> {
  const [row] = await db.select().from(users).where(eq(users.email, normalizeEmail(email)));
  if (!row || !(await verifyPassword(password, row.passwordHash))) {
    throw new Error("E-mail ou senha incorretos.");
  }
  return { id: row.id, name: row.name, email: row.email, role: row.role as UserRole, credentialVersion: row.credentialVersion };
}

export async function createSession(userId: string, credentialVersion?: number): Promise<{ token: string; expiresAt: Date }> {
  let version = credentialVersion;
  if (version === undefined) {
    const [row] = await db.select({ version: users.credentialVersion }).from(users).where(eq(users.id, userId));
    if (!row) throw new Error("Conta não encontrada.");
    version = row.version;
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt, credentialVersion: version });
  return { token, expiresAt };
}

export async function getSessionUser(token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  const [row] = await db
    .select({ user: users, expiresAt: sessions.expiresAt, sessionVersion: sessions.credentialVersion })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.tokenHash, hashToken(token)));
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now() || row.sessionVersion !== row.user.credentialVersion) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    return null;
  }
  return { id: row.user.id, name: row.user.name, email: row.user.email, role: row.user.role as UserRole };
}

export async function destroySession(token: string | undefined) {
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export function sessionToken(c: Context<AppEnv>) {
  return getCookie(c, SESSION_COOKIE);
}

export function setSessionCookie(c: Context<AppEnv>, token: string, expiresAt: Date) {
  const secure = process.env.NODE_ENV === "production" || (process.env.PUBLIC_URL ?? "").startsWith("https://");
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure,
    expires: expiresAt,
  });
}

export function clearSessionCookie(c: Context<AppEnv>) {
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

// Exportados apenas para testes de unidade da senha.
export const hashPasswordForTest = hashPassword;
export const verifyPasswordForTest = verifyPassword;
