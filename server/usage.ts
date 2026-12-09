import { randomUUID } from "node:crypto";
import { asc, eq, gte } from "drizzle-orm";
import { db } from "./db";
import { aiRuns, conversations } from "./schema";

function positiveInt(value: string | undefined, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function dailyTokenLimit(): number {
  return positiveInt(process.env.AI_DAILY_TOKEN_LIMIT);
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export type AiBudget = { limit: number; used: number; remaining: number; exceeded: boolean };
export type Reservation = { id: string; tokens: number };

function turnReservationTokens(): number {
  return positiveInt(process.env.AI_TURN_RESERVATION_TOKENS, 20_000);
}

const reservations = new Map<string, Reservation>();
let admissionQueue: Promise<unknown> = Promise.resolve();

const reservedTokens = () => [...reservations.values()].reduce((sum, reservation) => sum + reservation.tokens, 0);

/** Uso de tokens desde a meia-noite local (commitado + reservado) e o teto diário. */
export async function aiBudget(): Promise<AiBudget> {
  const limit = dailyTokenLimit();
  if (!limit) return { limit: 0, used: 0, remaining: 0, exceeded: false };
  const rows = await db.select({ tokens: aiRuns.totalTokens }).from(aiRuns).where(gte(aiRuns.createdAt, startOfToday()));
  const committed = rows.reduce((sum, row) => sum + (row.tokens ?? 0), 0);
  const used = committed + reservedTokens();
  return { limit, used, remaining: Math.max(0, limit - used), exceeded: used >= limit };
}

export type AiAdmission = { ok: true; reservation: Reservation | null } | { ok: false; budget: AiBudget };

/** Reserva parte do teto antes do turno; a fila serializa as admissões concorrentes. */
export async function reserveAiBudget(): Promise<AiAdmission> {
  const task = admissionQueue.then(async (): Promise<AiAdmission> => {
    const budget = await aiBudget();
    if (!budget.limit) return { ok: true, reservation: null };
    const tokens = Math.min(turnReservationTokens(), Math.max(0, budget.limit - budget.used));
    if (tokens <= 0) return { ok: false, budget };
    const reservation = { id: randomUUID(), tokens };
    reservations.set(reservation.id, reservation);
    return { ok: true, reservation };
  });
  admissionQueue = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

export function settleAiBudget(reservationId: string) {
  reservations.delete(reservationId);
}

type DayUsage = { date: string; runs: number; tokens: number; errors: number; latencyMs: number };

export type UsageSummary = {
  budget: AiBudget;
  today: DayUsage;
  days: DayUsage[];
  totals: { runs: number; tokens: number; errors: number; avgLatencyMs: number | null; toolCalls: number };
  topConversations: { conversationId: string | null; title: string | null; runs: number; tokens: number }[];
};

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function emptyDay(date: string): DayUsage {
  return { date, runs: 0, tokens: 0, errors: 0, latencyMs: 0 };
}

/** Resumo para a tela do administrador: últimos N dias, com o dia de hoje sempre presente. */
export async function usageSummary(requestedDays = 7): Promise<UsageSummary> {
  const days = Math.min(90, Math.max(1, Math.floor(requestedDays)));
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (days - 1));

  const rows = await db
    .select({
      conversationId: aiRuns.conversationId,
      title: conversations.title,
      tokens: aiRuns.totalTokens,
      latencyMs: aiRuns.latencyMs,
      toolCalls: aiRuns.toolCalls,
      error: aiRuns.error,
      createdAt: aiRuns.createdAt,
    })
    .from(aiRuns)
    .leftJoin(conversations, eq(aiRuns.conversationId, conversations.id))
    .where(gte(aiRuns.createdAt, since))
    .orderBy(asc(aiRuns.createdAt));

  const byDay = new Map<string, DayUsage>();
  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setDate(since.getDate() + i);
    byDay.set(dayKey(d), emptyDay(dayKey(d)));
  }

  const byConversation = new Map<string, { conversationId: string | null; title: string | null; runs: number; tokens: number }>();
  let totalTokens = 0;
  let totalErrors = 0;
  let totalLatency = 0;
  let latencyCount = 0;
  let totalToolCalls = 0;

  for (const row of rows) {
    const key = dayKey(row.createdAt);
    const day = byDay.get(key) ?? emptyDay(key);
    const tokens = row.tokens ?? 0;
    day.runs += 1;
    day.tokens += tokens;
    if (row.error) day.errors += 1;
    if (row.latencyMs !== null) day.latencyMs += row.latencyMs;
    byDay.set(key, day);

    totalTokens += tokens;
    totalToolCalls += row.toolCalls ?? 0;
    if (row.error) totalErrors += 1;
    if (row.latencyMs !== null) {
      totalLatency += row.latencyMs;
      latencyCount += 1;
    }

    const conversationKey = row.conversationId ?? "(sem conversa)";
    const entry = byConversation.get(conversationKey) ?? {
      conversationId: row.conversationId,
      title: row.title ?? null,
      runs: 0,
      tokens: 0,
    };
    entry.runs += 1;
    entry.tokens += tokens;
    byConversation.set(conversationKey, entry);
  }

  const dayList = [...byDay.values()].map((day) => ({
    ...day,
    // A média por dia só faz sentido com pelo menos uma execução.
    latencyMs: day.runs ? Math.round(day.latencyMs / day.runs) : 0,
  }));

  return {
    budget: await aiBudget(),
    today: dayList[dayList.length - 1] ?? emptyDay(dayKey(new Date())),
    days: dayList,
    totals: {
      runs: rows.length,
      tokens: totalTokens,
      errors: totalErrors,
      avgLatencyMs: latencyCount ? Math.round(totalLatency / latencyCount) : null,
      toolCalls: totalToolCalls,
    },
    topConversations: [...byConversation.values()].sort((a, b) => b.tokens - a.tokens).slice(0, 5),
  };
}
