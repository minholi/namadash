import { and, asc, desc, eq } from "drizzle-orm";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { streamSSE } from "hono/streaming";
import { chatTurn } from "./chat";
import { publishDemo } from "./demo";
import {
  dashboardForUser,
  freezeDashboard,
  refreshDashboard,
  refreshMinutesSchema,
  snapshotsOf,
} from "./dashboards";
import { currentUser } from "./auth";
import { db } from "./db";
import { healthState } from "./health";
import { APP_NAME, APP_VERSION } from "./meta";
import { conversations, dashboardSnapshots, dashboards, messages } from "./schema";
import { dataSource } from "./sources";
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

const ConversationSummary = z
  .object({
    id: z.string(),
    title: z.string(),
    ownerId: z.string(),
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
    sourceName: z.string(),
    simulated: z.boolean(),
    refreshMinutes: z.number().nullable(),
    snapshot: Snapshot,
    snapshots: z.array(SnapshotMeta),
  })
  .openapi("DashboardData");

const OkSchema = z.object({ ok: z.boolean() }).openapi("Ok");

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
    kind: z.enum(["simulated", "mcp"]),
    name: z.string(),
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

const paramsError = {
  400: { description: "Pedido inválido.", content: { "application/json": { schema: ErrorSchema } } },
  404: { description: "Não encontrado.", content: { "application/json": { schema: ErrorSchema } } },
};

const IdParam = z.object({ id: z.string().uuid().openapi({ param: { name: "id", in: "path" } }) });
const MessageParam = z.object({
  id: z.string().uuid().openapi({ param: { name: "id", in: "path" } }),
  mid: z.string().uuid().openapi({ param: { name: "mid", in: "path" } }),
});
const SnapshotParam = z.object({
  id: z.string().uuid().openapi({ param: { name: "id", in: "path" } }),
  sid: z.string().uuid().openapi({ param: { name: "sid", in: "path" } }),
});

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

async function ownedConversation(c: { req: { param: (name: string) => string } }, userId: string) {
  const id = c.req.param("id");
  const [conv] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.ownerId, userId)));
  return conv ?? null;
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
    path: "/config",
    tags: ["Sistema"],
    summary: "Configuração visível para a tela",
    responses: { 200: { description: "Configuração pública.", content: { "application/json": { schema: ConfigSchema } } } },
  }),
  async (c) => {
    const connected = (await dataSource.isConnected?.()) ?? true;
    return c.json(
      {
        name: APP_NAME,
        version: APP_VERSION,
        demo: !process.env.OPENAI_API_KEY,
        database: (process.env.DATABASE_URL ? "postgres" : "pglite") as "postgres" | "pglite",
        source: {
          kind: dataSource.kind,
          profile: dataSource.name,
          auth: dataSource.auth,
          configured: dataSource.kind === "simulated" || Boolean(process.env.MCP_URL),
          connected,
        },
      },
      200,
    );
  },
);

// ---------- fonte de dados ----------

api.openapi(
  createRoute({
    method: "get",
    path: "/source",
    tags: ["Fonte"],
    summary: "Diagnóstico da fonte de dados",
    responses: {
      200: { description: "Estado da fonte e ferramentas descobertas.", content: { "application/json": { schema: SourceInfo } } },
    },
  }),
  async (c) => {
    const connected = (await dataSource.isConnected?.()) ?? true;
    if (!connected) {
      return c.json(
        {
          kind: dataSource.kind,
          name: dataSource.name,
          auth: dataSource.auth,
          scopes: dataSource.scopes,
          simulated: dataSource.simulated,
          configured: true,
          connected: false,
          error: dataSource.auth === "oauth" ? "Conecte-se à fonte OAuth para liberar as ferramentas." : "Fonte não conectada.",
          tools: [],
        },
        200,
      );
    }
    const tools = await dataSource.listTools().catch(() => null);
    if (!tools) {
      return c.json(
        {
          kind: dataSource.kind,
          name: dataSource.name,
          auth: dataSource.auth,
          scopes: dataSource.scopes,
          simulated: dataSource.simulated,
          configured: true,
          connected: false,
          error: "Não foi possível conectar à fonte de dados.",
          tools: [],
        },
        200,
      );
    }
    let instructions: string | undefined;
    try {
      instructions = (await dataSource.probe?.())?.instructions;
    } catch {
      // listTools já respondeu: as instruções são um extra
    }
    return c.json(
      {
        kind: dataSource.kind,
        name: dataSource.name,
        auth: dataSource.auth,
        scopes: dataSource.scopes,
        simulated: dataSource.simulated,
        configured: true,
        connected: true,
        instructions,
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description.slice(0, 500),
          readOnly: t.readOnly,
          queryCapable: t.queryCapable,
          inputSchema: t.inputSchema,
        })),
      },
      200,
    );
  },
);

api.openapi(
  createRoute({
    method: "post",
    path: "/source/probe",
    tags: ["Fonte"],
    summary: "Testa a conexão com a fonte de dados",
    responses: {
      200: { description: "Fonte respondeu.", content: { "application/json": { schema: ProbeResult } } },
      502: { description: "Fonte não respondeu.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    try {
      const result = (await dataSource.probe?.()) ?? { ok: true, tools: (await dataSource.listTools()).length };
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
    summary: "Inicia o login OAuth da fonte",
    responses: {
      200: { description: "URL de consentimento.", content: { "application/json": { schema: z.object({ url: z.string() }) } } },
      400: { description: "A fonte não usa OAuth.", content: { "application/json": { schema: ErrorSchema } } },
      502: { description: "O provedor não respondeu.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    if (!dataSource.oauth) return c.json({ error: "Esta fonte não usa OAuth." }, 400);
    try {
      return c.json({ url: await dataSource.oauth.start() }, 200);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "Não foi possível iniciar o login." }, 502);
    }
  },
);

api.get("/source/callback", async (c) => {
  const code = c.req.query("code");
  const state = c.req.query("state");
  if (!code || !state || c.req.query("error") || !dataSource.oauth) return c.redirect("/?fonte=erro");
  try {
    await dataSource.oauth.finish(code, state);
    return c.redirect("/?fonte=conectada");
  } catch {
    return c.redirect("/?fonte=erro");
  }
});

api.openapi(
  createRoute({
    method: "post",
    path: "/source/disconnect",
    tags: ["Fonte"],
    summary: "Desconecta a fonte OAuth",
    responses: {
      200: { description: "Desconectada.", content: { "application/json": { schema: OkSchema } } },
      400: { description: "A fonte não usa OAuth.", content: { "application/json": { schema: ErrorSchema } } },
    },
  }),
  async (c) => {
    if (!dataSource.oauth) return c.json({ error: "Esta fonte não usa OAuth." }, 400);
    await dataSource.oauth.disconnect();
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
    const rows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.ownerId, user.id))
      .orderBy(desc(conversations.updatedAt));
    return c.json(
      rows.map((r) => ({
        id: r.id,
        title: r.title,
        ownerId: r.ownerId,
        createdAt: iso(r.createdAt),
        updatedAt: iso(r.updatedAt),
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
    summary: "Cria uma conversa",
    responses: { 200: { description: "Conversa criada.", content: { "application/json": { schema: z.object({ id: z.string() }) } } } },
  }),
  async (c) => {
    const user = currentUser(c);
    const [conv] = await db.insert(conversations).values({ ownerId: user.id }).returning();
    return c.json({ id: conv.id }, 200);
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await ownedConversation(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    const result = await publishDemo(conv.id, user.id, dataSource);
    if (!result.ok) return c.json({ error: result.errors.join("; ") }, 400);
    return c.json({ ok: true, dashboardId: result.dashboardId, title: result.title, messageId: result.messageId }, 200);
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.ownerId, user.id)));
    if (!conv) return c.json({ error: "Não encontrado." }, 404);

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
    responses: { 200: { description: "Renomeada.", content: { "application/json": { schema: OkSchema } } }, ...paramsError },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await ownedConversation(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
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
    responses: { 200: { description: "Apagada.", content: { "application/json": { schema: OkSchema } } }, ...paramsError },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await ownedConversation(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    await db.delete(conversations).where(eq(conversations.id, conv.id));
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await ownedConversation(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const conv = await ownedConversation(c, user.id);
    if (!conv) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
    const signal = c.req.raw.signal;
    return streamSSE(c, async (stream) => {
      let queue: Promise<unknown> = Promise.resolve();
      await chatTurn(
        conv.id,
        user.id,
        body.text,
        (event) => {
          queue = queue.then(() => stream.writeSSE({ event: event.type, data: JSON.stringify(event) })).catch(() => undefined);
        },
        () => signal.aborted,
      );
      await queue;
    });
  },
);

// ---------- dashboards ----------

api.openapi(
  createRoute({
    method: "get",
    path: "/dashboards/{id}",
    tags: ["Dashboards"],
    summary: "Abre uma dashboard e a versão pedida (ou a mais recente)",
    request: { params: IdParam },
    responses: {
      200: { description: "Dashboard.", content: { "application/json": { schema: DashboardData } } },
      ...paramsError,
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

    return c.json(
      {
        id: dash.id,
        conversationId: dash.conversationId,
        title: dash.title,
        components: dash.components,
        paramDefs: dash.paramDefs,
        queries: dash.queries.map((q) => ({ id: q.id, title: q.title })),
        sourceName: dash.sourceName,
        simulated: dataSource.simulated,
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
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
    responses: { 200: { description: "Apagada.", content: { "application/json": { schema: OkSchema } } }, ...paramsError },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    await db.delete(dashboards).where(eq(dashboards.id, dash.id));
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id, sid } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const body = c.req.valid("json");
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
      ...paramsError,
    },
  }),
  async (c) => {
    const user = currentUser(c);
    const { id, sid } = c.req.valid("param");
    const dash = await dashboardForUser(id, user.id);
    if (!dash) return c.json({ error: "Não encontrado." }, 404);
    const all = await snapshotsOf(dash.id);
    if (!all.some((s) => s.id === sid)) return c.json({ error: "Não encontrado." }, 404);
    if (all.length <= 1) return c.json({ error: "Não dá para excluir a única versão da dashboard." }, 409);
    await db.delete(dashboardSnapshots).where(and(eq(dashboardSnapshots.id, sid), eq(dashboardSnapshots.dashboardId, dash.id)));
    return c.json(
      { snapshots: all.filter((s) => s.id !== sid).map((s) => ({ ...s, createdAt: iso(s.createdAt) })) },
      200,
    );
  },
);
