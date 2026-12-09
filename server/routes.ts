import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { publishCatalogDemo } from "./catalog-demo";
import { chatIsBusy, chatTurn, stopChatTurn } from "./chat";
import { publishDemo } from "./demo";
import {
  dashboardForUser,
  freezeDashboard,
  refreshDashboard,
  refreshMinutesSchema,
  snapshotsOf,
} from "./dashboards";
import { listDashboardShares, listSharedDashboards, removeDashboardShare, shareDashboard } from "./sharing";
import {
  authenticate,
  changeOwnPassword,
  clearSessionCookie,
  countUsers,
  createSession,
  createUserByAdmin,
  currentUser,
  destroySession,
  listUsers,
  registerFirstUser,
  resetUserPassword,
  sessionToken,
  sessionUser,
  setSessionCookie,
} from "./auth";
import { db } from "./db";
import { createDictionary, deleteDictionary, getDictionary, listDictionaries, updateDictionary, type DictionaryMeta } from "./dictionaries";
import { accessTo, listConversationShares, removeConversationShare, shareConversation, updateConversationShare, type Access } from "./sharing";
import { healthState } from "./health";
import { logger } from "./logger";
import { APP_NAME, APP_VERSION } from "./meta";
import { conversationShares, conversations, dashboardSnapshots, dashboards, dataSources, messages, SIMULATED_SOURCE_ID, users } from "./schema";
import {
  closeSource,
  decodeSecret,
  defaultsFor,
  defaultSourceId,
  defaultSourceRow,
  encodeSecret,
  getSource,
  listSourceRows,
  redirectUrlFor,
  sourceRowById,
  type DataSource,
  type SourceRow,
} from "./sources";
import { disconnectOAuth } from "./sources/oauth";
import { clientIp, listAudit, logAudit } from "./audit";
import { clearPublicCache, createOrRotatePublicLink, getPublicLink, publicDashboard, revokePublicLink } from "./public-dashboards";
import { acceptInvite, createInvite, inviteInfo } from "./invites";
import { BoundedMap, createRateLimit } from "./rate-limit";
import { reserveAiBudget, settleAiBudget, usageSummary } from "./usage";
import type { AppEnv } from "./types";

export const api = new OpenAPIHono<AppEnv>({
  defaultHook: (result, c) => {
    if (result.success) return;
    return c.json(
      {
        error: "Dados inválidos.",
        issues: result.error.issues.map((issue) => ({
          campo: issue.path.join(".") || "(raiz)",
          mensagem: issue.message,
        })),
      },
      422,
    );
  },
});

// ---------- schemas ----------

const HealthSchema = z.object({ ok: z.boolean(), draining: z.boolean().optional() }).openapi("Health");
const MeSchema = z.object({ id: z.string(), name: z.string() }).openapi("Me");
const ErrorSchema = z.object({ error: z.string() }).openapi("Error");

const AuthUserSchema = z
  .object({ id: z.string(), name: z.string(), email: z.string(), role: z.enum(["admin", "member"]) })
  .openapi("AuthUser");

const AuthStateSchema = z.object({ user: AuthUserSchema.nullable(), hasUsers: z.boolean() }).openapi("AuthState");

const RegisterInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(200),
    password: z.string().min(8).max(200),
    setupToken: z.string().trim().max(200).optional(),
  })
  .openapi("RegisterInput");

const LoginInput = z
  .object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) })
  .openapi("LoginInput");

const InviteInput = z
  .object({
    email: z.string().trim().email().max(200),
    role: z.enum(["admin", "member"]).default("member"),
  })
  .openapi("InviteInput");

const InviteAcceptInput = z
  .object({ name: z.string().trim().min(1).max(80), password: z.string().min(8).max(200) })
  .openapi("InviteAcceptInput");

const InviteInfoSchema = z
  .object({ email: z.string(), role: z.enum(["admin", "member"]), expiresAt: z.string() })
  .openapi("InviteInfo");

const InviteCreatedSchema = z
  .object({
    token: z.string(),
    url: z.string(),
    email: z.string(),
    role: z.enum(["admin", "member"]),
    expiresAt: z.string(),
  })
  .openapi("InviteCreated");

const InviteTokenParam = z.object({ token: z.string().min(10).max(200).openapi({ param: { name: "token", in: "path" } }) });

const UserSummarySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    role: z.enum(["admin", "member"]),
    createdAt: z.string(),
  })
  .openapi("UserSummary");

const NewUserInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(200),
    password: z.string().min(8).max(200),
    role: z.enum(["admin", "member"]).default("member"),
  })
  .openapi("NewUserInput");

const PasswordInput = z.object({ password: z.string().min(8).max(200) }).openapi("PasswordInput");
const ChangePasswordInput = z
  .object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(8).max(200) })
  .openapi("ChangePasswordInput");

const ConfigSchema = z
  .object({
    name: z.string(),
    version: z.string(),
    demo: z.boolean(),
    database: z.enum(["pglite", "postgres"]),
    source: z.object({
      kind: z.enum(["simulated", "mcp"]),
      profile: z.string(),
      auth: z.enum(["none", "bearer", "oauth"]),
      configured: z.boolean(),
      connected: z.boolean(),
    }),
  })
  .openapi("Config");

const UsageDaySchema = z
  .object({ date: z.string(), runs: z.number(), tokens: z.number(), errors: z.number(), latencyMs: z.number() })
  .openapi("UsageDay");

const AuditEntrySchema = z
  .object({
    id: z.string(),
    actorId: z.string().nullable(),
    actorEmail: z.string().nullable(),
    action: z.string(),
    method: z.string(),
    path: z.string(),
    status: z.number().nullable(),
    ip: z.string().nullable(),
    metadata: z.record(z.unknown()).nullable(),
    createdAt: z.string(),
  })
  .openapi("AuditEntry");

const AuditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
  action: z.string().trim().max(200).optional(),
});

const UsageSummarySchema = z
  .object({
    budget: z.object({ limit: z.number(), used: z.number(), remaining: z.number(), exceeded: z.boolean() }),
    today: UsageDaySchema,
    days: z.array(UsageDaySchema),
    totals: z.object({ runs: z.number(), tokens: z.number(), errors: z.number(), avgLatencyMs: z.number().nullable(), toolCalls: z.number() }),
    topConversations: z.array(
      z.object({ conversationId: z.string().nullable(), title: z.string().nullable(), runs: z.number(), tokens: z.number() }),
    ),
  })
  .openapi("UsageSummary");

const ConversationSummary = z
  .object({
    id: z.string(),
    title: z.string(),
    ownerId: z.string(),
    sourceId: z.string(),
    sourceName: z.string(),
    sourceKind: z.enum(["simulated", "mcp"]),
    access: z.enum(["owner", "edit", "view"]),
    ownerName: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi("ConversationSummary");

const ChatMessage = z
  .object({
    id: z.string(),
    role: z.string(),
    content: z.string(),
    authorId: z.string().nullable(),
    createdAt: z.string(),
  })
  .openapi("ChatMessage");

const DashboardRef = z
  .object({
    id: z.string(),
    title: z.string(),
    messageId: z.string().nullable(),
    sourceName: z.string(),
    createdAt: z.string(),
  })
  .openapi("DashboardRef");

const ConversationSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    ownerId: z.string(),
    access: z.enum(["owner", "edit", "view"]),
    canEdit: z.boolean(),
    owner: z.object({ id: z.string(), name: z.string(), email: z.string() }),
    source: z.object({ id: z.string(), name: z.string(), kind: z.enum(["simulated", "mcp"]) }),
    createdAt: z.string(),
    updatedAt: z.string(),
    messages: z.array(ChatMessage),
    dashboards: z.array(DashboardRef),
  })
  .openapi("Conversation");

const SnapshotMeta = z
  .object({
    id: z.string(),
    seq: z.number(),
    label: z.string().nullable(),
    params: z.record(z.unknown()),
    pinned: z.boolean(),
    createdBy: z.string(),
    createdAt: z.string(),
  })
  .openapi("SnapshotMeta");

const Snapshot = z
  .object({
    id: z.string().nullable(),
    seq: z.number().nullable(),
    label: z.string().nullable(),
    params: z.record(z.unknown()),
    data: z.record(z.array(z.unknown())),
    errors: z.record(z.string()).nullable(),
    pinned: z.boolean(),
    createdBy: z.string(),
    createdAt: z.string(),
  })
  .openapi("Snapshot");

const DashboardData = z
  .object({
    id: z.string(),
    conversationId: z.string(),
    title: z.string(),
    components: z.array(z.unknown()),
    paramDefs: z.array(z.unknown()),
    queries: z.array(z.object({ id: z.string(), title: z.string() })),
    sourceId: z.string(),
    sourceName: z.string(),
    access: z.enum(["owner", "edit", "view"]),
    canEdit: z.boolean(),
    simulated: z.boolean(),
    refreshMinutes: z.number().nullable(),
    snapshot: Snapshot,
    snapshots: z.array(SnapshotMeta),
  })
  .openapi("DashboardData");

const OkSchema = z.object({ ok: z.boolean() }).openapi("Ok");
const ChatStopSchema = z.object({ ok: z.boolean(), stopped: z.boolean() }).openapi("ChatStop");

const SourceTool = z
  .object({
    name: z.string(),
    description: z.string(),
    readOnly: z.boolean(),
    queryCapable: z.boolean(),
    inputSchema: z.record(z.unknown()),
  })
  .openapi("SourceTool");

const SourceInfo = z
  .object({
    id: z.string(),
    kind: z.enum(["simulated", "mcp"]),
    name: z.string(),
    profile: z.string(),
    enabled: z.boolean(),
    origin: z.string(),
    hasSecret: z.boolean(),
    auth: z.enum(["none", "bearer", "oauth"]),
    scopes: z.array(z.string()).optional(),
    simulated: z.boolean(),
    configured: z.boolean(),
    connected: z.boolean(),
    instructions: z.string().optional(),
    error: z.string().optional(),
    tools: z.array(SourceTool),
  })
  .openapi("SourceInfo");

const ProbeResult = z
  .object({
    ok: z.boolean(),
    tools: z.number(),
    instructions: z.string().optional(),
  })
  .openapi("ProbeResult");

const SourceSummary = z
  .object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(["simulated", "mcp"]),
    profile: z.string(),
    url: z.string().nullable(),
    auth: z.enum(["none", "bearer", "oauth"]),
    scopes: z.array(z.string()),
    enabled: z.boolean(),
    origin: z.string(),
    hasSecret: z.boolean(),
    isDefault: z.boolean(),
    connected: z.boolean(),
    error: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi("SourceSummary");

const SourceInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    url: z.string().trim().url().max(500),
    profile: z.enum(["metabase", "auto", "mcp", "generic"]).default("auto"),
    auth: z.enum(["none", "bearer", "oauth"]).default("none"),
    token: z.string().trim().max(4000).optional(),
    headers: z.record(z.string().max(300)).optional(),
    readTools: z.array(z.string().max(120)).max(100).optional(),
    queryTools: z.array(z.string().max(120)).max(100).optional(),
    scopes: z.string().trim().max(1000).optional(),
    enabled: z.boolean().default(true),
  })
  .openapi("SourceInput");

const SourcePatch = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    url: z.string().trim().url().max(500).optional(),
    profile: z.enum(["metabase", "auto", "mcp", "generic"]).optional(),
    auth: z.enum(["none", "bearer", "oauth"]).optional(),
    token: z.string().max(4000).optional(),
    headers: z.record(z.string().max(300)).optional(),
    clearSecret: z.boolean().optional(),
    readTools: z.array(z.string().max(120)).max(100).optional(),
    queryTools: z.array(z.string().max(120)).max(100).optional(),
    scopes: z.string().trim().max(1000).optional(),
    enabled: z.boolean().optional(),
  })
  .openapi("SourcePatch");

const DictionaryMetaSchema = z
  .object({
    id: z.string(),
    sourceId: z.string(),
    title: z.string(),
    scope: z.string().nullable(),
    active: z.boolean(),
    size: z.number(),
    createdBy: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi("DictionaryMeta");

const DictionaryDetailSchema = DictionaryMetaSchema.extend({ content: z.string() }).openapi("DictionaryDetail");

const DictionaryInput = z
  .object({
    title: z.string().trim().min(1).max(120),
    scope: z.string().trim().max(120).nullish(),
    content: z.string().min(1).max(100_000),
    active: z.boolean().default(true),
  })
  .openapi("DictionaryInput");

const DictionaryPatch = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    scope: z.string().trim().max(120).nullable().optional(),
    content: z.string().min(1).max(100_000).optional(),
    active: z.boolean().optional(),
  })
  .openapi("DictionaryPatch");

const SharePermissionSchema = z.enum(["view", "edit"]);

const ShareSummarySchema = z
  .object({
    user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
    permission: SharePermissionSchema,
    createdAt: z.string(),
  })
  .openapi("ShareSummary");

const ShareInput = z.object({ email: z.string().trim().email().max(200), permission: SharePermissionSchema.default("view") }).openapi("ShareInput");
const SharePatch = z.object({ permission: SharePermissionSchema }).openapi("SharePatch");

const DashboardShareInput = z.object({ email: z.string().trim().email().max(200) }).openapi("DashboardShareInput");
const PublicLinkInput = z
  .object({ expiresInDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.null()]).default(30) })
  .openapi("PublicLinkInput");
const PublicLinkSchema = z
  .object({ url: z.string(), expiresAt: z.string().nullable(), createdAt: z.string() })
  .openapi("PublicLink");
const DashboardShareState = z
  .object({ public: PublicLinkSchema.nullable(), users: z.array(ShareSummarySchema) })
  .openapi("DashboardShareState");
const PublicDashboardSchema = z
  .object({
    title: z.string(),
    components: z.array(z.unknown()),
    params: z.record(z.unknown()),
    data: z.record(z.array(z.unknown())),
    hasErrors: z.boolean(),
    dataAt: z.string(),
    refreshMinutes: z.number().nullable(),
    ownerName: z.string(),
    expiresAt: z.string().nullable(),
    refreshFailed: z.boolean(),
  })
  .openapi("PublicDashboard");

const LOGIN_LIMIT = 5;
const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_IP_LIMIT = Number(process.env.LOGIN_IP_LIMIT ?? 30);
const loginAttempts = new BoundedMap<{ count: number; resetAt: number }>(10_000, (entry) => entry.resetAt);
const loginIpAttempts = new BoundedMap<{ count: number; resetAt: number }>(10_000, (entry) => entry.resetAt);
const loginIpLimit = Number.isFinite(LOGIN_IP_LIMIT) && LOGIN_IP_LIMIT > 0 ? Math.floor(LOGIN_IP_LIMIT) : 30;
const dashboardRefreshLimiter = createRateLimit({
  limit: (() => {
    const value = Number(process.env.DASHBOARD_REFRESH_LIMIT ?? 30);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 30;
  })(),
  windowMs: 60_000,
});
const CHAT_RATE_LIMIT = Number(process.env.CHAT_RATE_LIMIT ?? 12);
const CHAT_RATE_WINDOW_MS = Number(process.env.CHAT_RATE_WINDOW_MS ?? 60_000);
const publicDashboardLimiter = createRateLimit({ limit: 120, windowMs: 60_000 });
const chatLimiter = createRateLimit({
  limit: Number.isFinite(CHAT_RATE_LIMIT) && CHAT_RATE_LIMIT > 0 ? CHAT_RATE_LIMIT : 12,
  windowMs: Number.isFinite(CHAT_RATE_WINDOW_MS) && CHAT_RATE_WINDOW_MS > 0 ? CHAT_RATE_WINDOW_MS : 60_000,
});

function loginKey(c: Context<AppEnv>, email: string) {
  const ip = clientIp(c) ?? "local";
  return `${ip}:${email.trim().toLowerCase()}`;
}

export function resetLoginAttemptsForTest() {
  loginAttempts.clear();
  loginIpAttempts.clear();
}

export function resetChatRateLimitForTest() {
  chatLimiter.reset();
}

const paramsError = {
  400: { description: "Pedido inválido.", content: { "application/json": { schema: ErrorSchema } } },
  404: { description: "Não encontrado.", content: { "application/json": { schema: ErrorSchema } } },
};

const IdParam = z.object({ id: z.string().uuid().openapi({ param: { name: "id", in: "path" } }) });
const UsageQuery = z.object({
  days: z.coerce.number().int().min(1).max(90).optional().default(7).openapi({ param: { name: "days", in: "query" } }),
});
const MessageParam = z.object({
  id: z.string().uuid().openapi({ param: { name: "id", in: "path" } }),
  mid: z.string().uuid().openapi({ param: { name: "mid", in: "path" } }),
});
const SnapshotParam = z.object({
  id: z.string().uuid().openapi({ param: { name: "id", in: "path" } }),
  sid: z.string().uuid().openapi({ param: { name: "sid", in: "path" } }),
});
const DictionaryParam = z.object({
  id: z.string().uuid().openapi({ param: { name: "id", in: "path" } }),
  dictId: z.string().uuid().openapi({ param: { name: "dictId", in: "path" } }),
});

const ShareParam = z.object({
  id: z.string().uuid().openapi({ param: { name: "id", in: "path" } }),
  userId: z.string().uuid().openapi({ param: { name: "userId", in: "path" } }),
});

const forbidden = { 403: { description: "Sem permissão.", content: { "application/json": { schema: ErrorSchema } } } };

const dictionaryJson = (d: DictionaryMeta) => ({ ...d, createdAt: iso(d.createdAt), updatedAt: iso(d.updatedAt) });

const iso = (d: Date) => d.toISOString();
const snapshotJson = (s: {
  id: string | null;
  seq: number | null;
  label: string | null;
  params: Record<string, unknown>;
  data: Record<string, unknown[]>;
  errors: Record<string, string> | null;
  pinned: boolean;
  createdBy: string;
  createdAt: Date;
}) => ({
  id: s.id,
  seq: s.seq,
  label: s.label,
  params: s.params,
  data: s.data,
  errors: s.errors,
  pinned: s.pinned,
  createdBy: s.createdBy,
  createdAt: iso(s.createdAt),
});

type ConversationWithAccess = typeof conversations.$inferSelect & { access: Access };

async function conversationForUser(c: { req: { param: (name: string) => string } }, userId: string): Promise<ConversationWithAccess | null> {
  const id = c.req.param("id");
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!conv) return null;
  const access = await accessTo(userId, id);
  return access ? { ...conv, access } : null;
}

const scopesOf = (row: SourceRow) => (row.scopes ?? "").split(/\s+/).filter(Boolean);

function sourceBase(row: SourceRow) {
  return {
    id: row.id,
    kind: row.kind as "simulated" | "mcp",
    name: row.name,
    profile: row.profile,
    enabled: row.enabled,
    origin: row.origin,
    hasSecret: Boolean(row.secret),
  };
}

function redactSourceUrl(value: string | null) {
  if (!value) return value;
  try {
    const url = new URL(value);
    url.username = "";
    url.password = "";
    url.search = "";
    url.pathname = "/";
    url.hash = "";
    return url.toString();
  } catch {
    return value;
  }
}

async function sourceSummary(row: SourceRow, defaultId: string | null, includeUrl = true) {
  let connected = false;
  let error: string | undefined;
  if (!row.enabled) error = "Fonte desativada.";
  else {
    try {
      const source = await getSource(row.id);
      connected = (await source.isConnected?.()) ?? true;
      if (!connected) error = row.auth === "oauth" ? "Conecte-se à fonte OAuth." : "Fonte não conectada.";
    } catch (e) {
      error = e instanceof Error ? e.message : "Fonte indisponível.";
    }
  }
  return {
    ...sourceBase(row),
    url: includeUrl ? row.url : redactSourceUrl(row.url),
    auth: row.auth as "none" | "bearer" | "oauth",
    scopes: scopesOf(row),
    isDefault: row.id === defaultId,
    connected,
    error,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/** Diagnóstico completo de uma fonte, com as ferramentas que ela expõe. */
async function sourceInfo(row: SourceRow, allowProbe = false) {
  const base = {
    ...sourceBase(row),
    auth: row.auth as "none" | "bearer" | "oauth",
    scopes: scopesOf(row),
    simulated: row.kind === "simulated",
    configured: row.kind === "simulated" || Boolean(row.url),
  };
  if (!row.enabled) return { ...base, connected: false, error: "Fonte desativada.", tools: [] };
  let source: DataSource;
  try {
    source = await getSource(row.id);
  } catch (e) {
    return { ...base, connected: false, error: e instanceof Error ? e.message : "Fonte indisponível.", tools: [] };
  }
  const connected = (await source.isConnected?.()) ?? true;
  if (!connected) {
    return {
      ...base,
      connected: false,
      error: row.auth === "oauth" ? "Conecte-se à fonte OAuth para liberar as ferramentas." : "Fonte não conectada.",
      tools: [],
    };
  }
  const tools = await source.listTools().catch(() => null);
  if (!tools) return { ...base, connected: false, error: "Não foi possível conectar à fonte de dados.", tools: [] };
  let instructions: string | undefined;
  if (allowProbe) {
    try {
      instructions = (await source.probe?.())?.instructions;
    } catch {
      // listTools já respondeu: as instruções são um extra
    }
  }
  return {
    ...base,
    connected: true,
    instructions,
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description.slice(0, 500),
      readOnly: tool.readOnly,
      queryCapable: tool.queryCapable,
      inputSchema: tool.inputSchema,
    })),
  };
}

/** Compatibilidade: as rotas /api/source falam com a fonte semeada pelo ambiente. */
async function legacySourceRow(): Promise<SourceRow | null> {
  const rows = await listSourceRows();
  return rows.find((r) => r.origin === "env" && r.enabled) ?? rows.find((r) => r.origin === "env") ?? (await defaultSourceRow());
}

function sourceErrorRedirect(reason?: string | null) {
  const text = (reason || "Login cancelado ou inválido.").slice(0, 200);
  return `/?fonte=erro&motivo=${encodeURIComponent(text)}`;
}

async function sourceForOAuth(id: string) {
  const row = await sourceRowById(id);
  if (!row) return { row: null, source: null, error: "Fonte não encontrada." };
  if (!row.enabled) return { row, source: null, error: "A fonte está desativada." };
  const source = await getSource(row.id).catch((e: unknown) => {
    return e instanceof Error ? e : new Error("Fonte indisponível.");
  });
  if (source instanceof Error) return { row, source: null, error: source.message };
  if (!source.oauth) return { row, source: null, error: "Esta fonte não usa OAuth." };
  return { row, source, error: null };
}

// ---------- sistema ----------

api.openapi(
  createRoute({
    method: "get",
    path: "/health",
    tags: ["Sistema"],
    summary: "Estado do processo",
    responses: {
      200: { description: "Pronto.", content: { "application/json": { schema: HealthSchema } } },
      503: { description: "Encerrando.", content: { "application/json": { schema: HealthSchema } } },
    },
  }),
  (c) => {
    if (healthState.draining) return c.json({ ok: false, draining: true }, 503);
    return c.json({ ok: true, draining: false }, 200);
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/me",
    tags: ["Sistema"],
    summary: "Pessoa que está usando o app",
    responses: { 200: { description: "Usuário atual.", content: { "application/json": { schema: MeSchema } } } },
  }),
  (c) => c.json(currentUser(c), 200),
);

api.openapi(
  createRoute({
    method: "get",
    path: "/auth/me",
    tags: ["Autenticação"],
    summary: "Usuário da sessão e se já existe conta",
    responses: { 200: { description: "Estado da sessão.", content: { "application/json": { schema: AuthStateSchema } } } },
  }),
  async (c) => {
    return c.json({ user: sessionUser(c), hasUsers: (await countUsers()) > 0 }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/auth/register",
    tags: ["Autenticação"],
    summary: "Cria a primeira conta de administrador",
    request: { body: { content: { "application/json": { schema: RegisterInput } } } },
    responses: {
      200: { description: "Conta criada.", content: { "application/json": { schema: z.object({ user: AuthUserSchema }) } } },
      409: { description: "Já existe uma conta.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    try {
      const user = await registerFirstUser(c.req.valid("json"));
      const session = await createSession(user.id);
      setSessionCookie(c, session.token, session.expiresAt);
      return c.json({ user }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível criar a conta." }, 409);
    }
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/auth/login",
    tags: ["Autenticação"],
    summary: "Entra com e-mail e senha",
    request: { body: { content: { "application/json": { schema: LoginInput } } } },
    responses: {
      200: { description: "Login concluído.", content: { "application/json": { schema: z.object({ user: AuthUserSchema }) } } },
      401: { description: "Credenciais inválidas.", content: { "application/json": { schema: ErrorSchema } } },
      429: { description: "Muitas tentativas.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const body = c.req.valid("json");
    const ip = clientIp(c) ?? "local";
    const now = Date.now();
    const ipAttempt = loginIpAttempts.get(ip);
    if (ipAttempt && ipAttempt.resetAt > now && ipAttempt.count >= loginIpLimit) {
      c.header("retry-after", String(Math.ceil((ipAttempt.resetAt - now) / 1000)));
      return c.json({ error: "Muitas tentativas deste endereço. Aguarde um instante." }, 429);
    }
    const key = loginKey(c, body.email);
    const attempt = loginAttempts.get(key);
    if (attempt && attempt.resetAt > now && attempt.count >= LOGIN_LIMIT) {
      const minutes = Math.ceil((attempt.resetAt - now) / 60_000);
      return c.json({ error: `Muitas tentativas. Tente de novo em ${minutes} minuto(s).` }, 429);
    }
    try {
      const authenticated = await authenticate(body.email, body.password);
      const { credentialVersion, ...user } = authenticated;
      loginAttempts.delete(key);
      const session = await createSession(user.id, credentialVersion);
      setSessionCookie(c, session.token, session.expiresAt);
      await logAudit({ actorId: user.id, actorEmail: user.email, action: "auth.login", method: "POST", path: "/api/auth/login", status: 200, ip });
      return c.json({ user }, 200);
    } catch {
      const current = loginAttempts.get(key);
      loginAttempts.set(key, {
        count: current && current.resetAt > now ? current.count + 1 : 1,
        resetAt: current && current.resetAt > now ? current.resetAt : now + LOGIN_WINDOW_MS,
      });
      const currentIp = loginIpAttempts.get(ip);
      loginIpAttempts.set(ip, {
        count: currentIp && currentIp.resetAt > now ? currentIp.count + 1 : 1,
        resetAt: currentIp && currentIp.resetAt > now ? currentIp.resetAt : now + LOGIN_WINDOW_MS,
      });
      await logAudit({
        actorEmail: body.email.trim().toLowerCase(),
        action: "auth.login_failed",
        method: "POST",
        path: "/api/auth/login",
        status: 401,
        ip,
        metadata: { reason: "credenciais" },
      });
      return c.json({ error: "E-mail ou senha incorretos." }, 401);
    }
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/auth/logout",
    tags: ["Autenticação"],
    summary: "Encerra a sessão",
    responses: { 200: { description: "Sessão encerrada.", content: { "application/json": { schema: OkSchema } } } },
  }),
  async (c) => {
    await destroySession(sessionToken(c));
    clearSessionCookie(c);
    return c.json({ ok: true }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/invites",
    tags: ["Administração"],
    summary: "Gera um convite de uso único (administrador)",
    request: { body: { content: { "application/json": { schema: InviteInput } } } },
    responses: {
      200: { description: "Convite criado; o link só aparece uma vez.", content: { "application/json": { schema: InviteCreatedSchema } } },
      409: { description: "E-mail já cadastrado.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const body = c.req.valid("json");
    try {
      const invite = await createInvite({ email: body.email, role: body.role, createdBy: user.id });
      return c.json({ ...invite, expiresAt: iso(invite.expiresAt) }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível criar o convite." }, 409);
    }
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/invites/{token}",
    tags: ["Autenticação"],
    summary: "Consulta um convite",
    request: { params: InviteTokenParam },
    responses: {
      200: { description: "Convite válido.", content: { "application/json": { schema: InviteInfoSchema } } },
      ...paramsError,
    },
  }),
  async (c) => {
    const info = await inviteInfo(c.req.valid("param").token);
    if (!info) return c.json({ error: "Convite inválido, expirado ou já utilizado." }, 404);
    return c.json({ email: info.email, role: info.role as "admin" | "member", expiresAt: iso(info.expiresAt) }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/invites/{token}/accept",
    tags: ["Autenticação"],
    summary: "Aceita o convite e cria a conta",
    request: {
      params: InviteTokenParam,
      body: { content: { "application/json": { schema: InviteAcceptInput } } },
    },
    responses: {
      200: { description: "Conta criada e sessão iniciada.", content: { "application/json": { schema: z.object({ user: AuthUserSchema }) } } },
      409: { description: "Convite inválido ou e-mail já cadastrado.", content: { "application/json": { schema: ErrorSchema } } },
      ...paramsError,
    },
  }),
  async (c) => {
    const { token } = c.req.valid("param");
    const body = c.req.valid("json");
    try {
      const { credentialVersion, ...user } = await acceptInvite(token, body);
      // A sessão nasce presa à versão da conta recém-criada: um reset entre a criação
      // e a emissão do cookie invalida esta sessão em vez de emitir uma válida.
      const session = await createSession(user.id, credentialVersion);
      setSessionCookie(c, session.token, session.expiresAt);
      await logAudit({ actorId: user.id, actorEmail: user.email, action: "auth.invite_accept", method: "POST", path: c.req.path, status: 200, ip: clientIp(c) });
      return c.json({ user }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível aceitar o convite." }, 409);
    }
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/audit",
    tags: ["Administração"],
    summary: "Registro de auditoria (administrador)",
    request: { query: AuditQuery },
    responses: {
      200: {
        description: "Ações recentes.",
        content: {
          "application/json": {
            schema: z.object({ items: z.array(AuditEntrySchema), total: z.number() }),
          },
        },
      },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const query = c.req.valid("query");
    const result = await listAudit({
      limit: query.limit ?? 50,
      offset: query.offset ?? 0,
      action: query.action,
    });
    return c.json(
      {
        items: result.items.map((item) => ({ ...item, createdAt: iso(item.createdAt) })),
        total: result.total,
      },
      200,
    );
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/admin/usage",
    tags: ["Administração"],
    summary: "Uso e custo estimado da IA (administrador)",
    request: { query: UsageQuery },
    responses: {
      200: { description: "Resumo de uso da IA.", content: { "application/json": { schema: UsageSummarySchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const { days } = c.req.valid("query");
    return c.json(await usageSummary(days ?? 7), 200);
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/users",
    tags: ["Usuários"],
    summary: "Lista as contas (administrador)",
    responses: { 200: { description: "Contas.", content: { "application/json": { schema: z.array(UserSummarySchema) } } } },
  }),
  async (c) => {
    const rows = await listUsers();
    return c.json(rows.map((u) => ({ ...u, createdAt: iso(u.createdAt) })), 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/users",
    tags: ["Usuários"],
    summary: "Cria uma conta (administrador)",
    request: { body: { content: { "application/json": { schema: NewUserInput } } } },
    responses: {
      200: { description: "Conta criada.", content: { "application/json": { schema: UserSummarySchema } } },
      409: { description: "E-mail já cadastrado.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    try {
      const user = await createUserByAdmin(c.req.valid("json"));
      const row = (await listUsers()).find((u) => u.id === user.id)!;
      return c.json({ ...row, createdAt: iso(row.createdAt) }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível criar a conta." }, 409);
    }
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/users/{id}/password",
    tags: ["Usuários"],
    summary: "Redefine a senha de uma conta (administrador)",
    request: { params: IdParam, body: { content: { "application/json": { schema: PasswordInput } } } },
    responses: {
      200: { description: "Senha redefinida.", content: { "application/json": { schema: OkSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const ok = await resetUserPassword(id, c.req.valid("json").password);
    if (!ok) return c.json({ error: "Não encontrado." }, 404);
    return c.json({ ok: true }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/auth/password",
    tags: ["Autenticação"],
    summary: "Troca a senha da própria conta",
    request: { body: { content: { "application/json": { schema: ChangePasswordInput } } } },
    responses: {
      200: { description: "Senha alterada.", content: { "application/json": { schema: OkSchema } } },
      400: { description: "Senha atual incorreta.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const body = c.req.valid("json");
    try {
      const version = await changeOwnPassword(user.id, body.currentPassword, body.newPassword);
      const session = await createSession(user.id, version);
      setSessionCookie(c, session.token, session.expiresAt);
      return c.json({ ok: true }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível alterar a senha." }, 400);
    }
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/config",
    tags: ["Sistema"],
    summary: "Configuração visível para a tela",
    responses: { 200: { description: "Configuração pública.", content: { "application/json": { schema: ConfigSchema } } } },
  }),
  async (c) => {
    const row = await defaultSourceRow();
    let kind: "simulated" | "mcp" = "simulated";
    let profile = "simulated";
    let auth: "none" | "bearer" | "oauth" = "none";
    let configured = false;
    let connected = true;
    if (row) {
      kind = row.kind as "simulated" | "mcp";
      profile = row.name;
      auth = row.auth as "none" | "bearer" | "oauth";
      configured = row.kind === "simulated" || Boolean(row.url);
      try {
        connected = (await (await getSource(row.id)).isConnected?.()) ?? true;
      } catch {
        connected = false;
      }
    }
    return c.json(
      {
        name: APP_NAME,
        version: APP_VERSION,
        demo: !process.env.OPENAI_API_KEY,
        database: (process.env.DATABASE_URL ? "postgres" : "pglite") as "postgres" | "pglite",
        source: { kind, profile, auth, configured, connected },
      },
      200,
    );
  },
);

// ---------- fontes de dados ----------

api.openapi(
  createRoute({
    method: "get",
    path: "/source",
    tags: ["Fonte"],
    summary: "Diagnóstico da fonte padrão (compatibilidade)",
    responses: {
      200: { description: "Estado da fonte e ferramentas descobertas.", content: { "application/json": { schema: SourceInfo } } },
      404: { description: "Nenhuma fonte cadastrada.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const row = await legacySourceRow();
    if (!row) return c.json({ error: "Nenhuma fonte cadastrada." }, 404);
    return c.json(await sourceInfo(row, currentUser(c).role === "admin"), 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/source/probe",
    tags: ["Fonte"],
    summary: "Testa a conexão com a fonte padrão (compatibilidade)",
    responses: {
      200: { description: "Fonte respondeu.", content: { "application/json": { schema: ProbeResult } } },
      502: { description: "Fonte não respondeu.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    try {
      const source = await getSource((await legacySourceRow())!.id);
      const result = (await source.probe?.()) ?? { ok: true, tools: (await source.listTools()).length };
      return c.json({ ok: true, tools: result.tools, instructions: result.instructions }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "A fonte não respondeu." }, 502);
    }
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/source/connect",
    tags: ["Fonte"],
    summary: "Inicia o login OAuth da fonte padrão (compatibilidade)",
    responses: {
      200: { description: "URL de consentimento.", content: { "application/json": { schema: z.object({ url: z.string() }) } } },
      400: { description: "A fonte não usa OAuth.", content: { "application/json": { schema: ErrorSchema } } },
      502: { description: "O provedor não respondeu.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const row = await legacySourceRow();
    if (!row) return c.json({ error: "Nenhuma fonte cadastrada." }, 400);
    try {
      const source = await getSource(row.id);
      if (!source.oauth) return c.json({ error: "Esta fonte não usa OAuth." }, 400);
      await closeSource(row.id);
      return c.json({ url: await source.oauth.start() }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível iniciar o login." }, 502);
    }
  },
);

api.get("/source/callback", async (c) => {
  const code = c.req.query("code");
  const state = c.req.query("state");
  const oauthError = c.req.query("error_description") ?? c.req.query("error");
  const row = await legacySourceRow();
  if (!code || !state || oauthError || !row) return c.redirect(sourceErrorRedirect(oauthError));
  try {
    const source = await getSource(row.id);
    if (!source.oauth) return c.redirect(sourceErrorRedirect("Esta fonte não usa OAuth."));
    await source.oauth.finish(code, state);
    return c.redirect("/?fonte=conectada");
  } catch (e) {
    const message = e instanceof Error ? e.message : "Falha ao concluir o login.";
    logger.warn({ sourceId: row.id, message }, "falha no callback OAuth");
    return c.redirect(sourceErrorRedirect(message));
  }
});

api.openapi(
  createRoute({
    method: "post",
    path: "/source/disconnect",
    tags: ["Fonte"],
    summary: "Desconecta a fonte padrão (compatibilidade)",
    responses: {
      200: { description: "Desconectada.", content: { "application/json": { schema: OkSchema } } },
      400: { description: "A fonte não usa OAuth.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const row = await legacySourceRow();
    if (!row) return c.json({ error: "Nenhuma fonte cadastrada." }, 400);
    const source = await getSource(row.id);
    if (!source.oauth) return c.json({ error: "Esta fonte não usa OAuth." }, 400);
    await source.oauth.disconnect();
    return c.json({ ok: true }, 200);
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/sources",
    tags: ["Fontes"],
    summary: "Lista as fontes de dados cadastradas",
    responses: { 200: { description: "Fontes.", content: { "application/json": { schema: z.array(SourceSummary) } } } },
  }),
  async (c) => {
    const rows = await listSourceRows();
    const defaultId = await defaultSourceId().catch(() => null);
    const includeUrl = currentUser(c).role === "admin";
    const items = await Promise.all(rows.map((row) => sourceSummary(row, defaultId, includeUrl)));
    return c.json(items, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/sources",
    tags: ["Fontes"],
    summary: "Cadastra uma fonte MCP",
    request: { body: { content: { "application/json": { schema: SourceInput } } } },
    responses: {
      200: { description: "Fonte criada.", content: { "application/json": { schema: SourceSummary } } },
      409: { description: "Já existe uma fonte com essa URL.", content: { "application/json": { schema: ErrorSchema } } },
      422: { description: "Dados incompletos.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const body = c.req.valid("json");
    if (body.auth === "bearer" && !body.token) return c.json({ error: "Informe o token para a autenticação Bearer." }, 422);
    const defaults = defaultsFor(body.profile);
    try {
      const [row] = await db
        .insert(dataSources)
        .values({
          name: body.name,
          kind: "mcp",
          profile: body.profile,
          url: body.url,
          auth: body.auth,
          secret: encodeSecret({ token: body.token, headers: body.headers }),
          readTools: body.readTools ?? defaults.readTools ?? null,
          queryTools: body.queryTools ?? defaults.queryTools ?? null,
          scopes: body.scopes ?? defaults.scopes ?? null,
          enabled: body.enabled,
          origin: "ui",
          createdBy: user.id,
        })
        .returning();
      return c.json(await sourceSummary(row, await defaultSourceId().catch(() => null)), 200);
    } catch (e) {
      const message = e instanceof Error && /unique|duplicate/i.test(e.message) ? "Já existe uma fonte com essa URL." : "Não foi possível cadastrar a fonte.";
      return c.json({ error: message }, 409);
    }
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/sources/{id}",
    tags: ["Fontes"],
    summary: "Detalha uma fonte e as ferramentas descobertas",
    request: { params: IdParam },
    responses: {
      200: { description: "Fonte.", content: { "application/json": { schema: SourceInfo } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const row = await sourceRowById(c.req.valid("param").id);
    if (!row) return c.json({ error: "Não encontrado." }, 404);
    return c.json(await sourceInfo(row, currentUser(c).role === "admin"), 200);
  },
);

api.openapi(
  createRoute({
    method: "patch",
    path: "/sources/{id}",
    tags: ["Fontes"],
    summary: "Edita uma fonte",
    request: { params: IdParam, body: { content: { "application/json": { schema: SourcePatch } } } },
    responses: {
      200: { description: "Fonte atualizada.", content: { "application/json": { schema: SourceSummary } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const row = await sourceRowById(c.req.valid("param").id);
    if (!row) return c.json({ error: "Não encontrado." }, 404);
    if (row.kind === "simulated") return c.json({ error: "A fonte simulada não pode ser editada." }, 400);
    const body = c.req.valid("json");
    const auth = body.auth ?? (row.auth as "none" | "bearer" | "oauth");
    const url = body.url ?? row.url;
    if (!url) return c.json({ error: "Informe a URL do servidor MCP." }, 400);
    if (auth === "bearer" && !body.token && !row.secret) return c.json({ error: "Informe o token para a autenticação Bearer." }, 400);
    const profile = body.profile ?? row.profile;
    const defaults = defaultsFor(profile);
    const secret = decodeSecret(row.secret);
    if (body.clearSecret) {
      secret.token = undefined;
      secret.headers = undefined;
    }
    if (body.token !== undefined) secret.token = body.token.trim() || undefined;
    if (body.headers !== undefined) secret.headers = Object.keys(body.headers).length ? body.headers : undefined;
    if (auth === "bearer" && !secret.token) return c.json({ error: "Informe o token para a autenticação Bearer." }, 400);

    const urlChanged = Boolean(body.url && body.url !== row.url);
    const authChanged = Boolean(body.auth && body.auth !== row.auth);
    if (row.url && (urlChanged || authChanged || body.enabled === false)) {
      await disconnectOAuth(row.url, redirectUrlFor(row));
    }

    await db
      .update(dataSources)
      .set({
        name: body.name ?? row.name,
        url,
        profile,
        auth,
        secret: encodeSecret(secret),
        readTools: body.readTools ?? (profile !== row.profile ? (defaults.readTools ?? null) : row.readTools),
        queryTools: body.queryTools ?? (profile !== row.profile ? (defaults.queryTools ?? null) : row.queryTools),
        scopes: body.scopes ?? (profile !== row.profile ? (defaults.scopes ?? null) : row.scopes),
        enabled: body.enabled ?? row.enabled,
        updatedAt: new Date(),
      })
      .where(eq(dataSources.id, row.id));
    await closeSource(row.id);
    const updated = await sourceRowById(row.id);
    return c.json(await sourceSummary(updated!, await defaultSourceId().catch(() => null)), 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/sources/{id}",
    tags: ["Fontes"],
    summary: "Exclui uma fonte sem uso",
    request: { params: IdParam },
    responses: {
      200: { description: "Fonte excluída.", content: { "application/json": { schema: OkSchema } } },
      409: { description: "Fonte embutida ou em uso.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const row = await sourceRowById(c.req.valid("param").id);
    if (!row) return c.json({ error: "Não encontrado." }, 404);
    if (row.id === SIMULATED_SOURCE_ID || row.kind === "simulated") {
      return c.json({ error: "A fonte simulada é embutida e não pode ser excluída." }, 409);
    }
    const [used] = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.sourceId, row.id)).limit(1);
    if (used) return c.json({ error: "Há conversas usando esta fonte. Desative-a em vez de excluir." }, 409);
    const [dash] = await db.select({ id: dashboards.id }).from(dashboards).where(eq(dashboards.sourceId, row.id)).limit(1);
    if (dash) return c.json({ error: "Há dashboards usando esta fonte. Desative-a em vez de excluir." }, 409);
    await closeSource(row.id);
    if (row.url) await disconnectOAuth(row.url, redirectUrlFor(row));
    await db.delete(dataSources).where(eq(dataSources.id, row.id));
    return c.json({ ok: true }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/sources/{id}/probe",
    tags: ["Fontes"],
    summary: "Testa a conexão com uma fonte",
    request: { params: IdParam },
    responses: {
      200: { description: "Fonte respondeu.", content: { "application/json": { schema: ProbeResult } } },
      502: { description: "Fonte não respondeu.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    try {
      const source = await getSource(c.req.valid("param").id);
      const result = (await source.probe?.()) ?? { ok: true, tools: (await source.listTools()).length };
      return c.json({ ok: true, tools: result.tools, instructions: result.instructions }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "A fonte não respondeu." }, 502);
    }
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/sources/{id}/connect",
    tags: ["Fontes"],
    summary: "Inicia o login OAuth de uma fonte",
    request: { params: IdParam },
    responses: {
      ...forbidden, ...paramsError,
      200: { description: "URL de consentimento.", content: { "application/json": { schema: z.object({ url: z.string() }) } } },
      400: { description: "A fonte não usa OAuth.", content: { "application/json": { schema: ErrorSchema } } },
      502: { description: "O provedor não respondeu.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const id = c.req.valid("param").id;
    const { source, error } = await sourceForOAuth(id);
    if (!source) return c.json({ error: error ?? "Fonte indisponível." }, 400);
    // Fecha o cliente antigo antes de abrir uma geração nova: requisições concorrentes
    // não podem ler a geração pós-reconnect e gravar tokens da conexão anterior.
    await closeSource(id);
    try {
      return c.json({ url: await source.oauth!.start() }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível iniciar o login." }, 502);
    }
  },
);

api.get("/sources/:id/oauth/callback", async (c) => {
  const code = c.req.query("code");
  const state = c.req.query("state");
  const oauthError = c.req.query("error_description") ?? c.req.query("error");
  if (!code || !state || oauthError) return c.redirect(sourceErrorRedirect(oauthError));
  const { source, error } = await sourceForOAuth(c.req.param("id"));
  if (!source?.oauth) return c.redirect(sourceErrorRedirect(error));
  try {
    await source.oauth.finish(code, state);
    return c.redirect("/?fonte=conectada");
  } catch (e) {
    const message = e instanceof Error ? e.message : "Falha ao concluir o login.";
    logger.warn({ sourceId: c.req.param("id"), message }, "falha no callback OAuth");
    return c.redirect(sourceErrorRedirect(message));
  }
});

api.openapi(
  createRoute({
    method: "post",
    path: "/sources/{id}/disconnect",
    tags: ["Fontes"],
    summary: "Desconecta o OAuth de uma fonte",
    request: { params: IdParam },
    responses: {
      ...forbidden, ...paramsError,
      200: { description: "Desconectada.", content: { "application/json": { schema: OkSchema } } },
      400: { description: "A fonte não usa OAuth.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    const { source, error } = await sourceForOAuth(c.req.valid("param").id);
    if (!source) return c.json({ error: error ?? "Fonte indisponível." }, 400);
    await source.oauth!.disconnect();
    return c.json({ ok: true }, 200);
  },
);

// ---------- dicionários de dados ----------

api.openapi(
  createRoute({
    method: "get",
    path: "/sources/{id}/dictionaries",
    tags: ["Dicionários"],
    summary: "Lista os dicionários de uma fonte",
    request: { params: IdParam },
    responses: {
      200: { description: "Dicionários.", content: { "application/json": { schema: z.array(DictionaryMetaSchema) } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const source = await sourceRowById(c.req.valid("param").id);
    if (!source) return c.json({ error: "Não encontrado." }, 404);
    const rows = await listDictionaries(source.id);
    return c.json(rows.map(dictionaryJson), 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/sources/{id}/dictionaries",
    tags: ["Dicionários"],
    summary: "Cria um dicionário Markdown para a fonte",
    request: { params: IdParam, body: { content: { "application/json": { schema: DictionaryInput } } } },
    responses: {
      200: { description: "Dicionário criado.", content: { "application/json": { schema: DictionaryMetaSchema } } },
      409: { description: "Já existe um dicionário com esse título.", content: { "application/json": { schema: ErrorSchema } } },
      422: { description: "Conteúdo inválido.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const source = await sourceRowById(c.req.valid("param").id);
    if (!source) return c.json({ error: "Não encontrado." }, 404);
    try {
      const doc = await createDictionary(source.id, c.req.valid("json"), user.id);
      return c.json(dictionaryJson(doc), 200);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Não foi possível criar o dicionário.";
      return c.json({ error: message }, /Já existe/.test(message) ? 409 : 422);
    }
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/sources/{id}/dictionaries/{dictId}",
    tags: ["Dicionários"],
    summary: "Abre um dicionário com o conteúdo",
    request: { params: DictionaryParam },
    responses: {
      200: { description: "Dicionário.", content: { "application/json": { schema: DictionaryDetailSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const { id, dictId } = c.req.valid("param");
    const row = await getDictionary(id, dictId);
    if (!row) return c.json({ error: "Não encontrado." }, 404);
    return c.json({ ...dictionaryJson({ ...row, size: row.content.length }), content: row.content }, 200);
  },
);

api.openapi(
  createRoute({
    method: "patch",
    path: "/sources/{id}/dictionaries/{dictId}",
    tags: ["Dicionários"],
    summary: "Edita ou ativa/desativa um dicionário",
    request: { params: DictionaryParam, body: { content: { "application/json": { schema: DictionaryPatch } } } },
    responses: {
      200: { description: "Dicionário atualizado.", content: { "application/json": { schema: DictionaryMetaSchema } } },
      409: { description: "Já existe um dicionário com esse título.", content: { "application/json": { schema: ErrorSchema } } },
      422: { description: "Conteúdo inválido.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const { id, dictId } = c.req.valid("param");
    try {
      const doc = await updateDictionary(id, dictId, c.req.valid("json"));
      if (!doc) return c.json({ error: "Não encontrado." }, 404);
      return c.json(dictionaryJson(doc), 200);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Não foi possível salvar o dicionário.";
      return c.json({ error: message }, /Já existe/.test(message) ? 409 : 422);
    }
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/sources/{id}/dictionaries/{dictId}",
    tags: ["Dicionários"],
    summary: "Apaga um dicionário",
    request: { params: DictionaryParam },
    responses: {
      200: { description: "Apagado.", content: { "application/json": { schema: OkSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const { id, dictId } = c.req.valid("param");
    const deleted = await deleteDictionary(id, dictId);
    if (!deleted) return c.json({ error: "Não encontrado." }, 404);
    return c.json({ ok: true }, 200);
  },
);

// ---------- conversas ----------

api.openapi(
  createRoute({
    method: "get",
    path: "/conversations",
    tags: ["Conversas"],
    summary: "Lista as conversas da pessoa",
    responses: {
      200: { description: "Conversas.", content: { "application/json": { schema: z.array(ConversationSummary) } } },
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const owned = await db
      .select({ conv: conversations, sourceName: dataSources.name, sourceKind: dataSources.kind })
      .from(conversations)
      .innerJoin(dataSources, eq(conversations.sourceId, dataSources.id))
      .where(eq(conversations.ownerId, user.id));
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const shared = uuid.test(user.id)
      ? await db
          .select({ conv: conversations, sourceName: dataSources.name, sourceKind: dataSources.kind, permission: conversationShares.permission })
          .from(conversationShares)
          .innerJoin(conversations, eq(conversationShares.conversationId, conversations.id))
          .innerJoin(dataSources, eq(conversations.sourceId, dataSources.id))
          .where(eq(conversationShares.userId, user.id))
      : [];

    const ownerIds = [...new Set([...owned, ...shared].map((row) => row.conv.ownerId))].filter((id) => uuid.test(id));
    const owners = ownerIds.length ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ownerIds)) : [];
    const ownerName = new Map(owners.map((owner) => [owner.id, owner.name]));

    const rows = [
      ...owned.map(({ conv, sourceName, sourceKind }) => ({ conv, sourceName, sourceKind, access: "owner" as const })),
      ...shared.map(({ conv, sourceName, sourceKind, permission }) => ({
        conv,
        sourceName,
        sourceKind,
        access: permission === "edit" ? ("edit" as const) : ("view" as const),
      })),
    ].sort((a, b) => b.conv.updatedAt.getTime() - a.conv.updatedAt.getTime());

    return c.json(
      rows.map(({ conv, sourceName, sourceKind, access }) => ({
        id: conv.id,
        title: conv.title,
        ownerId: conv.ownerId,
        ownerName: ownerName.get(conv.ownerId) ?? (conv.ownerId === user.id ? user.name : "Outra pessoa"),
        sourceId: conv.sourceId,
        sourceName,
        sourceKind: sourceKind as "simulated" | "mcp",
        access,
        createdAt: iso(conv.createdAt),
        updatedAt: iso(conv.updatedAt),
      })),
      200,
    );
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/conversations",
    tags: ["Conversas"],
    summary: "Cria uma conversa em uma fonte",
    responses: {
      200: {
        description: "Conversa criada.",
        content: { "application/json": { schema: z.object({ id: z.string(), sourceId: z.string() }) } },
      },
      422: { description: "Fonte inválida.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const raw = await c.req.json().catch(() => ({}));
    const parsed = z.object({ sourceId: z.string().uuid().optional() }).safeParse(raw ?? {});
    if (!parsed.success) return c.json({ error: "Fonte inválida." }, 422);
    const sourceId = parsed.data.sourceId ?? (await defaultSourceId());
    const row = await sourceRowById(sourceId);
    if (!row) return c.json({ error: "Fonte não encontrada." }, 404);
    if (!row.enabled) return c.json({ error: "A fonte está desativada." }, 400);
    const [conv] = await db.insert(conversations).values({ ownerId: user.id, sourceId: row.id }).returning();
    return c.json({ id: conv.id, sourceId: conv.sourceId }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/conversations/{id}/demo",
    tags: ["Conversas"],
    summary: "Cria uma dashboard de exemplo para a fonte conectada",
    request: { params: IdParam },
    responses: {
      200: {
        description: "Exemplo criado.",
        content: {
          "application/json": {
            schema: z.object({ ok: z.boolean(), dashboardId: z.string(), title: z.string(), messageId: z.string() }),
          },
        },
      },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta conversa." }, 403);
    let source: DataSource;
    try {
      source = await getSource(conv.sourceId);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Fonte indisponível." }, 400);
    }
    const result = await publishDemo(conv.id, user.id, source);
    if (!result.ok) return c.json({ error: result.errors.join("; ") }, 400);
    return c.json({ ok: true, dashboardId: result.dashboardId, title: result.title, messageId: result.messageId }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/conversations/{id}/catalogo",
    tags: ["Conversas"],
    summary: "Cria a dashboard de catálogo de componentes",
    request: { params: IdParam },
    responses: {
      200: {
        description: "Catálogo criado.",
        content: {
          "application/json": {
            schema: z.object({ ok: z.boolean(), dashboardId: z.string(), title: z.string(), messageId: z.string() }),
          },
        },
      },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta conversa." }, 403);
    let source: DataSource;
    try {
      source = await getSource(conv.sourceId);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Fonte indisponível." }, 400);
    }
    const result = await publishCatalogDemo(conv.id, user.id, source);
    if (!result.ok) return c.json({ error: result.errors.join("; ") }, 400);
    return c.json({ ok: true, dashboardId: result.dashboardId, title: result.title, messageId: result.messageId }, 200);
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/conversations/{id}/shares",
    tags: ["Compartilhamento"],
    summary: "Lista quem tem acesso à conversa (dono)",
    request: { params: IdParam },
    responses: {
      200: { description: "Compartilhamentos.", content: { "application/json": { schema: z.array(ShareSummarySchema) } } },
      ...forbidden,
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    const shares = await listConversationShares(conv.id);
    return c.json(shares.map((s) => ({ ...s, createdAt: iso(s.createdAt) })), 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/conversations/{id}/shares",
    tags: ["Compartilhamento"],
    summary: "Compartilha a conversa com uma conta (dono)",
    request: { params: IdParam, body: { content: { "application/json": { schema: ShareInput } } } },
    responses: {
      200: { description: "Compartilhamentos atualizados.", content: { "application/json": { schema: z.array(ShareSummarySchema) } } },
      ...forbidden,
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    const body = c.req.valid("json");
    try {
      await shareConversation(conv.id, body.email, body.permission, user.id);
      const shares = await listConversationShares(conv.id);
      return c.json(shares.map((s) => ({ ...s, createdAt: iso(s.createdAt) })), 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível compartilhar." }, 400);
    }
  },
);

api.openapi(
  createRoute({
    method: "patch",
    path: "/conversations/{id}/shares/{userId}",
    tags: ["Compartilhamento"],
    summary: "Muda a permissão de uma pessoa (dono)",
    request: { params: ShareParam, body: { content: { "application/json": { schema: SharePatch } } } },
    responses: {
      200: { description: "Compartilhamentos atualizados.", content: { "application/json": { schema: z.array(ShareSummarySchema) } } },
      ...forbidden,
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    const { userId } = c.req.valid("param");
    const ok = await updateConversationShare(conv.id, userId, c.req.valid("json").permission);
    if (!ok) return c.json({ error: "Não encontrado." }, 404);
    const shares = await listConversationShares(conv.id);
    return c.json(shares.map((s) => ({ ...s, createdAt: iso(s.createdAt) })), 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/conversations/{id}/shares/{userId}",
    tags: ["Compartilhamento"],
    summary: "Remove o acesso de uma pessoa (dono)",
    request: { params: ShareParam },
    responses: {
      200: { description: "Compartilhamentos atualizados.", content: { "application/json": { schema: z.array(ShareSummarySchema) } } },
      ...forbidden,
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    const { userId } = c.req.valid("param");
    const ok = await removeConversationShare(conv.id, userId);
    if (!ok) return c.json({ error: "Não encontrado." }, 404);
    const shares = await listConversationShares(conv.id);
    return c.json(shares.map((s) => ({ ...s, createdAt: iso(s.createdAt) })), 200);
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/conversations/{id}",
    tags: ["Conversas"],
    summary: "Abre uma conversa com mensagens e dashboards",
    request: { params: IdParam },
    responses: {
      200: { description: "Conversa.", content: { "application/json": { schema: ConversationSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    const [source] = await db.select().from(dataSources).where(eq(dataSources.id, conv.sourceId));
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const [owner] = uuid.test(conv.ownerId)
      ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, conv.ownerId))
      : [];
    if (!source) return c.json({ error: "Fonte não encontrada." }, 404);

    const msgs = await db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        authorId: messages.authorId,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.conversationId, conv.id))
      .orderBy(asc(messages.createdAt));

    const dashs = await db
      .select({
        id: dashboards.id,
        title: dashboards.title,
        messageId: dashboards.messageId,
        sourceName: dashboards.sourceName,
        createdAt: dashboards.createdAt,
      })
      .from(dashboards)
      .where(eq(dashboards.conversationId, conv.id))
      .orderBy(desc(dashboards.createdAt));

    return c.json(
      {
        id: conv.id,
        title: conv.title,
        ownerId: conv.ownerId,
        access: conv.access,
        canEdit: conv.access !== "view",
        owner: owner ?? { id: conv.ownerId, name: "Outra pessoa", email: "" },
        source: { id: source.id, name: source.name, kind: source.kind as "simulated" | "mcp" },
        createdAt: iso(conv.createdAt),
        updatedAt: iso(conv.updatedAt),
        messages: msgs.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          authorId: m.authorId,
          createdAt: iso(m.createdAt),
        })),
        dashboards: dashs.map((d) => ({
          id: d.id,
          title: d.title,
          messageId: d.messageId,
          sourceName: d.sourceName,
          createdAt: iso(d.createdAt),
        })),
      },
      200,
    );
  },
);

api.openapi(
  createRoute({
    method: "patch",
    path: "/conversations/{id}",
    tags: ["Conversas"],
    summary: "Renomeia uma conversa",
    request: {
      params: IdParam,
      body: { content: { "application/json": { schema: z.object({ title: z.string().trim().min(1).max(120) }) } } },
    },
    responses: { 200: { description: "Renomeada.", content: { "application/json": { schema: OkSchema } } }, ...forbidden, ...paramsError },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta conversa." }, 403);
    const body = c.req.valid("json");
    await db.update(conversations).set({ title: body.title, updatedAt: new Date() }).where(eq(conversations.id, conv.id));
    return c.json({ ok: true }, 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/conversations/{id}",
    tags: ["Conversas"],
    summary: "Apaga a conversa com tudo dentro",
    request: { params: IdParam },
    responses: { 200: { description: "Apagada.", content: { "application/json": { schema: OkSchema } } }, ...forbidden, ...paramsError },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access !== "owner") return c.json({ error: "Só o dono pode apagar a conversa." }, 403);
    const linkedDashboards = await db.select({ id: dashboards.id }).from(dashboards).where(eq(dashboards.conversationId, conv.id));
    await db.delete(conversations).where(eq(conversations.id, conv.id));
    for (const linked of linkedDashboards) clearPublicCache(linked.id);
    return c.json({ ok: true }, 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/conversations/{id}/messages/{mid}",
    tags: ["Conversas"],
    summary: "Apaga uma mensagem",
    request: { params: MessageParam },
    responses: {
      200: {
        description: "Apagada.",
        content: { "application/json": { schema: z.object({ ok: z.boolean(), deletedDashboards: z.array(z.string()) }) } },
      },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta conversa." }, 403);
    const { mid } = c.req.valid("param");
    const removed = await db
      .delete(messages)
      .where(and(eq(messages.id, mid), eq(messages.conversationId, conv.id)))
      .returning({ id: messages.id });
    if (!removed.length) return c.json({ error: "Não encontrado." }, 404);
    const gone = await db
      .delete(dashboards)
      .where(and(eq(dashboards.messageId, mid), eq(dashboards.conversationId, conv.id)))
      .returning({ id: dashboards.id });
    for (const deleted of gone) clearPublicCache(deleted.id);
    await db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, conv.id));
    return c.json({ ok: true, deletedDashboards: gone.map((d) => d.id) }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/conversations/{id}/messages",
    tags: ["Conversas"],
    summary: "Conversa com a IA (streaming SSE)",
    request: {
      params: IdParam,
      body: { content: { "application/json": { schema: z.object({ text: z.string().trim().min(1).max(4000) }) } } },
    },
    responses: {
      200: { description: "Fluxo de eventos (text, status, dashboard, error, done).", content: { "text/event-stream": { schema: z.string() } } },
      409: { description: "Já existe uma resposta em andamento.", content: { "application/json": { schema: ErrorSchema } } },
      429: { description: "Limite de uso ou de frequência atingido.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta conversa." }, 403);
    const rate = chatLimiter.check(`${user.id}:${conv.id}`);
    if (!rate.ok) {
      c.header("retry-after", String(Math.ceil(rate.retryAfterMs / 1000)));
      return c.json({ error: "Muitas mensagens em pouco tempo. Aguarde um instante e tente de novo." }, 429);
    }
    if (chatIsBusy(conv.id)) return c.json({ error: "Já existe uma resposta em andamento nesta conversa. Pare a geração atual antes de enviar outra mensagem." }, 409);
    const body = c.req.valid("json");
    const admission = process.env.OPENAI_API_KEY ? await reserveAiBudget() : ({ ok: true, reservation: null } as const);
    if (!admission.ok) {
      return c.json(
        { error: `O limite diário de uso da IA foi atingido (${admission.budget.used.toLocaleString("pt-BR")} de ${admission.budget.limit.toLocaleString("pt-BR")} tokens). Tente novamente amanhã ou peça ao administrador para aumentar o limite.` },
        429,
      );
    }
    const signal = c.req.raw.signal;
    return streamSSE(c, async (stream) => {
      let queue: Promise<unknown> = Promise.resolve();
      try {
        await chatTurn(
          conv.id,
          user.id,
          body.text,
          (event) => {
            queue = queue.then(() => stream.writeSSE({ event: event.type, data: JSON.stringify(event) })).catch(() => undefined);
          },
          signal,
          admission.reservation,
        );
      } finally {
        if (admission.reservation) settleAiBudget(admission.reservation.id);
        await queue;
      }
    });
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/conversations/{id}/stop",
    tags: ["Conversas"],
    summary: "Interrompe a resposta da IA em andamento",
    request: { params: IdParam },
    responses: {
      200: { description: "Resposta interrompida (ou já concluída).", content: { "application/json": { schema: ChatStopSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await conversationForUser(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    if (conv.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta conversa." }, 403);
    return c.json({ ok: true, stopped: stopChatTurn(conv.id) }, 200);
  },
);

// ---------- dashboards ----------

api.openapi(
  createRoute({
    method: "get",
    path: "/dashboards/shared",
    tags: ["Compartilhamento"],
    summary: "Dashboards compartilhadas com a pessoa",
    responses: {
      200: {
        description: "Dashboards com acesso de leitura.",
        content: {
          "application/json": {
            schema: z.object({
              items: z.array(z.object({ id: z.string(), title: z.string(), sourceName: z.string(), createdAt: z.string(), ownerName: z.string() })),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const items = await listSharedDashboards(user.id);
    return c.json({ items: items.map((item) => ({ ...item, createdAt: iso(item.createdAt) })) }, 200);
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/public/dashboards/{token}",
    tags: ["Compartilhamento"],
    summary: "Dashboard acessível por link público",
    request: { params: z.object({ token: z.string().min(10).max(200).openapi({ param: { name: "token", in: "path" } }) }) },
    responses: {
      200: { description: "Dashboard pública.", content: { "application/json": { schema: PublicDashboardSchema } } },
      429: { description: "Muitas leituras.", content: { "application/json": { schema: ErrorSchema } } },
      ...paramsError,
    },
  }),
  async (c) => {
    const { token } = c.req.valid("param");
    const ip = clientIp(c) ?? "local";
    const limit = publicDashboardLimiter.check(`${ip}:${token.slice(0, 16)}`);
    if (!limit.ok) return c.json({ error: "Muitas leituras deste link. Aguarde um instante." }, 429);
    const data = await publicDashboard(token);
    if (!data) return c.json({ error: "Link inválido, expirado ou revogado." }, 404);
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("Cache-Control", "no-store");
    return c.json(data, 200);
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/dashboards/{id}",
    tags: ["Dashboards"],
    summary: "Abre uma dashboard e a versão pedida (ou a mais recente)",
    request: { params: IdParam },
    responses: {
      200: { description: "Dashboard.", content: { "application/json": { schema: DashboardData } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);

    const wanted = z.string().uuid().safeParse(c.req.query("snapshot"));
    const [snap] = wanted.success
      ? await db
          .select()
          .from(dashboardSnapshots)
          .where(and(eq(dashboardSnapshots.id, wanted.data), eq(dashboardSnapshots.dashboardId, dash.id)))
      : await db
          .select()
          .from(dashboardSnapshots)
          .where(eq(dashboardSnapshots.dashboardId, dash.id))
          .orderBy(desc(dashboardSnapshots.seq))
          .limit(1);
    if (!snap) return c.json({ error: "Não encontrado." }, 404);
    const source = await getSource(dash.sourceId).catch(() => null);

    return c.json(
      {
        id: dash.id,
        conversationId: dash.conversationId,
        title: dash.title,
        components: dash.components,
        paramDefs: dash.paramDefs,
        queries: dash.queries.map((q) => ({ id: q.id, title: q.title })),
        sourceId: dash.sourceId,
        sourceName: dash.sourceName,
        access: dash.access,
        canEdit: dash.access !== "view",
        simulated: source?.simulated ?? false,
        refreshMinutes: dash.refreshMinutes,
        snapshot: snapshotJson(snap),
        snapshots: (await snapshotsOf(dash.id)).map((s) => ({ ...s, createdAt: iso(s.createdAt) })),
      },
      200,
    );
  },
);

api.openapi(
  createRoute({
    method: "get",
    path: "/dashboards/{id}/share",
    tags: ["Compartilhamento"],
    summary: "Estado do compartilhamento da dashboard (dono)",
    request: { params: IdParam },
    responses: {
      200: { description: "Link público e pessoas com acesso.", content: { "application/json": { schema: DashboardShareState } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const dash = await dashboardForUser(c.req.valid("param").id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    if (dash.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    const [publicLink, users] = await Promise.all([getPublicLink(dash.id), listDashboardShares(dash.id)]);
    return c.json(
      {
        public: publicLink ? { url: publicLink.url, expiresAt: publicLink.expiresAt ? iso(publicLink.expiresAt) : null, createdAt: iso(publicLink.createdAt) } : null,
        users: users.map((share) => ({ ...share, createdAt: iso(share.createdAt) })),
      },
      200,
    );
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/dashboards/{id}/share/public",
    tags: ["Compartilhamento"],
    summary: "Cria ou rotaciona o link público (dono)",
    request: { params: IdParam, body: { content: { "application/json": { schema: PublicLinkInput } } } },
    responses: {
      200: { description: "Link público criado.", content: { "application/json": { schema: PublicLinkSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const dash = await dashboardForUser(c.req.valid("param").id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    if (dash.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    const link = await createOrRotatePublicLink(dash.id, user.id, c.req.valid("json").expiresInDays);
    return c.json({ url: link.url, expiresAt: link.expiresAt ? iso(link.expiresAt) : null, createdAt: iso(link.createdAt) }, 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/dashboards/{id}/share/public",
    tags: ["Compartilhamento"],
    summary: "Revoga o link público (dono)",
    request: { params: IdParam },
    responses: {
      200: { description: "Link revogado.", content: { "application/json": { schema: z.object({ ok: z.boolean(), revoked: z.boolean() }) } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const dash = await dashboardForUser(c.req.valid("param").id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    if (dash.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    return c.json({ ok: true, revoked: await revokePublicLink(dash.id) }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/dashboards/{id}/share/users",
    tags: ["Compartilhamento"],
    summary: "Compartilha a dashboard com uma conta (dono)",
    request: { params: IdParam, body: { content: { "application/json": { schema: DashboardShareInput } } } },
    responses: {
      200: { description: "Pessoas com acesso.", content: { "application/json": { schema: z.array(ShareSummarySchema) } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const dash = await dashboardForUser(c.req.valid("param").id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    if (dash.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    try {
      await shareDashboard(dash.id, c.req.valid("json").email, user.id);
      const users = await listDashboardShares(dash.id);
      return c.json(users.map((share) => ({ ...share, createdAt: iso(share.createdAt) })), 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível compartilhar." }, 400);
    }
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/dashboards/{id}/share/users/{userId}",
    tags: ["Compartilhamento"],
    summary: "Remove o acesso de uma pessoa à dashboard (dono)",
    request: { params: ShareParam },
    responses: {
      200: { description: "Pessoas com acesso.", content: { "application/json": { schema: z.array(ShareSummarySchema) } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id, userId } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    if (dash.access !== "owner") return c.json({ error: "Só o dono pode gerenciar o compartilhamento." }, 403);
    await removeDashboardShare(dash.id, userId);
    const users = await listDashboardShares(dash.id);
    return c.json(users.map((share) => ({ ...share, createdAt: iso(share.createdAt) })), 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/dashboards/{id}/refresh",
    tags: ["Dashboards"],
    summary: "Roda a dashboard de novo",
    request: {
      params: IdParam,
      body: {
        content: {
          "application/json": {
            schema: z.object({
              params: z.record(z.unknown()).default({}),
              save: z.boolean().default(false),
              label: z.string().trim().max(80).optional(),
            }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Resultado.",
        content: {
          "application/json": {
            schema: z.object({ saved: z.boolean(), snapshot: Snapshot, snapshots: z.array(SnapshotMeta) }),
          },
        },
      },
      429: { description: "Muitas atualizações.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
    if (body.save && dash.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta dashboard." }, 403);
    const refreshLimit = dashboardRefreshLimiter.check(`${user.id}:${dash.id}`);
    if (!refreshLimit.ok) {
      c.header("retry-after", String(Math.ceil(refreshLimit.retryAfterMs / 1000)));
      return c.json({ error: "Muitas atualizações desta dashboard. Aguarde um instante." }, 429);
    }
    try {
      const snap = await refreshDashboard(dash.id, user.id, body.params, body.save, body.label);
      return c.json(
        {
          saved: body.save,
          snapshot: snapshotJson(snap),
          snapshots: (await snapshotsOf(dash.id)).map((s) => ({ ...s, createdAt: iso(s.createdAt) })),
        },
        200,
      );
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível atualizar." }, 400);
    }
  },
);

api.openapi(
  createRoute({
    method: "patch",
    path: "/dashboards/{id}",
    tags: ["Dashboards"],
    summary: "Muda o intervalo de atualização automática",
    request: { params: IdParam, body: { content: { "application/json": { schema: z.object({ refreshMinutes: refreshMinutesSchema }) } } } },
    responses: {
      200: {
        description: "Intervalo alterado.",
        content: { "application/json": { schema: z.object({ refreshMinutes: z.number().nullable() }) } },
      },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
    if (dash.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta dashboard." }, 403);
    await db.update(dashboards).set({ refreshMinutes: body.refreshMinutes }).where(eq(dashboards.id, dash.id));
    return c.json({ refreshMinutes: body.refreshMinutes }, 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/dashboards/{id}",
    tags: ["Dashboards"],
    summary: "Apaga a dashboard com todas as versões",
    request: { params: IdParam },
    responses: { 200: { description: "Apagada.", content: { "application/json": { schema: OkSchema } } }, ...forbidden, ...paramsError },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    if (dash.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta dashboard." }, 403);
    await db.delete(dashboards).where(eq(dashboards.id, dash.id));
    clearPublicCache(dash.id);
    await db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, dash.conversationId));
    return c.json({ ok: true }, 200);
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/dashboards/{id}/freeze",
    tags: ["Dashboards"],
    summary: "Congela os números de agora e para a atualização automática",
    request: {
      params: IdParam,
      body: {
        content: {
          "application/json": {
            schema: z.object({ params: z.record(z.unknown()).default({}), label: z.string().trim().max(80).optional() }),
          },
        },
      },
    },
    responses: {
      200: {
        description: "Congelada.",
        content: {
          "application/json": {
            schema: z.object({ refreshMinutes: z.null(), snapshot: Snapshot, snapshots: z.array(SnapshotMeta) }),
          },
        },
      },
      429: { description: "Muitas atualizações.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
    if (dash.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta dashboard." }, 403);
    const refreshLimit = dashboardRefreshLimiter.check(`${user.id}:${dash.id}`);
    if (!refreshLimit.ok) {
      c.header("retry-after", String(Math.ceil(refreshLimit.retryAfterMs / 1000)));
      return c.json({ error: "Muitas atualizações desta dashboard. Aguarde um instante." }, 429);
    }
    try {
      const snap = await freezeDashboard(dash.id, user.id, body.params, body.label);
      return c.json(
        {
          refreshMinutes: null,
          snapshot: snapshotJson(snap),
          snapshots: (await snapshotsOf(dash.id)).map((s) => ({ ...s, createdAt: iso(s.createdAt) })),
        },
        200,
      );
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível congelar." }, 400);
    }
  },
);

api.openapi(
  createRoute({
    method: "patch",
    path: "/dashboards/{id}/snapshots/{sid}",
    tags: ["Dashboards"],
    summary: "Renomeia uma versão salva",
    request: {
      params: SnapshotParam,
      body: { content: { "application/json": { schema: z.object({ label: z.string().trim().min(1).max(80) }) } } },
    },
    responses: {
      200: {
        description: "Versões atualizadas.",
        content: { "application/json": { schema: z.object({ snapshots: z.array(SnapshotMeta) }) } },
      },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id, sid } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
    if (dash.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta dashboard." }, 403);
    const updated = await db
      .update(dashboardSnapshots)
      .set({ label: body.label })
      .where(and(eq(dashboardSnapshots.id, sid), eq(dashboardSnapshots.dashboardId, dash.id)))
      .returning({ id: dashboardSnapshots.id });
    if (!updated.length) return c.json({ error: "Não encontrado." }, 404);
    return c.json({ snapshots: (await snapshotsOf(dash.id)).map((s) => ({ ...s, createdAt: iso(s.createdAt) })) }, 200);
  },
);

api.openapi(
  createRoute({
    method: "delete",
    path: "/dashboards/{id}/snapshots/{sid}",
    tags: ["Dashboards"],
    summary: "Apaga uma versão salva (nunca a última)",
    request: { params: SnapshotParam },
    responses: {
      200: {
        description: "Versões atualizadas.",
        content: { "application/json": { schema: z.object({ snapshots: z.array(SnapshotMeta) }) } },
      },
      409: { description: "É a última versão.", content: { "application/json": { schema: ErrorSchema } } },
      ...forbidden, ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id, sid } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    if (dash.access === "view") return c.json({ error: "Você tem apenas acesso de leitura a esta dashboard." }, 403);
    const all = await snapshotsOf(dash.id);
    if (!all.some((s) => s.id === sid)) return c.json({ error: "Não encontrado." }, 404);
    if (all.length <= 1) return c.json({ error: "Não dá para excluir a única versão da dashboard." }, 409);
    await db.delete(dashboardSnapshots).where(and(eq(dashboardSnapshots.id, sid), eq(dashboardSnapshots.dashboardId, dash.id)));
    clearPublicCache(dash.id);
    return c.json(
      { snapshots: all.filter((s) => s.id !== sid).map((s) => ({ ...s, createdAt: iso(s.createdAt) })) },
      200,
    );
  },
);
