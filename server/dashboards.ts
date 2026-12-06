import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { checkComponents } from "./catalogo";
import { assertReadOnly, dataSource, placeholdersOf } from "./sources";
import { db } from "./db";
import { conversations, dashboardSnapshots, dashboards, REFRESH_MINUTES, type ParamDef, type QueryDef } from "./schema";

export const MAX_ROWS = 500;

// ---------- parâmetros e consultas ----------

const paramDefSchema = z.object({
  name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, "nome de parâmetro inválido"),
  label: z.string().min(1).max(80),
  type: z.enum(["text", "number", "date", "select"]),
  default: z.union([z.string(), z.number(), z.null()]).optional(),
  options: z.array(z.string()).max(60).optional(),
});

const queryDefSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,40}$/, "id de consulta: minúsculas, números e _, começando por letra"),
  title: z.string().min(1).max(120),
  sql: z.string().min(1).max(8000),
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
  queries: z.array(queryDefSchema).min(1).max(30),
  components: z.array(z.unknown()),
});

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

/** Extrai o SQL de uma consulta guardada. No M1 a única ferramenta é "sql". */
export function sqlOf(def: QueryDef): string {
  if (def.tool !== "sql") throw new Error(`Ferramenta "${def.tool}" não é suportada nesta fonte.`);
  const args = def.args as { sql?: unknown } | null;
  if (!args || typeof args.sql !== "string" || !args.sql.trim()) throw new Error(`Consulta "${def.id}" está sem SQL.`);
  return args.sql;
}

/** Roda todas as consultas. Uma consulta com erro é reportada, não derruba as demais. */
export async function runQueries(queries: QueryDef[], params: Record<string, unknown>) {
  const data: Record<string, unknown[]> = {};
  const errors: Record<string, string> = {};
  await Promise.all(
    queries.map(async (q) => {
      try {
        data[q.id] = (await dataSource.query(sqlOf(q), params, MAX_ROWS)).rows;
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
): Promise<PublishResult> {
  const parsed = publishSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`) };
  }
  const { title, params, queries, components, refreshMinutes } = parsed.data;
  const errors: string[] = [];

  const ids = new Set<string>();
  for (const q of queries) {
    if (ids.has(q.id)) errors.push(`id de consulta repetido: "${q.id}".`);
    ids.add(q.id);
    try {
      assertReadOnly(q.sql);
    } catch (e) {
      errors.push(`Consulta "${q.id}": ${(e as Error).message}`);
    }
    const known = new Set(params.map((p) => p.name));
    for (const name of placeholdersOf(q.sql)) {
      if (!known.has(name)) errors.push(`Consulta "${q.id}" usa {{${name}}}, mas esse parâmetro não foi declarado em params.`);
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

  const storedQueries: QueryDef[] = queries.map((q) => ({ id: q.id, title: q.title, tool: "sql", args: { sql: q.sql } }));
  const { data, errors: queryErrors } = await runQueries(storedQueries, values);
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

  const [dash] = await db
    .insert(dashboards)
    .values({
      conversationId,
      messageId,
      title,
      components,
      queries: storedQueries,
      paramDefs: params,
      sourceName: dataSource.name,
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
) {
  const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, dashboardId));
  if (!dash) throw new Error("Dashboard não encontrada.");
  const params = resolveParams(dash.paramDefs, given);
  const { data, errors } = await runQueries(dash.queries, params);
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
    return created;
  });

  await db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, dash.conversationId));
  return snap;
}

/** Congela: grava os números como versão e desliga a atualização automática. */
export async function freezeDashboard(dashboardId: string, userId: string, given: Record<string, unknown>, label?: string) {
  const snap = await refreshDashboard(dashboardId, userId, given, true, label?.trim() || "Congelada");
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

export async function dashboardForUser(dashboardId: string, userId: string) {
  const [row] = await db
    .select({ dash: dashboards })
    .from(dashboards)
    .innerJoin(conversations, eq(dashboards.conversationId, conversations.id))
    .where(and(eq(dashboards.id, dashboardId), eq(conversations.ownerId, userId)));
  return row?.dash ?? null;
}
