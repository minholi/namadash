import { eq } from "drizzle-orm";
import { publishDashboard } from "./dashboards";
import { db } from "./db";
import { conversations, messages, type QueryDef } from "./schema";
import type { DataSource } from "./sources";

// Dashboard de catálogo: um exemplo de cada componente visual do A2UI.
// Serve para conferir o desenho dos gráficos e elementos sem depender da IA.

const QUERIES: QueryDef[] = [
  {
    id: "totais",
    title: "Totais",
    tool: "sql",
    args: {
      sql: "select count(*) as pedidos, coalesce(sum(valor),0) as receita, round(avg(valor)) as ticket_medio, round(100.0 * count(*) filter (where status = 'cancelado') / nullif(count(*),0), 1) as cancelamento from demo.pedidos",
    },
  },
  {
    id: "progresso",
    title: "Meta do mês",
    tool: "sql",
    args: {
      sql: "select coalesce(sum(realizado),0) as realizado, coalesce(sum(meta),0) as meta from demo.metas where mes = date_trunc('month', current_date)::date",
    },
  },
  {
    id: "por_mes",
    title: "Pedidos, receita e cancelamentos por mês",
    tool: "sql",
    args: {
      sql: "select to_char(date_trunc('month', data_pedido), 'YYYY-MM') as mes, count(*) as pedidos, coalesce(sum(valor),0) as receita, count(*) filter (where status = 'cancelado') as cancelados from demo.pedidos where data_pedido >= date_trunc('month', current_date) - interval '11 months' group by 1 order by 1",
    },
  },
  {
    id: "por_canal",
    title: "Receita por canal",
    tool: "sql",
    args: {
      sql: "select canal, count(*) as pedidos, coalesce(sum(valor),0) as receita from demo.pedidos group by 1 order by 3 desc",
    },
  },
  {
    id: "por_regiao",
    title: "Receita por região",
    tool: "sql",
    args: {
      sql: "select regiao, count(*) as pedidos, coalesce(sum(valor),0) as receita from demo.pedidos group by 1 order by 3 desc",
    },
  },
  {
    id: "por_categoria",
    title: "Receita por categoria",
    tool: "sql",
    args: {
      sql: "select categoria, count(*) as pedidos, coalesce(sum(valor),0) as receita from demo.pedidos group by 1 order by 3 desc",
    },
  },
  {
    id: "por_produto",
    title: "Produtos e ticket médio",
    tool: "sql",
    args: {
      sql: "select produto, count(*) as pedidos, coalesce(sum(valor),0) as receita, round(avg(valor)) as ticket_medio from demo.pedidos group by 1 order by 3 desc limit 8",
    },
  },
  {
    id: "dispersao",
    title: "Pedidos x ticket médio por canal",
    tool: "sql",
    args: {
      sql: "select canal, count(*) as pedidos, round(avg(valor)) as ticket_medio, coalesce(sum(valor),0) as receita from demo.pedidos group by 1",
    },
  },
  {
    id: "radar",
    title: "Meta x realizado por região",
    tool: "sql",
    args: {
      sql: "select regiao as categoria, coalesce(sum(meta),0) as meta, coalesce(sum(realizado),0) as realizado from demo.metas group by 1 order by 1",
    },
  },
  {
    id: "funil",
    title: "Funil de leads",
    tool: "sql",
    args: {
      sql: "select 'Leads' as etapa, count(*) as total from demo.leads union all select 'Convertidos', count(*) from demo.leads where convertido",
    },
  },
  {
    id: "treemap",
    title: "Receita por categoria e canal",
    tool: "sql",
    args: {
      sql: "select categoria, canal, coalesce(sum(valor),0) as receita from demo.pedidos group by 1,2 order by 3 desc",
    },
  },
  {
    id: "heatmap",
    title: "Receita por canal e região",
    tool: "sql",
    args: {
      sql: "select canal, regiao, coalesce(sum(valor),0) as receita from demo.pedidos group by 1,2 order by 3 desc",
    },
  },
  {
    id: "waterfall",
    title: "Variação da receita mês a mês",
    tool: "sql",
    args: {
      sql: "with m as (select date_trunc('month', data_pedido) as mes, coalesce(sum(valor),0) as receita from demo.pedidos where data_pedido >= date_trunc('month', current_date) - interval '11 months' group by 1), v as (select to_char(mes, 'YYYY-MM') as mes, receita - lag(receita) over (order by mes) as variacao from m) select mes, round(variacao) as variacao from v where variacao is not null order by mes",
    },
  },
  {
    id: "sankey",
    title: "Fluxo de receita: canal para categoria",
    tool: "sql",
    args: {
      sql: "select canal as origem, categoria as destino, coalesce(sum(valor),0) as valor from demo.pedidos group by 1,2 order by 3 desc",
    },
  },
  {
    id: "boxplot",
    title: "Distribuição do valor por canal",
    tool: "sql",
    args: {
      sql: "select canal, min(valor) as minimo, percentile_cont(0.25) within group (order by valor) as q1, percentile_cont(0.5) within group (order by valor) as mediana, percentile_cont(0.75) within group (order by valor) as q3, max(valor) as maximo from demo.pedidos group by 1 order by 1",
    },
  },
];

const COMPONENTS: Record<string, unknown>[] = [
  { id: "root", component: "Column", children: ["titulo", "subtitulo", "tabs"] },
  { id: "titulo", component: "Text", text: "## Catálogo de componentes" },
  {
    id: "subtitulo",
    component: "Text",
    text: "Uma amostra de cada elemento disponível, com dados simulados. Use as abas para ver indicadores, tendências, distribuições, fluxos e tabelas.",
    variant: "caption",
  },
  {
    id: "tabs",
    component: "Tabs",
    tabs: [
      { title: "Resumo", child: "resumo" },
      { title: "Tendências", child: "tendencias" },
      { title: "Distribuições", child: "distribuicoes" },
      { title: "Fluxos", child: "fluxos" },
      { title: "Tabela", child: "tabela" },
    ],
  },

  // Resumo: Row, Stat, Progress, Card, Text, Divider e Button.
  { id: "resumo", component: "Column", children: ["indicadores", "progresso", "insights", "exemplos", "divisor", "nota_resumo"] },
  { id: "indicadores", component: "Row", children: ["s_pedidos", "s_receita", "s_ticket", "s_cancelamento"] },
  { id: "s_pedidos", component: "Stat", label: "Pedidos", value: { "@path": "/data/totais/0/pedidos" }, format: "number" },
  { id: "s_receita", component: "Stat", label: "Receita", value: { "@path": "/data/totais/0/receita" }, format: "currency" },
  { id: "s_ticket", component: "Stat", label: "Ticket médio", value: { "@path": "/data/totais/0/ticket_medio" }, format: "currency" },
  {
    id: "s_cancelamento",
    component: "Stat",
    label: "Cancelamento",
    value: { "@path": "/data/totais/0/cancelamento" },
    format: "percent",
    caption: "Pedidos cancelados sobre o total",
  },
  {
    id: "progresso",
    component: "Progress",
    label: "Meta do mês",
    value: { "@path": "/data/progresso/0/realizado" },
    target: { "@path": "/data/progresso/0/meta" },
    format: "currency",
    caption: "Realizado x meta do mês corrente",
  },
  { id: "insights", component: "Row", children: ["insight_receita", "insight_risco"] },
  {
    id: "insight_receita",
    component: "Insight",
    title: "Receita bem distribuída",
    text: "As quatro categorias ficam próximas em receita; nenhuma concentra mais de um terço do total. O ticket médio é parecido entre canais, então o volume explica mais a diferença do que o valor por pedido.",
    tone: "info",
  },
  {
    id: "insight_risco",
    component: "Insight",
    title: "Cancelamento merece atenção",
    text: "17,4% dos pedidos foram cancelados. Vale cruzar cancelamento com canal e região antes de concluir que o problema é de demanda.",
    tone: "warning",
  },
  { id: "exemplos", component: "Row", children: ["card_texto", "card_acao"] },
  {
    id: "card_texto",
    component: "Card",
    child: "texto_exemplo",
  },
  {
    id: "texto_exemplo",
    component: "Text",
    text: "**Card + Text** — este é um Card de verdade, para agrupar conteúdo que não tem moldura própria.",
  },
  { id: "card_acao", component: "Card", child: "coluna_acao" },
  { id: "coluna_acao", component: "Column", children: ["texto_acao", "botao_acao"] },
  { id: "texto_acao", component: "Text", text: "**Button com ação** — clique para pedir um aprofundamento à IA." },
  { id: "botao_acao", component: "Button", child: "botao_label", variant: "primary", action: { event: { name: "drill_down", context: { pedido: "Detalhe os pedidos por região e categoria" } } } },
  { id: "botao_label", component: "Text", text: "Aprofundar por região" },
  { id: "divisor", component: "Divider" },
  {
    id: "nota_resumo",
    component: "Text",
    text: "Stat, Progress, gráficos e DataTable já desenham o próprio cartão; não precisam de Card em volta.",
    variant: "caption",
  },

  // Tendências: Line, Area, Composed e Waterfall.
  { id: "tendencias", component: "Column", children: ["linha", "area", "composed", "waterfall"] },
  {
    id: "linha",
    component: "LineChart",
    title: "Receita por mês",
    data: { "@path": "/data/por_mes" },
    xKey: "mes",
    series: [{ key: "receita", label: "Receita" }],
    format: "currency",
    height: 280,
    showValues: false,
  },
  {
    id: "area",
    component: "AreaChart",
    title: "Pedidos e cancelamentos por mês",
    data: { "@path": "/data/por_mes" },
    xKey: "mes",
    series: [
      { key: "pedidos", label: "Pedidos" },
      { key: "cancelados", label: "Cancelados" },
    ],
    format: "number",
    height: 280,
  },
  {
    id: "composed",
    component: "ComposedChart",
    title: "Pedidos (barras) e receita (linha)",
    data: { "@path": "/data/por_mes" },
    xKey: "mes",
    series: [
      { key: "pedidos", label: "Pedidos", type: "bar" },
      { key: "receita", label: "Receita", type: "line", axis: "right", format: "currency" },
    ],
    format: "number",
    rightFormat: "currency",
    rightLabel: "Receita",
    height: 300,
  },
  {
    id: "waterfall",
    component: "WaterfallChart",
    title: "Variação da receita mês a mês",
    data: { "@path": "/data/waterfall" },
    nameKey: "mes",
    valueKey: "variacao",
    totalLabel: "Acumulado",
    format: "currency",
    height: 320,
  },

  // Distribuições: Bar (vertical e horizontal), Pie, Scatter, Radar, Funnel, Treemap e Heatmap.
  {
    id: "distribuicoes",
    component: "Column",
    children: ["bar_canal", "bar_produto", "pie", "scatter", "radar", "funnel", "treemap", "heatmap"],
  },
  {
    id: "bar_canal",
    component: "BarChart",
    title: "Receita por canal",
    data: { "@path": "/data/por_canal" },
    xKey: "canal",
    series: [{ key: "receita", label: "Receita" }],
    format: "currency",
    height: 280,
  },
  {
    id: "bar_produto",
    component: "BarChart",
    title: "Produtos com mais receita",
    data: { "@path": "/data/por_produto" },
    xKey: "produto",
    series: [{ key: "receita", label: "Receita" }],
    format: "currency",
    horizontal: true,
    height: 320,
  },
  {
    id: "pie",
    component: "PieChart",
    title: "Receita por categoria",
    data: { "@path": "/data/por_categoria" },
    nameKey: "categoria",
    valueKey: "receita",
    format: "currency",
    height: 320,
  },
  {
    id: "scatter",
    component: "ScatterChart",
    title: "Pedidos x ticket médio por canal",
    data: { "@path": "/data/dispersao" },
    xKey: "pedidos",
    yKey: "ticket_medio",
    sizeKey: "receita",
    groupKey: "canal",
    nameKey: "canal",
    xFormat: "number",
    yFormat: "currency",
    sizeFormat: "compact",
    xLabel: "Pedidos",
    yLabel: "Ticket médio",
    height: 320,
  },
  {
    id: "radar",
    component: "RadarChart",
    title: "Meta x realizado por região",
    data: { "@path": "/data/radar" },
    categoryKey: "categoria",
    series: [
      { key: "meta", label: "Meta" },
      { key: "realizado", label: "Realizado" },
    ],
    format: "currency",
    legend: true,
    height: 320,
  },
  {
    id: "funnel",
    component: "FunnelChart",
    title: "Funil de leads",
    data: { "@path": "/data/funil" },
    nameKey: "etapa",
    valueKey: "total",
    format: "number",
  },
  {
    id: "treemap",
    component: "Treemap",
    title: "Receita por categoria e canal",
    data: { "@path": "/data/treemap" },
    nameKey: "categoria",
    valueKey: "receita",
    groupKey: "canal",
    format: "currency",
    height: 360,
  },
  {
    id: "heatmap",
    component: "Heatmap",
    title: "Receita por canal e região",
    data: { "@path": "/data/heatmap" },
    xKey: "canal",
    yKey: "regiao",
    valueKey: "receita",
    format: "currency",
    height: 320,
  },

  // Fluxos e estatística: Sankey e BoxPlot.
  { id: "fluxos", component: "Column", children: ["sankey", "boxplot", "nota_fluxos"] },
  {
    id: "sankey",
    component: "SankeyChart",
    title: "Fluxo de receita: canal para categoria",
    data: { "@path": "/data/sankey" },
    sourceKey: "origem",
    targetKey: "destino",
    valueKey: "valor",
    format: "currency",
    height: 360,
  },
  {
    id: "boxplot",
    component: "BoxPlot",
    title: "Distribuição do valor por canal",
    data: { "@path": "/data/boxplot" },
    xKey: "canal",
    minKey: "minimo",
    q1Key: "q1",
    medianKey: "mediana",
    q3Key: "q3",
    maxKey: "maximo",
    format: "currency",
    height: 320,
  },
  {
    id: "nota_fluxos",
    component: "Text",
    text: "Sankey mostra o fluxo entre duas dimensões; BoxPlot mostra mínimo, quartis, mediana e máximo.",
    variant: "caption",
  },

  // Tabela: DataTable com busca, ordenação, paginação, barras e heat.
  { id: "tabela", component: "Column", children: ["tabela_produtos", "nota_tabela"] },
  {
    id: "tabela_produtos",
    component: "DataTable",
    title: "Produtos: receita, pedidos e ticket médio",
    data: { "@path": "/data/por_produto" },
    columns: [
      { key: "produto", label: "Produto" },
      { key: "pedidos", label: "Pedidos", format: "number", display: "bar" },
      { key: "receita", label: "Receita", format: "currency" },
      { key: "ticket_medio", label: "Ticket médio", format: "currency", display: "heat" },
    ],
    pageSize: 5,
    sortable: true,
    search: true,
    totals: true,
  },
  {
    id: "nota_tabela",
    component: "Text",
    text: "Busque, ordene e pagine. As colunas com **bar** e **heat** mostram a magnitude sem esconder o número.",
    variant: "caption",
  },
];

export const CATALOG_DASHBOARD = {
  title: "Catálogo de componentes",
  params: [],
  queries: QUERIES,
  components: COMPONENTS,
};

export async function publishCatalogDemo(conversationId: string, userId: string, source: DataSource) {
  if (!source.simulated) {
    return { ok: false as const, errors: ["O catálogo usa os dados simulados; crie uma conversa nessa fonte."] };
  }
  const intro =
    "Um **catálogo visual** com todos os tipos de gráfico e elemento disponíveis. Os dados são simulados e servem só para conferir o desenho.\n\n" +
    "Passeie pelas abas **Resumo**, **Tendências**, **Distribuições**, **Fluxos** e **Tabela**. O botão da primeira aba volta para a IA como um pedido de aprofundamento.\n\n";

  const [conv] = await db.select({ title: conversations.title }).from(conversations).where(eq(conversations.id, conversationId));
  if (conv?.title === "Nova conversa") {
    await db.update(conversations).set({ title: "Catálogo de componentes", updatedAt: new Date() }).where(eq(conversations.id, conversationId));
  }
  const [message] = await db
    .insert(messages)
    .values({ conversationId, role: "assistant", content: intro, authorId: null })
    .returning();
  const result = await publishDashboard(conversationId, message.id, userId, CATALOG_DASHBOARD, source);
  if (!result.ok) {
    await db
      .update(messages)
      .set({ content: `${intro}\n\nNão consegui montar o catálogo: ${result.errors.join("; ")}` })
      .where(eq(messages.id, message.id));
    return { ok: false as const, errors: result.errors, messageId: message.id };
  }
  await db
    .update(messages)
    .set({ content: `${intro.trim()}\n\nUse a aba **Tabela** para ver busca, ordenação e paginação, e o botão de aprofundamento para voltar à conversa.` })
    .where(eq(messages.id, message.id));
  return { ok: true as const, dashboardId: result.dashboardId, title: CATALOG_DASHBOARD.title, messageId: message.id };
}
