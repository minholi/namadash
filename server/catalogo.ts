import { z } from "zod";

/**
 * The A2UI components the AI may use in a dashboard: a few of the standard catalog (layout, text, button, tabs) plus
 * our own charts, indicators and tables. The browser implements them in src/a2ui/catalog.tsx and src/a2ui/charts.tsx;
 * keep these files in step.
 */

export const CATALOG_ID = "https://namadash.dev/a2ui/catalog/v1.json";

const BASIC = ["Column", "Row", "Card", "Text", "Divider", "Button", "Tabs"] as const;
const CUSTOM = [
  "Stat",
  "Progress",
  "Insight",
  "BarChart",
  "LineChart",
  "AreaChart",
  "ComposedChart",
  "PieChart",
  "ScatterChart",
  "RadarChart",
  "FunnelChart",
  "Treemap",
  "Heatmap",
  "WaterfallChart",
  "SankeyChart",
  "BoxPlot",
  "DataTable",
] as const;
export const ALLOWED_COMPONENTS: readonly string[] = [...BASIC, ...CUSTOM];

const format = z.enum(["number", "currency", "percent", "text", "compact", "ratio", "decimal", "date"]);
const key = z.string().min(1);
const seriesItem = z.object({ key, label: z.string().optional() });
const columnItem = z.object({
  key,
  label: z.string().optional(),
  format: format.optional(),
  display: z.enum(["text", "bar", "heat", "delta"]).optional(),
  align: z.enum(["left", "right", "center"]).optional(),
  total: z.enum(["sum", "avg", "none"]).optional(),
});
// Options every chart with axes accepts.
const axis = {
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  legend: z.boolean().optional(),
  height: z.number().min(120).max(1200).optional(),
  showValues: z.boolean().optional(),
  referenceLines: z.array(z.object({ value: z.number(), label: z.string().optional() })).max(8).optional(),
};
const series = z.array(seriesItem).min(1).max(8);

const weight = z.number().optional();
const layout = (justify: [string, ...string[]]) =>
  z
    .object({
      children: z.array(z.string()),
      justify: z.enum(justify).optional(),
      align: z.enum(["start", "center", "end", "stretch"]).optional(),
      weight,
    })
    .strict();

// The standard components reject unknown properties (the renderer is strict), so they are checked strictly here too.
const PROPS: Record<string, z.ZodTypeAny> = {
  Column: layout(["start", "center", "end", "spaceBetween", "spaceAround", "spaceEvenly", "stretch"]).extend({ component: z.literal("Column"), id: z.string() }).strict(),
  Row: layout(["center", "end", "spaceAround", "spaceBetween", "spaceEvenly", "start", "stretch"]).extend({ component: z.literal("Row"), id: z.string() }).strict(),
  Card: z.object({ id: z.string(), component: z.literal("Card"), child: z.string(), weight }).strict(),
  Divider: z.object({ id: z.string(), component: z.literal("Divider"), axis: z.enum(["horizontal", "vertical"]).optional(), weight }).strict(),
  Text: z
    .object({ id: z.string(), component: z.literal("Text"), text: z.any(), variant: z.enum(["caption", "body"]).optional(), weight })
    .strict(),
  Button: z
    .object({
      id: z.string(),
      component: z.literal("Button"),
      child: z.string(),
      variant: z.enum(["default", "primary", "borderless"]).optional(),
      action: z.any(),
      weight,
    })
    .strict(),
  Tabs: z
    .object({
      id: z.string(),
      component: z.literal("Tabs"),
      tabs: z.array(z.object({ title: z.any(), child: z.string() }).strict()).min(1).max(12),
      weight,
    })
    .strict(),
  Stat: z
    .object({
      label: z.any(),
      value: z.any(),
      format: format.optional(),
      caption: z.any().optional(),
      compareValue: z.any().optional(),
      compareLabel: z.string().optional(),
      betterWhen: z.enum(["higher", "lower"]).optional(),
      trend: z.any().optional(),
      trendKey: z.string().optional(),
      weight,
    })
    .passthrough(),
  Progress: z.object({ label: z.any(), value: z.any(), target: z.any(), format: format.optional(), caption: z.any().optional(), weight }).passthrough(),
  Insight: z
    .object({
      id: z.string(),
      component: z.literal("Insight"),
      title: z.string().optional(),
      text: z.any(),
      tone: z.enum(["info", "positive", "warning"]).optional(),
      weight,
    })
    .strict(),
  BarChart: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      xKey: key,
      series,
      stacked: z.boolean().optional(),
      percent: z.boolean().optional(),
      horizontal: z.boolean().optional(),
      format: format.optional(),
      ...axis,
    })
    .passthrough(),
  LineChart: z.object({ title: z.string().optional(), data: z.any(), xKey: key, series, format: format.optional(), ...axis }).passthrough(),
  AreaChart: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      xKey: key,
      series,
      stacked: z.boolean().optional(),
      percent: z.boolean().optional(),
      format: format.optional(),
      ...axis,
    })
    .passthrough(),
  ComposedChart: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      xKey: key,
      series: z
        .array(
          z.object({
            key,
            label: z.string().optional(),
            type: z.enum(["bar", "line", "area"]).optional(),
            axis: z.enum(["left", "right"]).optional(),
            format: format.optional(),
          }),
        )
        .min(1)
        .max(8),
      stacked: z.boolean().optional(),
      format: format.optional(),
      rightFormat: format.optional(),
      rightLabel: z.string().optional(),
      ...axis,
    })
    .passthrough(),
  PieChart: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      nameKey: key,
      valueKey: key,
      donut: z.boolean().optional(),
      showValues: z.boolean().optional(),
      format: format.optional(),
      height: z.number().optional(),
    })
    .passthrough(),
  ScatterChart: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      xKey: key,
      yKey: key,
      sizeKey: z.string().optional(),
      groupKey: z.string().optional(),
      nameKey: z.string().optional(),
      xFormat: format.optional(),
      yFormat: format.optional(),
      sizeFormat: format.optional(),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
      legend: z.boolean().optional(),
      height: z.number().optional(),
    })
    .passthrough(),
  RadarChart: z
    .object({ title: z.string().optional(), data: z.any(), categoryKey: key, series, format: format.optional(), legend: z.boolean().optional(), height: z.number().optional() })
    .passthrough(),
  FunnelChart: z.object({ title: z.string().optional(), data: z.any(), nameKey: key, valueKey: key, format: format.optional() }).passthrough(),
  Treemap: z
    .object({ title: z.string().optional(), data: z.any(), nameKey: key, valueKey: key, groupKey: z.string().optional(), format: format.optional(), height: z.number().optional() })
    .passthrough(),
  Heatmap: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      xKey: key,
      yKey: key,
      valueKey: key,
      format: format.optional(),
      xFormat: format.optional(),
      yFormat: format.optional(),
      scale: z.enum(["sequential", "diverging"]).optional(),
      showValues: z.boolean().optional(),
    })
    .passthrough(),
  WaterfallChart: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      nameKey: key,
      valueKey: key,
      totalKey: z.string().optional(),
      totalLabel: z.string().optional(),
      format: format.optional(),
      showValues: z.boolean().optional(),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
      height: z.number().optional(),
    })
    .passthrough(),
  SankeyChart: z
    .object({ title: z.string().optional(), data: z.any(), sourceKey: key, targetKey: key, valueKey: key, format: format.optional(), height: z.number().optional() })
    .passthrough(),
  BoxPlot: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      xKey: key,
      minKey: key,
      q1Key: key,
      medianKey: key,
      q3Key: key,
      maxKey: key,
      format: format.optional(),
      xLabel: z.string().optional(),
      yLabel: z.string().optional(),
      height: z.number().optional(),
    })
    .passthrough(),
  DataTable: z
    .object({
      title: z.string().optional(),
      data: z.any(),
      columns: z.array(columnItem).min(1).max(20),
      maxRows: z.number().int().min(1).max(500).optional(),
      pageSize: z.number().int().min(1).max(200).optional(),
      sortable: z.boolean().optional(),
      search: z.boolean().optional(),
      totals: z.boolean().optional(),
    })
    .passthrough(),
};

/** Text given to the AI so it knows exactly what it may draw. */
export const CATALOG_INSTRUCTIONS = `
Uma dashboard é uma lista PLANA de componentes A2UI (protocolo v1.0). Cada componente tem "id" (texto único) e
"component" (o nome). Um deles precisa ter id "root". Componentes se ligam por id: "children": ["a","b"] ou "child": "a".

COMPONENTES PERMITIDOS (use somente estes). "data" é sempre {"@path":"/data/<idConsulta>"}. "format" aceita:
"number" (1.234), "currency" (R$), "percent" (valor já em %, ex.: 12,5 -> 12,5%), "ratio" (fração 0 a 1 -> %, ex.: 0,42 -> 42%),
"compact" (1,2 mi), "decimal" (1 casa), "date" (dd/mm/aaaa), "text".

ORGANIZAÇÃO
- Column  {children:[ids], justify?, align?, weight?}   — empilha na vertical (use como "root")
- Row     {children:[ids], justify?, align?, weight?}   — lado a lado (fileira de Stat ou de gráficos; "weight" dá largura relativa)
- Card    {child:id}                                    — moldura para agrupar conteúdo SEM moldura própria (Text, Button).
          NÃO envolva Stat, gráficos, Progress ou DataTable em Card: eles já desenham o próprio cartão.
- Tabs    {tabs:[{title:"Visão geral", child:id}, ...]} — abas; cada aba mostra um componente (normalmente uma Column).
          Use em dashboards grandes para separar temas (Resumo, Detalhe, Qualidade...) em vez de uma página enorme.
- Text    {text:"...", variant?:"caption"|"body"}       — aceita Markdown simples: para título escreva "## Título"
- Divider {axis?:"horizontal"|"vertical"}
- Button  {child:id-de-um-Text, variant?:"default"|"primary"|"borderless", action:{event:{name:"drill_down", context:{...}}}}
          Ao clicar, o evento volta para você como mensagem. Use para aprofundar ("Detalhar Medicina").

INDICADORES
- Stat     {label, value:{"@path":"/data/total/0/matriculas"}, format?, caption?,
            compareValue?:{"@path":...}, compareLabel?:"vs mês anterior", betterWhen?:"higher"|"lower",
            trend?:{"@path":"/data/<idConsulta>"}, trendKey?:"coluna"}
          Um número grande. Com compareValue mostra a variação % (verde se melhorou; use betterWhen:"lower" para custo,
          evasão, inadimplência). Com trend + trendKey desenha uma mini linha de evolução (consulta com uma linha por período).
- Progress {label, value:{"@path":...}, target:{"@path":...}, format?, caption?}
          Barra de meta: realizado x meta, com % atingido. Ideal para metas de captação, receita, NPS.
- Insight  {title?, text, tone?:"info"|"positive"|"warning"}
          Destaque curto para um achado da análise (1–3 frases), com um título de manchete.
          Use 2–4 por dashboard: o que mudou, onde está concentrado, o que é risco/oportunidade e o que não dá para concluir.

GRÁFICOS (todos os de eixo aceitam: xLabel?, yLabel? (títulos dos eixos), legend?:bool, height?:px, showValues?:bool (rótulos
nos valores), referenceLines?:[{value:número, label?:"Meta"}] (linha de referência: meta, média, limite))
- BarChart  {title?, data, xKey, series:[{key,label?}], stacked?, percent? (100% empilhado: composição), horizontal?, format?}
            Comparar categorias. Use horizontal para nomes longos ou rankings (ordene no SQL, maiores primeiro).
- LineChart {title?, data, xKey, series:[{key,label?}], format?}                    — evolução no tempo, várias séries
- AreaChart {title?, data, xKey, series:[...], stacked?, percent?, format?}          — volume acumulado/composição ao longo do tempo
- ComposedChart {title?, data, xKey, series:[{key,label?,type?:"bar"|"line"|"area",axis?:"left"|"right",format?}],
            stacked?, format?, rightFormat?, rightLabel?}
            Mistura barras e linhas, com segundo eixo à direita. Ex.: receita (barra, esquerda) + margem % (linha, direita).
- PieChart  {title?, data, nameKey, valueKey, donut?, showValues?, format?}          — participação; só até ~6 fatias
- ScatterChart {title?, data, xKey, yKey, sizeKey? (bolhas), groupKey? (cor por grupo), nameKey? (rótulo no hover),
            xFormat?, yFormat?, sizeFormat?, xLabel?, yLabel?}                       — correlação entre duas medidas, outliers
- RadarChart {title?, data, categoryKey, series:[{key,label?}], format?}             — perfil comparativo em várias dimensões (mesma escala)
- FunnelChart {title?, data, nameKey, valueKey, format?}  — funil com % da etapa anterior e do início (linhas ordenadas da 1ª à última etapa)
- Treemap   {title?, data, nameKey, valueKey, groupKey?, format?}                    — proporção hierárquica (área = valor); groupKey agrupa por cor
- Heatmap   {title?, data, xKey, yKey, valueKey, scale?:"sequential"|"diverging", showValues?, format?, xFormat?, yFormat?}
            Matriz de cores: coortes (mês de entrada x mês seguinte), dia x hora, turma x indicador.
            "diverging" quando há valores negativos e positivos (variação).
- WaterfallChart {title?, data, nameKey, valueKey, totalKey?, totalLabel?, format?, showValues?}
            Ponte: parte de um valor, soma ganhos e perdas e chega ao total (ex.: receita -> descontos -> receita líquida).
            Linhas em ordem; valueKey é o delta. Para marcar uma linha como subtotal/total, devolva uma coluna booleana (totalKey).
- SankeyChart {title?, data, sourceKey, targetKey, valueKey, format?}                — fluxo entre etapas (origem -> destino). Sem ciclos.
- BoxPlot   {title?, data, xKey, minKey, q1Key, medianKey, q3Key, maxKey, format?}   — distribuição por grupo; calcule os quartis no SQL
            com percentile_cont(0.25/0.5/0.75) WITHIN GROUP (ORDER BY ...), min() e max().

TABELA
- DataTable {title?, data, columns:[{key,label?,format?,display?:"text"|"bar"|"heat"|"delta",align?}],
            maxRows?, pageSize?, sortable? (padrão sim), search?, totals?}
            A pessoa pode ordenar clicando no cabeçalho. display "bar" = barra dentro da célula, "heat" = cor por intensidade,
            "delta" = ▲/▼ verde/vermelho (valor positivo/negativo). "totals" mostra uma linha de total; por coluna, total:"sum"
            (padrão para number/currency/compact/decimal), "avg" (média simples) ou "none". Use "none" em colunas que não se somam
            (ticket médio, taxas, percentuais).
            Use pageSize (ex. 15) e search para tabelas longas; para analistas, tabela de detalhe junto do gráfico é muito bem-vinda.

ESCOLHA DO GRÁFICO: tempo -> LineChart/AreaChart; ranking -> BarChart horizontal; composição -> BarChart percent, Treemap ou
Pie (poucas fatias); meta -> Progress ou referenceLines; funil de conversão -> FunnelChart; duas medidas com escalas
diferentes -> ComposedChart; correlação -> ScatterChart; coorte/matriz -> Heatmap; distribuição -> BoxPlot, ou histograma
com BarChart sobre faixas calculadas no SQL (width_bucket ou case when); variação decomposta -> WaterfallChart.
Dashboards complexos: comece com uma fileira de Stat (com compareValue), depois gráficos em Row, depois DataTable de detalhe;
com mais de ~6 gráficos, organize em Tabs. Mapas geográficos não existem: use BarChart horizontal por estado/cidade ou Heatmap.

DADOS: o resultado de cada consulta (lista de linhas) fica em /data/<id da consulta>. Use sempre {"@path": "..."}
(com @) para ligar um componente aos dados. Nunca escreva números do resultado dentro dos componentes: o app preenche
os dados rodando as consultas, e é assim que a dashboard pode ser congelada e atualizada depois.
"xKey", "nameKey", "valueKey" e "key" são nomes de colunas EXATAMENTE como a consulta devolve (use alias com "as").
Valores de series/Stat devem ser números: use alias claros em minúsculas sem espaço (ex.: "matriculas", "receita").

PARÂMETROS: filtros que a pessoa pode mudar depois (período, BU...). Declare em "params" e use {{nome}} no SQL, sempre
com cast explícito, por exemplo: data_matricula >= {{inicio}}::date  ou  bu = {{bu}}::text. Para "todas as BUs" use
({{bu}}::text = '' OR bu = {{bu}}::text) com default "". Defina um default para cada parâmetro.
`.trim();

export type ComponentCheck = { ok: true } | { ok: false; errors: string[] };

/** Checks what the AI produced before it is saved. Returns every problem found, so the AI can fix them in one go. */
export function checkComponents(components: unknown, queryIds: Set<string>): ComponentCheck {
  const errors: string[] = [];
  if (!Array.isArray(components) || components.length === 0) {
    return { ok: false, errors: ["components deve ser uma lista com pelo menos um componente."] };
  }
  if (components.length > 200) errors.push("Componentes demais (máximo 200).");

  const ids = new Set<string>();
  for (const c of components) {
    if (!c || typeof c !== "object" || typeof (c as { id?: unknown }).id !== "string") {
      errors.push("Todo componente precisa ter um 'id' de texto.");
      continue;
    }
    const id = (c as { id: string }).id;
    if (ids.has(id)) errors.push(`id repetido: "${id}".`);
    ids.add(id);
  }
  if (!ids.has("root")) errors.push('Falta o componente com id "root".');

  for (const raw of components) {
    const c = raw as Record<string, unknown>;
    if (typeof c?.id !== "string") continue;
    const name = c.component;
    if (typeof name !== "string" || !ALLOWED_COMPONENTS.includes(name)) {
      errors.push(`"${c.id}": componente "${String(name)}" não é permitido. Permitidos: ${ALLOWED_COMPONENTS.join(", ")}.`);
      continue;
    }
    const refs = [
      ...(Array.isArray(c.children) ? (c.children as unknown[]) : []),
      ...(typeof c.child === "string" ? [c.child] : []),
      ...(Array.isArray(c.tabs) ? (c.tabs as { child?: unknown }[]).map((t) => t?.child) : []),
    ];
    if (c.children !== undefined && !Array.isArray(c.children)) {
      errors.push(`"${c.id}": "children" deve ser uma lista de ids (listas por modelo não são aceitas aqui).`);
    }
    for (const ref of refs) {
      if (typeof ref !== "string" || !ids.has(ref)) errors.push(`"${c.id}" aponta para o id inexistente "${String(ref)}".`);
    }
    const schema = PROPS[name];
    if (schema) {
      const parsed = schema.safeParse(c);
      if (!parsed.success) {
        const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`).join("; ");
        errors.push(`"${c.id}" (${name}): ${detail}`);
      }
    }
    if (name === "Button") {
      const event = (c.action as { event?: { name?: unknown } } | undefined)?.event;
      if (!event || typeof event.name !== "string") errors.push(`"${c.id}" (Button): falta action.event.name.`);
    }
  }

  // Every data binding must point at a query that exists.
  const json = JSON.stringify(components);
  for (const m of json.matchAll(/"(?:@path|path)":"\/data\/([^"/]+)/g)) {
    if (!queryIds.has(m[1])) errors.push(`Ligação a /data/${m[1]}, mas não existe consulta com esse id.`);
  }

  return errors.length ? { ok: false, errors: [...new Set(errors)] } : { ok: true };
}
