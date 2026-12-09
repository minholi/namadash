import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/** Perfis de fonte de dados suportados pela aplicação. */
export type SourceKind = "simulated" | "mcp";

/** Uma consulta que alimenta uma dashboard. O servidor guarda a definição, nunca os números. */
export type QueryDef = {
  id: string;
  title: string;
  tool: string;
  args: unknown;
};

/** Um filtro que a pessoa pode mudar depois de a dashboard estar pronta. */
export type ParamDef = {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  default?: string | number | null;
  options?: string[];
};

/** Intervalos de atualização automática oferecidos na tela, em minutos. */
export const REFRESH_MINUTES = [5, 15, 30, 60, 360, 1440] as const;

/** Usuários da aplicação. O primeiro cadastro vira administrador e herda os dados do usuário local antigo. */
export type UserRole = "admin" | "member";
export type SharePermission = "view" | "edit";

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull().default("member"),
    /** Incrementada a cada troca/reset de senha; sessões antigas deixam de valer. */
    credentialVersion: integer("credential_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_unique").on(t.email)],
);

/** Sessões de login; guardamos apenas o hash do token que vai no cookie. */
export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Versão da credencial usada para criar a sessão; comparada no lookup. */
    credentialVersion: integer("credential_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
);

/** Fonte simulada embutida; o ID é fixo para a migração conseguir apontar conversas antigas para ela. */
export const SIMULATED_SOURCE_ID = "00000000-0000-4000-8000-000000000001";

export type SourceAuth = "none" | "bearer" | "oauth";

/** Uma fonte de dados cadastrada na aplicação. */
export const dataSources = pgTable(
  "data_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("mcp"), // simulated | mcp
    profile: text("profile").notNull().default("auto"),
    url: text("url"),
    auth: text("auth").notNull().default("none"),
    /** JSON criptografado com token/headers. Nunca sai do servidor. */
    secret: text("secret"),
    readTools: jsonb("read_tools").$type<string[]>(),
    queryTools: jsonb("query_tools").$type<string[]>(),
    scopes: text("scopes"),
    enabled: boolean("enabled").notNull().default(true),
    /** builtin | env | ui | legacy */
    origin: text("origin").notNull().default("ui"),
    createdBy: text("created_by").notNull().default("local"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("data_sources_url_unique").on(t.url)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull().default("local"),
    sourceId: uuid("source_id")
      .notNull()
      .default(SIMULATED_SOURCE_ID)
      .references(() => dataSources.id, { onDelete: "restrict" }),
    title: text("title").notNull().default("Nova conversa"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("conversations_owner_idx").on(t.ownerId)],
);

/** Compartilhamento de uma conversa com outra pessoa. */
export const conversationShares = pgTable(
  "conversation_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    permission: text("permission").notNull().default("view"),
    createdBy: text("created_by").notNull().default("local"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("conversation_shares_conversation_user_unique").on(t.conversationId, t.userId),
    index("conversation_shares_user_idx").on(t.userId),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    authorId: text("author_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

export const dashboards = pgTable(
  "dashboards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    messageId: uuid("message_id"),
    title: text("title").notNull(),
    components: jsonb("components").notNull().$type<unknown[]>(),
    queries: jsonb("queries").notNull().$type<QueryDef[]>(),
    paramDefs: jsonb("param_defs").notNull().$type<ParamDef[]>(),
    sourceId: uuid("source_id")
      .notNull()
      .default(SIMULATED_SOURCE_ID)
      .references(() => dataSources.id, { onDelete: "restrict" }),
    sourceName: text("source_name").notNull().default("simulated"),
    /** Minutos entre atualizações; null significa congelada. */
    refreshMinutes: integer("refresh_minutes"),
    createdBy: text("created_by").notNull().default("local"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("dashboards_conversation_idx").on(t.conversationId, t.createdAt)],
);

export const dashboardSnapshots = pgTable(
  "dashboard_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dashboardId: uuid("dashboard_id")
      .notNull()
      .references(() => dashboards.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    label: text("label"),
    params: jsonb("params").notNull().$type<Record<string, unknown>>(),
    data: jsonb("data").notNull().$type<Record<string, unknown[]>>(),
    errors: jsonb("errors").$type<Record<string, string>>(),
    pinned: boolean("pinned").notNull().default(false),
    createdBy: text("created_by").notNull().default("local"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("snapshots_dashboard_idx").on(t.dashboardId, t.seq),
    uniqueIndex("snapshots_dashboard_seq_unique").on(t.dashboardId, t.seq),
  ],
);

/** Acesso de leitura a uma dashboard específica, sem dar acesso ao chat da conversa. */
export const dashboardShares = pgTable(
  "dashboard_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dashboardId: uuid("dashboard_id")
      .notNull()
      .references(() => dashboards.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    permission: text("permission").notNull().default("view"),
    createdBy: text("created_by").notNull().default("local"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("dashboard_shares_dashboard_user_unique").on(t.dashboardId, t.userId),
    index("dashboard_shares_user_idx").on(t.userId),
  ],
);

/** Link público de uma dashboard. Guarda o hash para busca e o token cifrado para o dono copiar de novo. */
export const dashboardPublicLinks = pgTable(
  "dashboard_public_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dashboardId: uuid("dashboard_id")
      .notNull()
      .references(() => dashboards.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    tokenEnc: text("token_enc").notNull(),
    createdBy: text("created_by").notNull().default("local"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("dashboard_public_links_dashboard_unique").on(t.dashboardId), uniqueIndex("dashboard_public_links_token_unique").on(t.tokenHash)],
);

/** Dicionários Markdown de uma fonte; vários por fonte, um por assunto/database. */
export const dataDictionaries = pgTable(
  "data_dictionaries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => dataSources.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    scope: text("scope"),
    content: text("content").notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by").notNull().default("local"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("data_dictionaries_source_title_unique").on(t.sourceId, t.title)],
);

/** Tokens OAuth de uma fonte MCP, sempre criptografados. */
export const mcpConnections = pgTable("mcp_connections", {
  sourceUrl: text("source_url").primaryKey(),
  data: text("data").notNull(),
  /** Incrementada no disconnect/reconexão para rejeitar saves atrasados. */
  generation: integer("generation").notNull().default(0),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Registro dinâmico do cliente OAuth por endereço de retorno. */
export const mcpClients = pgTable("mcp_clients", {
  redirectUrl: text("redirect_url").primaryKey(),
  data: text("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Convite de uso único para uma pessoa criar a própria conta. Guardamos só o hash do token. */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull(),
    email: text("email").notNull(),
    role: text("role").notNull().default("member"),
    createdBy: text("created_by").notNull().default("local"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("invites_token_hash_unique").on(t.tokenHash), index("invites_email_idx").on(t.email)],
);

/** Registro de ações administrativas e de autenticação, sem conteúdo de mensagens. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id"),
    actorEmail: text("actor_email"),
    action: text("action").notNull(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    status: integer("status"),
    ip: text("ip"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt), index("audit_log_actor_idx").on(t.actorId)],
);

/** Uma execução da IA, para métricas de custo e latência. */
export const aiRuns = pgTable(
  "ai_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    model: text("model").notNull(),
    promptTokens: integer("prompt_tokens"),
    completionTokens: integer("completion_tokens"),
    totalTokens: integer("total_tokens"),
    latencyMs: integer("latency_ms"),
    toolCalls: integer("tool_calls"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_runs_created_idx").on(t.createdAt)],
);
