import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../server/db";
import { aiRuns } from "../../server/schema";
import { aiBudget, usageSummary } from "../../server/usage";
import { newConversation, setupDb } from "./fixtures";

// Uso e teto diário da IA. As datas são explícitas para o teste não depender do relógio.

const previousLimit = process.env.AI_DAILY_TOKEN_LIMIT;

beforeAll(async () => {
  await setupDb();
  delete process.env.AI_DAILY_TOKEN_LIMIT;
});

beforeEach(async () => {
  await db.delete(aiRuns);
  delete process.env.AI_DAILY_TOKEN_LIMIT;
});

afterAll(() => {
  if (previousLimit === undefined) delete process.env.AI_DAILY_TOKEN_LIMIT;
  else process.env.AI_DAILY_TOKEN_LIMIT = previousLimit;
});

async function seed() {
  const conversationId = await newConversation();
  const now = new Date();
  const yesterday = new Date(now.getTime() - 86_400_000);
  await db.insert(aiRuns).values([
    { conversationId, model: "teste", promptTokens: 100, completionTokens: 40, totalTokens: 140, latencyMs: 1000, toolCalls: 2, createdAt: now },
    { conversationId, model: "teste", promptTokens: 60, completionTokens: 20, totalTokens: 80, latencyMs: 500, toolCalls: 1, createdAt: now },
    { conversationId, model: "teste", promptTokens: 20, completionTokens: 10, totalTokens: 30, latencyMs: 300, toolCalls: 0, createdAt: yesterday },
  ]);
  return conversationId;
}

describe("orçamento diário de IA", () => {
  it("sem limite configurado, não bloqueia", async () => {
    await seed();
    const budget = await aiBudget();
    expect(budget).toEqual({ limit: 0, used: 0, remaining: 0, exceeded: false });
  });

  it("soma os tokens do dia e bloqueia ao atingir o teto", async () => {
    await seed();
    process.env.AI_DAILY_TOKEN_LIMIT = "200";
    const budget = await aiBudget();
    expect(budget.used).toBe(220);
    expect(budget.exceeded).toBe(true);
    expect(budget.remaining).toBe(0);
  });
});

describe("resumo de uso", () => {
  it("traz dias, totais e as conversas que mais consumiram", async () => {
    delete process.env.AI_DAILY_TOKEN_LIMIT;
    const conversationId = await seed();
    const summary = await usageSummary(7);
    expect(summary.days).toHaveLength(7);
    expect(summary.today.runs).toBe(2);
    expect(summary.today.tokens).toBe(220);
    expect(summary.totals.tokens).toBe(250);
    expect(summary.totals.runs).toBe(3);
    expect(summary.totals.errors).toBe(0);
    expect(summary.topConversations[0]).toMatchObject({ conversationId, runs: 3, tokens: 250 });
    expect(summary.budget.limit).toBe(0);
  });
});
