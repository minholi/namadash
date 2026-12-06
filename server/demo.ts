import { eq } from "drizzle-orm";
import { publishDashboard } from "./dashboards";
import { db } from "./db";
import { messages } from "./schema";
import type { DataSource } from "./sources";

export type Demo = {
  dashboard: Record<string, unknown> & { title: string };
  intro: string;
  hint: string;
};

const DEMO_SIMULATED: Demo = {
  intro:
    "Uma amostra do que a IA monta: uma dashboard com dados fictícios para testar a atualização automática, congelar e versionar.\n\n",
  hint: "Mude o período ou o canal no painel de filtros e use **Atualizar** para ver os números mudarem.",
  dashboard: {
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
  },
};

const DEMO_WORLDBANK: Demo = {
  intro:
    "Uma amostra do que a IA monta com dados do Banco Mundial: o PIB per capita vem do World Development Indicators (WDI), em dólares constantes de 2015.\n\n",
  hint: "Troque o país no filtro e use **Atualizar** para recalcular a série e a comparação.",
  dashboard: {
    title: "PIB per capita (Banco Mundial)",
    refreshMinutes: null,
    params: [{ name: "pais", label: "País (código ISO)", type: "select", default: "BRA", options: ["BRA", "USA", "KEN", "DEU", "FRA", "ITA", "ESP", "CHN", "IND"] }],
    queries: [
      {
        id: "pib_pais",
        title: "PIB per capita do país",
        tool: "data360_get_data",
        args: {
          database_id: "WB_WDI",
          indicator_id: "WB_WDI_NY_GDP_PCAP_KD",
          country_code: { $param: "pais" },
          start_year: 2015,
          end_year: 2024,
        },
      },
      {
        id: "comparacao",
        title: "Comparação em 2024",
        tool: "data360_get_data",
        args: {
          database_id: "WB_WDI",
          indicator_id: "WB_WDI_NY_GDP_PCAP_KD",
          country_code: "BRA;USA;KEN;DEU;FRA;IND",
          start_year: 2024,
          end_year: 2024,
        },
      },
    ],
    components: [
      { id: "root", component: "Column", children: ["titulo", "sub", "kpis", "graficos", "tabela", "nota"] },
      { id: "titulo", component: "Text", text: "## PIB per capita (Banco Mundial)" },
      { id: "sub", component: "Text", text: "World Development Indicators (WDI), em US$ a preços constantes de 2015. Use o filtro de país e Atualizar.", variant: "caption" },
      { id: "kpis", component: "Row", children: ["k1", "k2"] },
      { id: "k1", component: "Stat", label: "PIB per capita (US$)", value: { "@path": "/data/pib_pais/0/OBS_VALUE" }, format: "number", caption: "Último ano disponível" },
      { id: "k2", component: "Stat", label: "Países na comparação", value: 6, format: "number", caption: "Brasil, EUA, Quênia, Alemanha, França e Índia" },
      { id: "graficos", component: "Row", children: ["g1", "g2"] },
      {
        id: "g1",
        component: "LineChart",
        title: "Evolução do país escolhido",
        data: { "@path": "/data/pib_pais" },
        xKey: "TIME_PERIOD",
        series: [{ key: "OBS_VALUE", label: "PIB per capita (US$)" }],
        format: "number",
        xLabel: "Ano",
        yLabel: "US$ (2015)",
      },
      {
        id: "g2",
        component: "BarChart",
        title: "Comparação em 2024",
        data: { "@path": "/data/comparacao" },
        xKey: "REF_AREA_NAME",
        series: [{ key: "OBS_VALUE", label: "PIB per capita (US$)" }],
        format: "number",
        horizontal: true,
        yLabel: "US$ (2015)",
      },
      {
        id: "tabela",
        component: "DataTable",
        title: "Série do país",
        data: { "@path": "/data/pib_pais" },
        columns: [
          { key: "REF_AREA_NAME", label: "País" },
          { key: "TIME_PERIOD", label: "Ano" },
          { key: "OBS_VALUE", label: "PIB per capita (US$)", format: "number" },
          { key: "UNIT_MEASURE_NAME", label: "Unidade" },
        ],
        pageSize: 10,
      },
      { id: "nota", component: "Text", text: "Fonte: Banco Mundial, World Development Indicators (WDI). Indicador WB_WDI_NY_GDP_PCAP_KD.", variant: "caption" },
    ],
  },
};

/** Escolhe o exemplo adequado à fonte conectada. Null quando não há um exemplo pronto. */
export async function demoDashboardFor(source: DataSource): Promise<Demo | null> {
  if (source.simulated) return DEMO_SIMULATED;
  try {
    const tools = await source.listTools();
    const hasWorldBank = tools.some((t) => t.name === "data360_get_data" && t.readOnly && t.queryCapable);
    return hasWorldBank ? DEMO_WORLDBANK : null;
  } catch {
    return null;
  }
}

/** Publica o exemplo na conversa, como se fosse uma resposta da IA. Usado pelo botão de exemplo. */
export async function publishDemo(conversationId: string, userId: string, source: DataSource) {
  const demo = await demoDashboardFor(source);
  if (!demo) return { ok: false as const, errors: ["Esta fonte de dados não tem uma dashboard de exemplo."] };

  const [message] = await db
    .insert(messages)
    .values({ conversationId, role: "assistant", content: demo.intro, authorId: null })
    .returning();
  const result = await publishDashboard(conversationId, message.id, userId, demo.dashboard, source);
  if (!result.ok) {
    await db
      .update(messages)
      .set({ content: `${demo.intro}\n\nNão consegui montar o exemplo: ${result.errors.join("; ")}` })
      .where(eq(messages.id, message.id));
    return { ok: false as const, errors: result.errors, messageId: message.id };
  }
  await db.update(messages).set({ content: `${demo.intro.trim()}\n\n${demo.hint}` }).where(eq(messages.id, message.id));
  return { ok: true as const, dashboardId: result.dashboardId, title: demo.dashboard.title, messageId: message.id };
}
