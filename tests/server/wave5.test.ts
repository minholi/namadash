import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { aiBudget, reserveAiBudget, settleAiBudget } from "../../server/usage";
import { db } from "../../server/db";
import { aiRuns } from "../../server/schema";
import { setupDb } from "./fixtures";

const previousLimit = process.env.AI_DAILY_TOKEN_LIMIT;
const previousReservation = process.env.AI_TURN_RESERVATION_TOKENS;

beforeEach(async () => {
  await setupDb();
  await db.delete(aiRuns);
  process.env.AI_DAILY_TOKEN_LIMIT = "100";
  process.env.AI_TURN_RESERVATION_TOKENS = "100";
});
afterAll(() => {
  if (previousLimit === undefined) delete process.env.AI_DAILY_TOKEN_LIMIT;
  else process.env.AI_DAILY_TOKEN_LIMIT = previousLimit;
  if (previousReservation === undefined) delete process.env.AI_TURN_RESERVATION_TOKENS;
  else process.env.AI_TURN_RESERVATION_TOKENS = previousReservation;
});

describe("reserva do orçamento de IA", () => {
  it("serializa duas admissões concorrentes e aceita só uma", async () => {
    const [a, b] = await Promise.all([reserveAiBudget(), reserveAiBudget()]);
    const accepted = [a, b].filter((admission) => admission.ok);
    expect(accepted).toHaveLength(1);
    for (const admission of [a, b]) {
      if (admission.ok && admission.reservation) settleAiBudget(admission.reservation.id);
    }
  });

  it("recusa o turno quando o restante é menor que a reserva inteira", async () => {
    await db.insert(aiRuns).values({ model: "teste", totalTokens: 60 });
    process.env.AI_TURN_RESERVATION_TOKENS = "50";
    const admission = await reserveAiBudget();
    expect(admission.ok).toBe(false);
    if (!admission.ok) expect(admission.budget.remaining).toBe(40);
  });

  it("conta a reserva no uso e libera ao liquidar", async () => {
    const admission = await reserveAiBudget();
    expect(admission.ok).toBe(true);
    if (!admission.ok || !admission.reservation) return;
    expect((await aiBudget()).used).toBe(100);
    settleAiBudget(admission.reservation.id);
    expect((await aiBudget()).used).toBe(0);
  });
});
