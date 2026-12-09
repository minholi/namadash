import { and, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { checkComponents } from "./catalogo";
import { assertReadOnly, getSource, paramRefsOf, placeholdersOf, type DataSource } from "./sources";
import { accessTo, dashboardShareForUser, type Access } from "./sharing";
import { db } from "./db";
import { conversations, dashboardSnapshots, dashboards, REFRESH_MINUTES, SIMULATED_SOURCE_ID, type ParamDef, type QueryDef } from "./schema";

export const MAX_ROWS = 500;
const configuredSnapshots = Number(process.env.MAX_DASHBOARD_SNAPSHOTS ?? 50);
export const MAX_DASHBOARD_SNAPSHOTS = Number.isFinite(configuredSnapshots) && configuredSnapshots > 0 ? Math.floor(configuredSnapshots) : 50;
const configuredDashboards = Number(process.env.MAX_DASHBOARDS_PER_CONVERSATION ?? 20);
export const MAX_DASHBOARDS_PER_CONVERSATION =
  Number.isFinite(configuredDashboards) && configuredDashboards > 0 ? Math.floor(configuredDashboards) : 20;

// ---------- parâmetros e consultas ----------

const paramDefSchema = z.object({
  name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "nome de parâmetro inválido"),
  label: z.string().min(1).max(80),
  type: z.enum(["text", "number", "date", "select"]),
  default: z.union([z.string(), z.number(), z.null()]).optional(),
  options: z.array(z.string()).max(60).optional(),
});

const queryInputSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/, "id de consulta: minúsculas, números e _, começando por letra"),
  title: z.string().min(1).max(120),
  /** Atalho para a fonte simulada/SQL. */
  sql: z.string().min(1).max(8000).optional(),
  /** Ferramenta MCP que alimenta a consulta. */
  tool: z.string().min(1).max(120).optional(),
  /** Argumentos da ferramenta, possivelmente com {"$param":"nome"}. */
  args: z.unknown().optional(),
});

/** Intervalo de atualização permitido, ou null para "congelada". */
export const refreshMinutesSchema = z
  .number()
  .int()
  .refine((n) => (REFRESH_MINUTES as readonly number[]).includes(n), `intervalo deve ser um destes (minutos): ${REFRESH_MINUTES.join(", ")}`)
  .nullable();

export const publishSchema = z.object({
  title: z.string().min(1).max(120),
  /** Opcional: ao republicar, mantém o intervalo da dashboard anterior da conversa. */
  refreshMinutes: refreshMinutesSchema.optional(),
  params: z.array(paramDefSchema).max(12).default([]),
  queries: z.array(queryInputSchema).min(1).max(30),
  components: z.array(z.unknown()),
});

export type QueryInput = z.infer<typeof queryInputSchema>;

/** Preenche padrões, converte pelo tipo e descarta qualquer coisa que não seja parâmetro declarado. */
export function resolveParams(defs: ParamDef[], given: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const def of defs) {
    const raw = def.name in given ? given[def.name] : def.default;
    const empty = raw === undefined || raw === null || raw === "";
    if (def.type === "number") {
      if (empty) out[def.name] = null;
      else {
        const n = Number(raw);
        if (!Number.isFinite(n)) throw new Error(`"${def.label}" precisa ser um número.`);
        out[def.name] = n;
      }
    } else if (def.type === "date") {
      if (empty) out[def.name] = null;
      else {
        const text = String(raw);
        const d = new Date(`${text}T00:00:00Z`);
        const real = /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
        if (!real) throw new Error(`"${def.label}" precisa ser uma data válida (AAAA-MM-DD).`);
        out[def.name] = text;
      }
    } else {
      const text = empty ? "" : String(raw);
      if (def.type === "select" && def.options?.length && text !== "" && !def.options.includes(text)) {
        throw new Error(`"${def.label}": valor fora das opções.`);
      }
      out[def.name] = text;
    }
  }
  return out;
}

/** Converte o formato aceito da IA para a definição guardada. */
export function normalizeQuery(q: QueryInput, source: DataSource): QueryDef {
  if (q.sql !== undefined) {
    if (!source.sql) throw new Error(`Consulta "${q.id}": esta fonte não aceita SQL; use "tool" e "args".`);
    return { id: q.id, title: q.title, tool: "sql", args: { sql: q.sql } };
  }
  if (q.tool !== undefined && q.args !== undefined) {
    return { id: q.id, title: q.title, tool: q.tool, args: q.args };
  }
  throw new Error(`Consulta "${q.id}": informe "sql" (fonte SQL) ou "tool" + "args" (fonte MCP).`);
}

/** Roda todas as consultas. Uma consulta com erro é reportada, não derruba as demais. */
export async function runQueries(queries: QueryDef[], params: Record<string, unknown>, source: DataSource) {
  const data: Record<string, unknown[]> = {};
  const errors: Record<string, string> = {};
  await Promise.all(
    queries.map(async (q) => {
      try {
        data[q.id] = (await source.runQuery(q, params)).rows;
      } catch (e) {
        data[q.id] = [];
        errors[q.id] = e instanceof Error ? e.message : "Erro ao consultar.";
      }
    }),
  );
  return { data, errors };
}

// ---------- publicação e versões ----------

export type PublishResult = { ok: true; dashboardId: string; summary: string } | { ok: false; errors: string[] };

/** Valida o que a IA propôs, testa cada consulta e grava a dashboard com a primeira versão dos números. */
export async function publishDashboard(
  conversationId: string,
  messageId: string | null,
  userId: string,
  input: unknown,
  explicitSource?: DataSource,
): Promise<PublishResult> {
  let source = explicitSource;
  if (!source) {
    const [conv] = await db.select({ sourceId: conversations.sourceId }).from(conversations).where(eq(conversations.id, conversationId));
    if (!conv) return { ok: false, errors: ["Conversa não encontrada."] };
    source = await getSource(conv.sourceId);
  }
  const parsed = publishSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`) };
  }
  const { title, params, queries, components, refreshMinutes } = parsed.data;
  const errors: string[] = [];

  let tools: Awaited<ReturnType<DataSource["listTools"]>> = [];
  if (source.kind === "mcp") {
    try {
      tools = await source.listTools();
    } catch (e) {
      return { ok: false, errors: [`Não foi possível ler as ferramentas da fonte: ${e instanceof Error ? e.message : "erro"}`] };
    }
  }

  const ids = new Set<string>();
  const stored: QueryDef[] = [];
  for (const q of queries) {
    if (ids.has(q.id)) errors.push(`id de consulta repetido: "${q.id}".`);
    ids.add(q.id);
    try {
      const def = normalizeQuery(q, source);
      if (def.tool === "sql") {
        const sql = (def.args as { sql: string }).sql;
        assertReadOnly(sql);
        const known = new Set(params.map((p) => p.name));
        for (const name of placeholdersOf(sql)) {
          if (!known.has(name)) errors.push(`Consulta "${q.id}" usa {{${name}}}, mas esse parâmetro não foi declarado em params.`);
        }
      } else {
        const tool = tools.find((t) => t.name === def.tool);
        if (!tool) errors.push(`Consulta "${q.id}": a ferramenta "${def.tool}" não existe nesta fonte.`);
        else if (!tool.readOnly) errors.push(`Consulta "${q.id}": a ferramenta "${def.tool}" é de escrita.`);
        else if (!tool.queryCapable) errors.push(`Consulta "${q.id}": a ferramenta "${def.tool}" não pode alimentar dashboards.`);
        if (!def.args || typeof def.args !== "object" || Array.isArray(def.args)) {
          errors.push(`Consulta "${q.id}": "args" precisa ser um objeto.`);
        }
        if (JSON.stringify(def.args ?? {}).length > 20_000) errors.push(`Consulta "${q.id}": argumentos grandes demais.`);
        const known = new Set(params.map((p) => p.name));
        for (const name of paramRefsOf(def.args)) {
          if (!known.has(name)) errors.push(`Consulta "${q.id}" usa $param "${name}", mas esse parâmetro não foi declarado em params.`);
        }
      }
      stored.push(def);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : `Consulta "${q.id}" inválida.`);
    }
  }
  const check = checkComponents(components, ids);
  if (!check.ok) errors.push(...check.errors);
  if (errors.length) return { ok: false, errors };

  let values: Record<string, unknown>;
  try {
    values = resolveParams(params);
  } catch (e) {
    return { ok: false, errors: [(e as Error).message] };
  }

  const { data, errors: queryErrors } = await runQueries(stored, values, source);
  if (Object.keys(queryErrors).length) {
    return {
      ok: false,
      errors: Object.entries(queryErrors).map(([id, msg]) => `Consulta "${id}" falhou ao rodar: ${msg}`),
    };
  }

  // Ao republicar, mantém como a dashboard anterior atualizava, a menos que a IA peça outra coisa.
  let interval = refreshMinutes;
  if (interval === undefined) {
    const [previous] = await db
      .select({ refreshMinutes: dashboards.refreshMinutes })
      .from(dashboards)
      .where(eq(dashboards.conversationId, conversationId))
      .orderBy(desc(dashboards.createdAt))
      .limit(1);
    interval = previous?.refreshMinutes ?? null;
  }

  const [{ n: dashboardCount }] = await db
    .select({ n: count() })
    .from(dashboards)
    .where(eq(dashboards.conversationId, conversationId));
  if (Number(dashboardCount) >= MAX_DASHBOARDS_PER_CONVERSATION) {
    return { ok: false, errors: [`Esta conversa já tem ${MAX_DASHBOARDS_PER_CONVERSATION} dashboards. Apague uma antes de publicar outra.`] };
  }

  const [dash] = await db
    .insert(dashboards)
    .values({
      conversationId,
      messageId,
      title,
      components,
      queries: stored,
      paramDefs: params,
      sourceId: source.sourceId ?? SIMULATED_SOURCE_ID,
      sourceName: source.name,
      refreshMinutes: interval,
      createdBy: userId,
    })
    .returning();

  await db.insert(dashboardSnapshots).values({
    dashboardId: dash.id,
    seq: 1,
    label: "Geração inicial",
    params: values,
    data,
    createdBy: userId,
  });
  await db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, conversationId));

  const summary = queries.map((q) => `${q.id}: ${data[q.id].length} linha(s)`).join("; ");
  return { ok: true, dashboardId: dash.id, summary };
}

/** Roda a dashboard de novo com novos parâmetros. `save` grava o resultado como nova versão. */
export async function refreshDashboard(
  dashboardId: string,
  userId: string,
  given: Record<string, unknown>,
  save: boolean,
  label?: string,
  explicitSource?: DataSource,
) {
  const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, dashboardId));
  if (!dash) throw new Error("Dashboard não encontrada.");
  const source = explicitSource ?? (await getSource(dash.sourceId));
  const params = resolveParams(dash.paramDefs, given);
  const { data, errors } = await runQueries(dash.queries, params, source);
  const failed = Object.keys(errors).length ? errors : null;
  if (!save) {
    return { id: null, seq: null, label: null, params, data, errors: failed, createdAt: new Date(), createdBy: userId, pinned: false };
  }

  const snap = await db.transaction(async (tx) => {
    const [last] = await tx
      .select({ seq: dashboardSnapshots.seq })
      .from(dashboardSnapshots)
      .where(eq(dashboardSnapshots.dashboardId, dashboardId))
      .orderBy(desc(dashboardSnapshots.seq))
      .limit(1);
    const [created] = await tx
      .insert(dashboardSnapshots)
      .values({
        dashboardId,
        seq: (last?.seq ?? 0) + 1,
        label: label?.trim() || "Atualização",
        params,
        data,
        errors: failed,
        createdBy: userId,
      })
      .returning();
    const versions = await tx
      .select({ id: dashboardSnapshots.id, pinned: dashboardSnapshots.pinned })
      .from(dashboardSnapshots)
      .where(eq(dashboardSnapshots.dashboardId, dashboardId))
      .orderBy(desc(dashboardSnapshots.seq));
    const keep = new Set(versions.slice(0, MAX_DASHBOARD_SNAPSHOTS).map((version) => version.id));
    for (const version of versions) if (version.pinned) keep.add(version.id);
    const remove = versions.filter((version) => !keep.has(version.id)).map((version) => version.id);
    if (remove.length) await tx.delete(dashboardSnapshots).where(inArray(dashboardSnapshots.id, remove));
    return created;
  });

  await db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, dash.conversationId));
  return snap;
}

/** Congela: grava os números como versão e desliga a atualização automática. */
export async function freezeDashboard(
  dashboardId: string,
  userId: string,
  given: Record<string, unknown>,
  label?: string,
  explicitSource?: DataSource,
) {
  const snap = await refreshDashboard(dashboardId, userId, given, true, label?.trim() || "Congelada", explicitSource);
  await db.update(dashboards).set({ refreshMinutes: null }).where(eq(dashboards.id, dashboardId));
  return snap;
}

export async function snapshotsOf(dashboardId: string) {
  return db
    .select({
      id: dashboardSnapshots.id,
      seq: dashboardSnapshots.seq,
      label: dashboardSnapshots.label,
      params: dashboardSnapshots.params,
      pinned: dashboardSnapshots.pinned,
      createdBy: dashboardSnapshots.createdBy,
      createdAt: dashboardSnapshots.createdAt,
    })
    .from(dashboardSnapshots)
    .where(eq(dashboardSnapshots.dashboardId, dashboardId))
    .orderBy(desc(dashboardSnapshots.seq));
}

export type DashboardWithAccess = typeof dashboards.$inferSelect & { access: Access };

export async function dashboardForUser(dashboardId: string, userId: string): Promise<DashboardWithAccess | null> {
  const [row] = await db.select().from(dashboards).where(eq(dashboards.id, dashboardId));
  if (!row) return null;
  const access = (await accessTo(userId, row.conversationId)) ?? (await dashboardShareForUser(userId, row.id));
  return access ? { ...row, access } : null;
}
