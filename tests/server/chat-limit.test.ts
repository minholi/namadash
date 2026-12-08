import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../server/db";
import { messages } from "../../server/schema";
import { bootstrapSources } from "../../server/sources";
import type { ChatEvent } from "../../server/chat";
import { newConversation, setupDb, USER } from "./fixtures";

// O loop de ferramentas precisa avisar o modelo perto do limite e explicar a parada,
// em vez de salvar uma resposta cortada no meio de uma frase.

const state = vi.hoisted(() => {
  const previous = { steps: process.env.CHAT_MAX_STEPS, key: process.env.OPENAI_API_KEY };
  process.env.CHAT_MAX_STEPS = "5";
  return {
    calls: [] as Array<{ input: Array<Record<string, unknown>> }>,
    previous,
    mode: "loop" as "loop" | "truncated" | "wait",
  };
});

vi.mock("openai", () => {
  class FakeOpenAI {
    responses = {
      create: async (body: { input: Array<Record<string, unknown>> }, options?: { signal?: AbortSignal }) => {
        state.calls.push(structuredClone(body));
        if (state.mode === "truncated") {
          return (async function* () {
            yield { type: "response.output_text.delta", delta: "Vou analisar os dados" };
          })();
        }
        if (state.mode === "wait") {
          return (async function* () {
            yield { type: "response.output_text.delta", delta: "Vou analisar os dados" };
            await new Promise<void>((resolve, reject) => {
              if (options?.signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
              const timer = setTimeout(resolve, 5000);
              options?.signal?.addEventListener(
                "abort",
                () => {
                  clearTimeout(timer);
                  reject(new DOMException("Aborted", "AbortError"));
                },
                { once: true },
              );
            });
            yield { type: "response.completed", response: { output: [] } };
          })();
        }
        const callId = `call_${state.calls.length}`;
        return (async function* () {
          yield {
            type: "response.completed",
            response: {
              output: [{ type: "function_call", name: "describe_data", arguments: "{}", call_id: callId }],
            },
          };
        })();
      },
    };
  }
  return { default: FakeOpenAI };
});

beforeAll(async () => {
  await setupDb();
  await bootstrapSources();
  process.env.OPENAI_API_KEY = "test-key";
});

afterAll(() => {
  if (state.previous.steps === undefined) delete process.env.CHAT_MAX_STEPS;
  else process.env.CHAT_MAX_STEPS = state.previous.steps;
  if (state.previous.key === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = state.previous.key;
});

describe("limite de etapas do chat", () => {
  it("avisa o modelo antes do fim e explica a parada na resposta salva", async () => {
    state.mode = "loop";
    state.calls.length = 0;
    const conversationId = await newConversation();
    const events: ChatEvent[] = [];
    const { chatTurn } = await import("../../server/chat");

    await chatTurn(conversationId, USER, "Analise tudo", (event) => events.push(event));

    expect(state.calls).toHaveLength(5);
    expect(state.calls[2].input).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: "user",
          content: expect.stringContaining("restam 3 etapas"),
        }),
      ]),
    );

    const text = events
      .filter((event): event is Extract<ChatEvent, { type: "text" }> => event.type === "text")
      .map((event) => event.delta)
      .join("");
    expect(text).toContain("limite de 5 etapas");

    const saved = await db.select({ content: messages.content }).from(messages).where(eq(messages.conversationId, conversationId));
    const assistant = saved.find((m) => m.content.includes("limite de 5 etapas"));
    expect(assistant).toBeTruthy();
    expect(assistant?.content).toContain("dashboard não foi publicada");
    expect(events.at(-1)).toMatchObject({ type: "done" });
  });

  it("não trata um stream cortado como se a resposta estivesse completa", async () => {
    state.mode = "truncated";
    state.calls.length = 0;
    const conversationId = await newConversation();
    const events: ChatEvent[] = [];
    const { chatTurn } = await import("../../server/chat");

    await chatTurn(conversationId, USER, "Analise os dados", (event) => events.push(event));

    const text = events
      .filter((event): event is Extract<ChatEvent, { type: "text" }> => event.type === "text")
      .map((event) => event.delta)
      .join("");
    expect(text).toContain("Vou analisar os dados");
    const errorEvent = events.find((event): event is Extract<ChatEvent, { type: "error" }> => event.type === "error");
    expect(errorEvent?.message).toContain("interrompida antes do fim");
    expect(events.at(-1)).toMatchObject({ type: "done" });

    const saved = await db.select({ content: messages.content }).from(messages).where(eq(messages.conversationId, conversationId));
    expect(saved.some((m) => m.content.includes("interrompida antes do fim"))).toBe(true);
  });

  it("interrompe a geração em andamento e salva a resposta parcial", async () => {
    state.mode = "wait";
    state.calls.length = 0;
    const conversationId = await newConversation();
    const events: ChatEvent[] = [];
    const { chatIsBusy, chatTurn, stopChatTurn } = await import("../../server/chat");

    const run = chatTurn(conversationId, USER, "Analise os dados", (event) => events.push(event));
    for (let i = 0; i < 100 && !events.some((event) => event.type === "text"); i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(chatIsBusy(conversationId)).toBe(true);
    await expect(chatTurn(conversationId, USER, "Outra análise", () => undefined)).rejects.toThrow(/em andamento/);
    expect(stopChatTurn(conversationId)).toBe(true);
    await run;

    expect(chatIsBusy(conversationId)).toBe(false);
    const text = events
      .filter((event): event is Extract<ChatEvent, { type: "text" }> => event.type === "text")
      .map((event) => event.delta)
      .join("");
    expect(text).toContain("Vou analisar os dados");
    expect(text).toContain("interrompida por você");
    expect(events.at(-1)).toMatchObject({ type: "done" });

    const saved = await db.select({ content: messages.content }).from(messages).where(eq(messages.conversationId, conversationId));
    expect(saved.some((m) => m.content.includes("interrompida por você"))).toBe(true);
  });
});
