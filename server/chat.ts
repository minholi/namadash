import { asc, desc, eq } from "drizzle-orm";
import OpenAI from "openai";
import { CATALOG_INSTRUCTIONS } from "./catalogo";
import { dataSource } from "./sources";
import type { DataSource } from "./sources";
import { publishDashboard } from "./dashboards";
import { db } from "./db";
import { conversations, dashboards, messages } from "./schema";

// Chave e modelo vêm do ambiente. Sem chave, o app roda em modo demonstração.
const MODEL = process.env.OPENAI_MODEL ?? "gpt-6-luna";
const MAX_STEPS = 8;

export type ChatEvent =
  | { type: "text"; delta: string }
  | { type: "status"; text: string }
  | { type: "dashboard"; id: string }
  | { type: "error"; message: string }
  | { type: "done"; demo: boolean };

type Emit = (event: ChatEvent) => void;

type ToolDef = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  /** Nome original no servidor MCP, quando for uma ferramenta repassada. */
  mcpName?: string;
};

type PreparedTools = {
  defs: ToolDef[];
  mcpNames: Map<string, string>;
  publishKind: "sql" | "mcp";
  queryTools: string[];
};

const PUBLISH_SQL: ToolDef = {
  name: "publish_dashboard",
  description:
    "Publica (ou republica) a dashboard desta conversa. O app roda as consultas, valida os componentes e mostra a dashboard ao lado do chat. Se algo estiver errado, devolve a lista de erros para você corrigir e chamar de novo.",
  input_schema: {
    type: "object",
    properties: {
      title: { type: "string" },
      refreshMinutes: {
        type: ["integer", "null"],
        enum: [5, 15, 30, 60, 360, 1440, null],
        description:
          "De quantos em quantos minutos os números se atualizam sozinhos enquanto a dashboard está aberta. null = congelada. Omita para manter a configuração atual.",
      },
      params: {
        type: "array",
        description: "Filtros que a pessoa pode mudar depois.",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            label: { type: "string" },
            type: { type: "string", enum: ["text", "number", "date", "select"] },
            default: { type: ["string", "number", "null"] },
            options: { type: "array", items: { type: "string" } },
          },
          required: ["name", "label", "type"],
        },
      },
      queries: {
        type: "array",
        items: {
          type: "object",
          properties: { id: { type: "string" }, title: { type: "string" }, sql: { type: "string" } },
          required: ["id", "title", "sql"],
        },
      },
      components: { type: "array", description: "Lista plana de componentes A2UI.", items: { type: "object" } },
    },
    required: ["title", "queries", "components"],
  },
};

function publishMcp(queryTools: string[]): ToolDef {
  return {
    name: "publish_dashboard",
    description:
      "Publica (ou republica) a dashboard desta conversa usando consultas de ferramentas MCP. O app valida a allowlist, roda cada consulta e mostra a dashboard. Se algo estiver errado, devolve a lista de erros para corrigir.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        refreshMinutes: {
          type: ["integer", "null"],
          enum: [5, 15, 30, 60, 360, 1440, null],
          description: "Intervalo de atualização em minutos; null = congelada. Omita para manter o atual.",
        },
        params: {
          type: "array",
          description: "Filtros que a pessoa pode mudar depois.",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              label: { type: "string" },
              type: { type: "string", enum: ["text", "number", "date", "select"] },
              default: { type: ["string", "number", "null"] },
              options: { type: "array", items: { type: "string" } },
            },
            required: ["name", "label", "type"],
          },
        },
        queries: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              tool: {
                type: "string",
                ...(queryTools.length ? { enum: queryTools } : { description: "Nenhuma ferramenta de consulta foi detectada nesta fonte." }),
              },
              args: {
                type: "object",
                description: 'Argumentos da ferramenta. Use {"$param":"nome"} no lugar de um valor de filtro.',
              },
            },
            required: ["id", "title", "tool", "args"],
          },
        },
        components: { type: "array", description: "Lista plana de componentes A2UI.", items: { type: "object" } },
      },
      required: ["title", "queries", "components"],
    },
  };
}

const SQL_TOOLS: ToolDef[] = [
  {
    name: "describe_data",
    description: "Devolve as tabelas e colunas que você pode consultar. Chame antes de escrever qualquer SQL.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "run_query",
    description:
      "Roda UMA consulta SELECT de leitura para explorar os dados e ver as linhas (no máximo 30 voltam). Use {{nome}} para parâmetros e passe os valores em params.",
    input_schema: {
      type: "object",
      properties: {
        sql: { type: "string", description: "Consulta SELECT ou WITH...SELECT." },
        params: { type: "object", description: "Valores dos {{parâmetros}} usados no SQL.", additionalProperties: true },
      },
      required: ["sql"],
    },
  },
];

function safeName(name: string) {
  return `mcp_${name.replace(/[^a-zA-Z0-9_-]/g, "_")}`.slice(0, 64);
}

export async function prepareTools(source: DataSource): Promise<PreparedTools> {
  if (source.kind === "simulated") {
    return { defs: [...SQL_TOOLS, PUBLISH_SQL], mcpNames: new Map(), publishKind: "sql", queryTools: [] };
  }
  const tools = (await source.listTools()).filter((t) => t.readOnly);
  const defs: ToolDef[] = [];
  const mcpNames = new Map<string, string>();
  const used = new Set<string>();
  for (const tool of tools) {
    let name = safeName(tool.name);
    let n = 2;
    while (used.has(name)) name = `${safeName(tool.name).slice(0, 60)}_${n++}`;
    used.add(name);
    mcpNames.set(name, tool.name);
    defs.push({
      name,
      description: `[MCP: ${tool.name}] ${tool.description}`.slice(0, 6000),
      input_schema: (tool.inputSchema as Record<string, unknown>) ?? { type: "object", properties: {} },
      mcpName: tool.name,
    });
  }
  const queryTools = tools.filter((t) => t.queryCapable).map((t) => t.name);
  defs.push(publishMcp(queryTools));
  return { defs, mcpNames, publishKind: "mcp", queryTools };
}

async function systemPrompt(conversationId: string, source: DataSource, prepared: PreparedTools): Promise<string> {
  const [latest] = await db
    .select()
    .from(dashboards)
    .where(eq(dashboards.conversationId, conversationId))
    .orderBy(desc(dashboards.createdAt))
    .limit(1);
  const current = latest
    ? `\nDASHBOARD ATUAL desta conversa (id ${latest.id}). Para alterá-la, chame publish_dashboard com a versão COMPLETA já modificada:\n` +
      JSON.stringify({ title: latest.title, params: latest.paramDefs, queries: latest.queries, components: latest.components })
    : "\nAinda não há dashboard nesta conversa.";

  const mcp = source.kind === "mcp";
  const discovery = mcp
    ? `1. Use as ferramentas mcp_* para descobrir o schema e consultar os dados. Comece pelas ferramentas de busca, navegação ou schema; confira os números antes de publicar.
2. Para publicar, use publish_dashboard com queries no formato {id, title, tool, args}. "tool" precisa ser uma das ferramentas que alimentam dashboards: ${prepared.queryTools.join(", ") || "(nenhuma detectada; peça ajuda ao administrador)"}. Em args, use {"$param":"nome"} no lugar de um valor de filtro — nunca concatene valores em texto.`
    : `1. Chame describe_data antes de escrever SQL. Use run_query para espiar os dados e conferir que os números fazem sentido.
2. Publique com publish_dashboard usando queries {id, title, sql}. Se voltar erro, corrija e publique de novo.`;

  return `Você é o assistente de dados do namadash. Conversa em português do Brasil com pessoas que NÃO são técnicas: explique em linguagem simples, sem jargão de banco de dados.

Seu trabalho: entender a pergunta, explorar os dados e, quando fizer sentido, montar uma dashboard. Também serve para brainstorm: pode só conversar e sugerir análises sem publicar nada.

Como trabalhar:
${discovery}
3. Depois de publicar, diga em 2 a 4 frases o que a dashboard mostra, de qual fonte vêm os números e o que mais dá para aprofundar. Não repita os números linha a linha.
4. Mensagens que começam com "[Ação na dashboard]" vêm de um clique em um botão da dashboard: trate como um pedido de aprofundamento e atualize ou crie a dashboard.
5. Nunca invente números. Só use o que as consultas devolveram.
5b. Atualização automática: só passe refreshMinutes quando a pessoa pedir (ex.: "atualize a cada hora" → 60; "congela os números" → null). A pessoa também pode mudar isso no painel da dashboard.
6. FONTE DOS DADOS: ${source.simulated ? "SIMULADA (dados fictícios para teste). Avise a pessoa disso na primeira resposta com números." : "a fonte MCP conectada, com as permissões da própria pessoa."}
${mcp ? "\nNa fonte MCP, ignore {{nome}} dentro de args de ferramentas; use {\"$param\":\"nome\"} para filtros." : ""}

${await source.describe()}

${CATALOG_INSTRUCTIONS}

Boas dashboards: comece por 3 a 4 indicadores (Stat) em uma Row, depois 1 a 3 gráficos, e uma DataTable se houver detalhe. Dê um título (Text com "## Título") e um subtítulo curto (Text variant "caption") dizendo o período e os filtros. Para perguntas simples, poucos componentes legíveis no celular. Quando a pessoa pedir uma análise mais completa ou sofisticada (comparativos, coortes, funis, metas, distribuições), use toda a variedade de componentes acima, com várias consultas, e organize em Tabs se ficar grande. Use as opções de cada gráfico (metas em referenceLines, rótulos, títulos de eixo, comparativo nos Stat).
${current}`;
}

function toMessages(history: { role: string; content: string }[]): OpenAI.Responses.ResponseInputItem[] {
  return history
    .filter((m) => m.content.trim())
    .map((m) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content }));
}

function jsonForModel(value: unknown): string {
  const text = JSON.stringify(value);
  return text.length > 8000 ? text.slice(0, 8000) + "…(cortado)" : text;
}

async function runTool(
  name: string,
  input: Record<string, unknown>,
  ctx: { conversationId: string; messageId: string; userId: string; emit: Emit; source: DataSource; prepared: PreparedTools },
): Promise<{ content: string; isError: boolean }> {
  try {
    if (name === "describe_data") {
      const result = await ctx.source.callTool("describe_data", {});
      return { content: result.text ?? jsonForModel(result.data ?? result), isError: false };
    }
    if (name === "run_query") {
      ctx.emit({ type: "status", text: "Consultando os dados…" });
      const params = (input.params && typeof input.params === "object" ? input.params : {}) as Record<string, unknown>;
      const result = await ctx.source.callTool("run_query", { sql: String(input.sql ?? ""), params }, 30);
      return {
        content: jsonForModel({ columns: result.columns, rows: result.rows, mais_linhas: result.truncated, data: result.data }),
        isError: false,
      };
    }
    if (ctx.prepared.mcpNames.has(name)) {
      const toolName = ctx.prepared.mcpNames.get(name)!;
      ctx.emit({ type: "status", text: `Usando ${toolName}…` });
      const result = await ctx.source.callTool(toolName, input, 30);
      return { content: jsonForModel({ columns: result.columns, rows: result.rows, texto: result.text, data: result.data, truncado: result.truncated }), isError: false };
    }
    if (name === "publish_dashboard") {
      ctx.emit({ type: "status", text: "Montando a dashboard…" });
      const result = await publishDashboard(ctx.conversationId, ctx.messageId, ctx.userId, input, ctx.source);
      if (!result.ok) {
        return { content: "A dashboard NÃO foi publicada. Corrija e chame de novo:\n- " + result.errors.join("\n- "), isError: true };
      }
      ctx.emit({ type: "dashboard", id: result.dashboardId });
      return { content: `Dashboard publicada e já visível para a pessoa. Linhas por consulta: ${result.summary}.`, isError: false };
    }
    return { content: `Ferramenta desconhecida: ${name}`, isError: true };
  } catch (e) {
    return { content: e instanceof Error ? e.message : "Erro inesperado.", isError: true };
  }
}

/** Um turno do chat: grava a mensagem da pessoa, deixa a IA trabalhar (com ferramentas) e grava a resposta. */
export async function chatTurn(conversationId: string, userId: string, userText: string, emit: Emit, aborted: () => boolean) {
  const source = dataSource;
  await db.insert(messages).values({ conversationId, role: "user", content: userText, authorId: userId });
  const [conv] = await db.select().from(conversations).where(eq(conversations.id, conversationId));
  if (conv && conv.title === "Nova conversa") {
    const title = userText.replace(/^\[Ação na dashboard\]\s*/, "").slice(0, 70).trim() || "Nova conversa";
    await db.update(conversations).set({ title }).where(eq(conversations.id, conversationId));
  }
  const [assistantRow] = await db
    .insert(messages)
    .values({ conversationId, role: "assistant", content: "" })
    .returning();

  let reply = "";
  const say = (delta: string) => {
    reply += delta;
    emit({ type: "text", delta });
  };

  const demo = !process.env.OPENAI_API_KEY;
  try {
    const prepared = await prepareTools(source);
    const ctx = { conversationId, messageId: assistantRow.id, userId, emit, source, prepared };
    if (demo && source.kind === "simulated") {
      await demoTurn(ctx, say);
    } else if (demo) {
      say("A fonte MCP está configurada, mas a chave da IA ainda não. Preencha `OPENAI_API_KEY` para conversar com os dados.");
    } else {
      const client = new OpenAI();
      const history = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(asc(messages.createdAt));
      const instructions = await systemPrompt(conversationId, source, ctx.prepared);
      const input: OpenAI.Responses.ResponseInputItem[] = toMessages(history.filter((m) => m.id !== assistantRow.id));
      const tools: OpenAI.Responses.FunctionTool[] = ctx.prepared.defs.map((t) => ({
        type: "function",
        name: t.name,
        description: t.description,
        parameters: t.input_schema,
        strict: false,
      }));

      for (let step = 0; step < MAX_STEPS && !aborted(); step++) {
        const stream = await client.responses.create({ model: MODEL, instructions, input, tools, stream: true });
        let output: OpenAI.Responses.ResponseOutputItem[] = [];
        for await (const event of stream) {
          if (event.type === "response.output_text.delta") say(event.delta);
          else if (event.type === "response.completed") output = event.response.output;
          else if (event.type === "response.failed" || event.type === "response.incomplete") {
            throw new Error(`resposta ${event.type}: ${event.response.error?.message ?? event.response.incomplete_details?.reason ?? ""}`);
          }
        }
        const calls = output.filter((o): o is OpenAI.Responses.ResponseFunctionToolCall => o.type === "function_call");
        if (calls.length === 0) break;

        // Devolve tudo o que o modelo produziu (raciocínio incluído) e depois o resultado de cada ferramenta.
        input.push(...(output as OpenAI.Responses.ResponseInputItem[]));
        for (const call of calls) {
          let result: { content: string; isError: boolean };
          try {
            result = await runTool(call.name, JSON.parse(call.arguments || "{}") as Record<string, unknown>, ctx);
          } catch {
            result = { content: "Os argumentos da ferramenta não eram um JSON válido. Chame de novo.", isError: true };
          }
          input.push({ type: "function_call_output", call_id: call.call_id, output: result.content });
        }
        if (reply && !reply.endsWith("\n")) say("\n\n");
      }
    }
  } catch (e) {
    // Nunca mostrar erro bruto do provedor (pode carregar detalhes do pedido): registra e mostra algo simples.
    console.error("Erro na conversa:", e instanceof Error ? e.message : e);
    const text = e instanceof Error ? e.message : "";
    const sourceProblem = source.kind === "mcp" && /mcp|streamable|connect|fetch|econn|unauthorized|401|403/i.test(text);
    emit({
      type: "error",
      message: sourceProblem
        ? "Não consegui conectar à fonte de dados. Abra o diagnóstico da fonte e teste a conexão."
        : "Não consegui falar com a IA agora. Tente de novo em instantes.",
    });
  } finally {
    await db.update(messages).set({ content: reply.trim() || "(sem resposta)" }).where(eq(messages.id, assistantRow.id));
    await db.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, conversationId));
    emit({ type: "done", demo });
  }
}

// ---------- modo demonstração: uma dashboard fixa pelo mesmo caminho de publicação ----------

async function demoTurn(
  ctx: { conversationId: string; messageId: string; userId: string; emit: Emit; source: DataSource; prepared: PreparedTools },
  say: (t: string) => void,
) {
  say(
    "**Modo demonstração:** a chave da IA ainda não foi configurada, então não estou lendo sua pergunta. " +
      "Montei uma dashboard de exemplo com dados fictícios para você testar o restante do app " +
      "(atualização automática, congelar, versionar).\n\n",
  );
  const result = await publishDashboard(ctx.conversationId, ctx.messageId, ctx.userId, DEMO_DASHBOARD, ctx.source);
  if (result.ok) {
    ctx.emit({ type: "dashboard", id: result.dashboardId });
    say("Mude o período ou o canal no painel de filtros e use **Atualizar** para ver os números mudarem.");
  } else {
    say("Não consegui montar o exemplo: " + result.errors.join("; "));
  }
}

const DEMO_DASHBOARD = {
  title: "Pedidos e receita (exemplo)",
  params: [
    { name: "inicio", label: "Início", type: "date", default: "2025-01-01" },
    { name: "canal", label: "Canal", type: "select", default: "", options: ["Orgânico", "Mídia paga", "Parcerias", "Indicação"] },
  ],
  queries: [
    {
      id: "totais",
      title: "Totais do período",
      sql: "select count(*) as pedidos, coalesce(sum(valor),0) as receita, round(avg(valor)) as ticket_medio, round(100.0 * count(*) filter (where status = 'cancelado') / nullif(count(*),0), 1) as cancelamento from demo.pedidos where data_pedido >= {{inicio}}::date and ({{canal}}::text = '' or canal = {{canal}}::text)",
    },
    {
      id: "por_mes",
      title: "Pedidos e receita por mês",
      sql: "select to_char(date_trunc('month', data_pedido), 'YYYY-MM') as mes, count(*) as pedidos, coalesce(sum(valor),0) as receita from demo.pedidos where data_pedido >= {{inicio}}::date and ({{canal}}::text = '' or canal = {{canal}}::text) group by 1 order by 1",
    },
    {
      id: "por_canal",
      title: "Receita por canal",
      sql: "select canal, coalesce(sum(valor),0) as receita, count(*) as pedidos from demo.pedidos where data_pedido >= {{inicio}}::date and ({{canal}}::text = '' or canal = {{canal}}::text) group by 1 order by 2 desc",
    },
    {
      id: "por_produto",
      title: "Produtos com mais receita",
      sql: "select produto, count(*) as pedidos, coalesce(sum(valor),0) as receita, round(avg(valor)) as ticket_medio from demo.pedidos where data_pedido >= {{inicio}}::date and ({{canal}}::text = '' or canal = {{canal}}::text) group by 1 order by 3 desc limit 8",
    },
  ],
  components: [
    { id: "root", component: "Column", children: ["titulo", "sub", "kpis", "graficos", "tabela", "acoes"] },
    { id: "titulo", component: "Text", text: "## Pedidos e receita" },
    { id: "sub", component: "Text", text: "Exemplo com dados fictícios. Use os filtros para mudar o período e o canal.", variant: "caption" },
    { id: "kpis", component: "Row", children: ["k1", "k2", "k3", "k4"] },
    { id: "k1", component: "Stat", label: "Pedidos", value: { "@path": "/data/totais/0/pedidos" }, format: "number" },
    { id: "k2", component: "Stat", label: "Receita", value: { "@path": "/data/totais/0/receita" }, format: "currency" },
    { id: "k3", component: "Stat", label: "Ticket médio", value: { "@path": "/data/totais/0/ticket_medio" }, format: "currency" },
    { id: "k4", component: "Stat", label: "Cancelamento", value: { "@path": "/data/totais/0/cancelamento" }, format: "percent", caption: "Pedidos cancelados sobre o total" },
    { id: "graficos", component: "Row", children: ["g1", "g2"] },
    { id: "g1", component: "LineChart", title: "Receita por mês", data: { "@path": "/data/por_mes" }, xKey: "mes", series: [{ key: "receita", label: "Receita" }], format: "currency" },
    { id: "g2", component: "PieChart", title: "Receita por canal", data: { "@path": "/data/por_canal" }, nameKey: "canal", valueKey: "receita", format: "currency" },
    {
      id: "tabela",
      component: "DataTable",
      title: "Produtos com mais receita",
      data: { "@path": "/data/por_produto" },
      columns: [
        { key: "produto", label: "Produto" },
        { key: "pedidos", label: "Pedidos", format: "number" },
        { key: "receita", label: "Receita", format: "currency" },
        { key: "ticket_medio", label: "Ticket médio", format: "currency" },
      ],
    },
    { id: "acoes", component: "Row", children: ["b1"] },
    { id: "b1_t", component: "Text", text: "Detalhar por região" },
    { id: "b1", component: "Button", child: "b1_t", variant: "primary", action: { event: { name: "drill_down", context: { pedido: "Detalhar os pedidos por região e por categoria" } } } },
  ],
};
