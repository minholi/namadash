import { beforeAll, describe, expect, it } from "vitest";
import { publishDashboard } from "../../server/dashboards";
import { db } from "../../server/db";
import { messages } from "../../server/schema";
import { app, call, newConversation, SAMPLE, setupDb, USER } from "./fixtures";

// O mesmo caminho que a tela usa, do banco à resposta JSON. A proteção real é aqui, no servidor.

beforeAll(setupDb);

async function dashboard(extra: Record<string, unknown> = {}) {
  const r = await publishDashboard(await newConversation(), null, USER, { ...SAMPLE, ...extra });
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.dashboardId;
}

describe("abrir uma dashboard", () => {
  it("abre e o SQL nunca vai para a tela", async () => {
    const id = await dashboard();
    const r = await call("GET", `/api/dashboards/${id}`);
    expect(r.status).toBe(200);
    expect(r.body.refreshMinutes).toBeNull();
    expect(JSON.stringify(r.body.queries)).not.toMatch(/select/i);
    expect(r.body.snapshot.data.totais.length).toBeGreaterThan(0);
  });

  it("id malformado volta como pedido inválido", async () => {
    expect((await call("GET", "/api/dashboards/nao-e-um-id")).status).toBe(422);
  });

  it("dashboard inexistente é 'não encontrado'", async () => {
    expect((await call("GET", "/api/dashboards/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});

describe("atualizar", () => {
  it("salva uma nova versão quando pedido", async () => {
    const id = await dashboard();
    const r = await call("POST", `/api/dashboards/${id}/refresh`, { save: true, params: {} });
    expect(r.status).toBe(200);
    expect(r.body.saved).toBe(true);
    expect(r.body.snapshots).toHaveLength(2);
  });

  it("prévia não salva versão", async () => {
    const id = await dashboard();
    const r = await call("POST", `/api/dashboards/${id}/refresh`, { save: false, params: { canal: "Parcerias" } });
    expect(r.status).toBe(200);
    expect(r.body.saved).toBe(false);
    expect(r.body.snapshot.id).toBeNull();
    expect(r.body.snapshots).toHaveLength(1);
  });

  it("filtro inválido volta como erro claro", async () => {
    const id = await dashboard();
    const r = await call("POST", `/api/dashboards/${id}/refresh`, { params: { canal: "Inventado" } });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/Canal/);
  });
});

describe("atualização automática", () => {
  it("muda o intervalo", async () => {
    const id = await dashboard();
    const r = await call("PATCH", `/api/dashboards/${id}`, { refreshMinutes: 15 });
    expect(r.status).toBe(200);
    expect((await call("GET", `/api/dashboards/${id}`)).body.refreshMinutes).toBe(15);
  });

  it.each([7, 0, "15"])("recusa intervalo inválido: %s", async (value) => {
    const id = await dashboard();
    expect((await call("PATCH", `/api/dashboards/${id}`, { refreshMinutes: value })).status).toBe(422);
  });
});

describe("congelar", () => {
  it("vira versão nova e a atualização automática desliga", async () => {
    const id = await dashboard({ refreshMinutes: 30 });
    const r = await call("POST", `/api/dashboards/${id}/freeze`, { params: { canal: "Parcerias" } });
    expect(r.status).toBe(200);
    expect(r.body.refreshMinutes).toBeNull();
    expect(r.body.snapshot.label).toBe("Congelada");
    expect(r.body.snapshots).toHaveLength(2);
    const after = await call("GET", `/api/dashboards/${id}`);
    expect(after.body.refreshMinutes).toBeNull();
    expect(after.body.snapshot.id).toBe(r.body.snapshot.id);
  });
});

describe("versões", () => {
  it("exclui uma versão, mas nunca a última que sobrou", async () => {
    const id = await dashboard();
    const saved = await call("POST", `/api/dashboards/${id}/refresh`, { save: true, params: {} });
    const [newest, first] = saved.body.snapshots as { id: string }[];
    expect((await call("DELETE", `/api/dashboards/${id}/snapshots/${first.id}`)).status).toBe(200);
    expect((await call("DELETE", `/api/dashboards/${id}/snapshots/${newest.id}`)).status).toBe(409);
  });

  it("renomeia uma versão", async () => {
    const id = await dashboard();
    const { body } = await call("GET", `/api/dashboards/${id}`);
    const sid = body.snapshot.id;
    const r = await call("PATCH", `/api/dashboards/${id}/snapshots/${sid}`, { label: "Fechamento" });
    expect(r.status).toBe(200);
    expect((r.body.snapshots as { id: string; label: string }[])[0]).toMatchObject({ id: sid, label: "Fechamento" });
  });
});

describe("conversas", () => {
  it("cria, lista e abre uma conversa", async () => {
    const created = await call("POST", "/api/conversations");
    expect(created.status).toBe(200);
    const id = created.body.id as string;
    const list = await call("GET", "/api/conversations");
    expect((list.body as { id: string }[]).some((c) => c.id === id)).toBe(true);
    const opened = await call("GET", `/api/conversations/${id}`);
    expect(opened.status).toBe(200);
    expect(opened.body.title).toBe("Nova conversa");
  });

  it("renomeia e apaga a conversa", async () => {
    const id = await newConversation();
    expect((await call("PATCH", `/api/conversations/${id}`, { title: "Análise de vendas" })).status).toBe(200);
    expect((await call("GET", `/api/conversations/${id}`)).body.title).toBe("Análise de vendas");
    expect((await call("DELETE", `/api/conversations/${id}`)).status).toBe(200);
    expect((await call("GET", `/api/conversations/${id}`)).status).toBe(404);
  });

  it("cria uma dashboard de exemplo na conversa", async () => {
    const id = await newConversation();
    const r = await call("POST", `/api/conversations/${id}/demo`);
    expect(r.status).toBe(200);
    expect(r.body.dashboardId).toBeTruthy();
    const after = await call("GET", `/api/conversations/${id}`);
    expect(after.body.dashboards).toHaveLength(1);
    expect(after.body.messages).toHaveLength(1);
  });
});

describe("apagar", () => {
  async function conversationWithReply() {
    const conv = await newConversation();
    const [question, reply] = await db
      .insert(messages)
      .values([
        { conversationId: conv, role: "user", content: "Mostra os pedidos", authorId: USER },
        { conversationId: conv, role: "assistant", content: "Pronto, montei a dashboard." },
      ])
      .returning();
    const r = await publishDashboard(conv, reply.id, USER, SAMPLE);
    if (!r.ok) throw new Error(r.errors.join("; "));
    return { conv, question: question.id, reply: reply.id, dashboard: r.dashboardId };
  }

  it("apagar uma pergunta não mexe na dashboard", async () => {
    const t = await conversationWithReply();
    const r = await call("DELETE", `/api/conversations/${t.conv}/messages/${t.question}`);
    expect(r.status).toBe(200);
    expect(r.body.deletedDashboards).toEqual([]);
    const after = await call("GET", `/api/conversations/${t.conv}`);
    expect(after.body.messages.map((m: { id: string }) => m.id)).toEqual([t.reply]);
    expect(after.body.dashboards).toHaveLength(1);
  });

  it("apagar a resposta da IA leva junto a dashboard que ela criou", async () => {
    const t = await conversationWithReply();
    const r = await call("DELETE", `/api/conversations/${t.conv}/messages/${t.reply}`);
    expect(r.body.deletedDashboards).toEqual([t.dashboard]);
    expect((await call("GET", `/api/dashboards/${t.dashboard}`)).status).toBe(404);
  });

  it("mensagem de outra conversa é 'não encontrada'", async () => {
    const t = await conversationWithReply();
    const other = await newConversation();
    expect((await call("DELETE", `/api/conversations/${other}/messages/${t.question}`)).status).toBe(404);
  });

  it("apagar uma dashboard mantém a conversa e as mensagens", async () => {
    const t = await conversationWithReply();
    expect((await call("DELETE", `/api/dashboards/${t.dashboard}`)).status).toBe(200);
    const after = await call("GET", `/api/conversations/${t.conv}`);
    expect(after.body.dashboards).toEqual([]);
    expect(after.body.messages).toHaveLength(2);
  });
});

describe("uso da IA", () => {
  it("admin consulta o resumo de uso", async () => {
    const r = await call("GET", "/api/admin/usage?days=7");
    expect(r.status).toBe(200);
    expect(r.body.days).toHaveLength(7);
    expect(r.body.totals).toMatchObject({ runs: 0, tokens: 0 });
  });
});

describe("parar geração", () => {
  it("responde que nada foi interrompido quando a conversa está ociosa", async () => {
    const conv = await newConversation();
    const r = await call("POST", `/api/conversations/${conv}/stop`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, stopped: false });
  });

  it("conversa inexistente é 'não encontrado'", async () => {
    expect((await call("POST", "/api/conversations/00000000-0000-4000-8000-000000000000/stop")).status).toBe(404);
  });
});

describe("chat em modo demonstração", () => {
  it("publica uma dashboard de exemplo e fecha o fluxo de eventos", async () => {
    const conv = await newConversation();
    const res = await app.request(`/api/conversations/${conv}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Quero ver os pedidos" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const stream = await res.text();
    expect(stream).toContain("event: text");
    expect(stream).toContain("event: dashboard");
    expect(stream).toContain("event: done");
    const opened = await call("GET", `/api/conversations/${conv}`);
    expect(opened.body.dashboards).toHaveLength(1);
    expect(opened.body.messages).toHaveLength(2);
  });
});
