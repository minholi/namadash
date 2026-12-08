import { useContext, useState } from "react";
import { MarkdownComponentContext, createComponentImplementation } from "@a2ui/react";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import {
  Bar,
  BarChart as RBarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart as RLineChart,
  Pie,
  PieChart as RPieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, Lightbulb, TrendingUp } from "lucide-react";
import { z } from "zod";
import { CATALOG_ID } from "./ids";
import {
  AreaChart,
  BoxPlot,
  ComposedChart,
  FunnelChart,
  Heatmap,
  Progress,
  RadarChart,
  SankeyChart,
  ScatterChart,
  Treemap,
  WaterfallChart,
} from "./charts";
import {
  axisOptions,
  categoryAxis,
  chartAnimation,
  ChartBox,
  Empty,
  format,
  formatValue,
  Frame,
  headline,
  numericRows,
  rowsOf,
  seriesItem,
  shade,
  tick,
  toNumber,
  useChartRows,
  useChartStyle,
  yWidth,
  type Format,
  type Row,
} from "./shared";

// Our own A2UI components. The server checks the same shapes in server/catalogo.ts: keep the two in step.
// The newer charts (area, combined, scatter, radar, funnel, treemap, heatmap, waterfall, sankey, boxplot, progress)
// live in ./charts.tsx; the shared colors and number formats in ./shared.tsx.

export { formatValue };

const weight = z.number().optional();

const percentTick = (v: unknown) => `${Math.round(Number(v) * 100)}%`;

const xLabelOf = (text: string | undefined, muted: string) =>
  text ? { value: text, position: "insideBottom" as const, offset: -2, fill: muted, fontSize: 11 } : undefined;
const yLabelOf = (text: string | undefined, muted: string) =>
  text ? { value: text, angle: -90, position: "insideLeft" as const, fill: muted, fontSize: 11, style: { textAnchor: "middle" as const } } : undefined;

// ---------- Stat ----------

const StatApi = {
  name: "Stat",
  schema: z.object({
    label: CommonSchemas.DynamicString,
    value: CommonSchemas.DynamicValue,
    format,
    caption: CommonSchemas.DynamicString.optional(),
    compareValue: CommonSchemas.DynamicValue.optional(),
    compareLabel: z.string().optional(),
    betterWhen: z.enum(["higher", "lower"]).optional(),
    trend: CommonSchemas.DynamicValue.optional(),
    trendKey: z.string().optional(),
    weight,
  }),
};

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - lo) / span) * 24}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-8 w-full" aria-hidden>
      <polygon points={`0,30 ${points} 100,30`} fill={color} fillOpacity={0.1} />
      <polyline points={points} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const Stat = createComponentImplementation(StatApi, ({ props }) => {
  const s = useChartStyle();
  const value = headline(props.value, props.format);
  // Longer numbers get a smaller type so they never run out of the card.
  const size = value.length <= 7 ? "text-3xl" : value.length <= 9 ? "text-2xl" : "text-xl";
  const now = toNumber(props.value);
  const before = toNumber(props.compareValue);
  const delta = now !== null && before !== null && before !== 0 ? ((now - before) / Math.abs(before)) * 100 : null;
  const good = delta === null ? null : props.betterWhen === "lower" ? delta <= 0 : delta >= 0;
  const trend = props.trendKey
    ? numericRows(rowsOf(props.trend), [props.trendKey])
        .map((r) => r[props.trendKey!])
        .filter((v): v is number => typeof v === "number")
    : [];
  return (
    <div className="dash-card flex h-full min-w-[9rem] flex-1 flex-col p-4">
      <div className="line-clamp-2 min-h-[2.4em] text-balance text-[11px] font-medium uppercase leading-snug tracking-wider text-muted-foreground" title={String(props.label ?? "")}>
        {String(props.label ?? "")}
      </div>
      <div className={`mt-1.5 whitespace-nowrap font-semibold tabular-nums tracking-tight text-foreground ${size}`}>{value}</div>
      {delta !== null && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span
            className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold tabular-nums"
            style={{ color: good ? s.secondary : s.primary, background: `color-mix(in srgb, ${good ? s.secondary : s.primary} 12%, transparent)` }}
          >
            {delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
          </span>
          {props.compareLabel ? <span className="text-muted-foreground">{props.compareLabel}</span> : null}
        </div>
      )}
      {props.caption ? <div className="mt-1.5 text-xs leading-snug text-muted-foreground">{String(props.caption)}</div> : null}
      {trend.length > 1 && (
        <div className="mt-auto pt-2">
          <Sparkline values={trend} color={s.primary} />
        </div>
      )}
    </div>
  );
});

// ---------- Insight ----------

const InsightApi = {
  name: "Insight",
  schema: z.object({
    title: z.string().optional(),
    text: CommonSchemas.DynamicString,
    tone: z.enum(["info", "positive", "warning"]).optional(),
    weight,
  }),
};

const Insight = createComponentImplementation(InsightApi, ({ props }) => {
  const s = useChartStyle();
  const Markdown = useContext(MarkdownComponentContext);
  const tone = props.tone ?? "info";
  const color = tone === "positive" ? s.secondary : tone === "warning" ? s.primary : s.colors[0];
  const Icon = tone === "positive" ? TrendingUp : tone === "warning" ? AlertTriangle : Lightbulb;
  return (
    <div className="dash-card flex h-full gap-3 border-l-4 p-4" style={{ borderLeftColor: color }}>
      <span
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg"
        style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        {props.title ? <div className="text-sm font-semibold leading-snug text-foreground">{props.title}</div> : null}
        <div className="mt-0.5 text-sm leading-relaxed text-foreground/90 [&_p]:m-0">
          {Markdown ? <Markdown markdown={String(props.text ?? "")} /> : String(props.text ?? "")}
        </div>
      </div>
    </div>
  );
});

// ---------- BarChart ----------

const BarChartApi = {
  name: "BarChart",
  schema: z.object({
    title: z.string().optional(),
    data: CommonSchemas.DynamicValue,
    xKey: z.string(),
    series: z.array(seriesItem),
    stacked: z.boolean().optional(),
    percent: z.boolean().optional(),
    horizontal: z.boolean().optional(),
    format,
    ...axisOptions,
    weight,
  }),
};

const BarChart = createComponentImplementation(BarChartApi, ({ props }) => {
  const s = useChartStyle();
  const rows = useChartRows(props.data, props.series.map((x) => x.key));
  const horizontal = Boolean(props.horizontal);
  const stacked = Boolean(props.stacked || props.percent);
  const valueTick = props.percent ? percentTick : (v: unknown) => tick(v, props.format);
  return (
    <ChartBox title={props.title} empty={rows.length === 0} height={props.height ?? (horizontal ? Math.max(220, rows.length * 32 + 60) : 260)}>
      <ResponsiveContainer>
        <RBarChart
          data={rows}
          layout={horizontal ? "vertical" : "horizontal"}
          stackOffset={props.percent ? "expand" : undefined}
          margin={{ left: horizontal ? 24 : 0, right: props.showValues && horizontal ? 36 : 0, top: props.showValues && !horizontal ? 16 : 4, bottom: props.xLabel && !horizontal ? 14 : 0 }}
        >
          <CartesianGrid {...s.gridProps} vertical={horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" tickFormatter={valueTick} {...s.axisProps} label={xLabelOf(props.yLabel, s.muted)} />
              <YAxis type="category" dataKey={props.xKey} width={110} {...s.axisProps} />
            </>
          ) : (
            <>
              <XAxis dataKey={props.xKey} {...s.axisProps} {...categoryAxis(rows, props.xKey)} label={xLabelOf(props.xLabel, s.muted)} />
              <YAxis tickFormatter={valueTick} {...s.axisProps} width={yWidth(props.yLabel, props.format)} label={yLabelOf(props.yLabel, s.muted)} />
            </>
          )}
          <Tooltip formatter={(v) => formatValue(v, props.format)} {...s.tooltip} />
          {(props.legend ?? props.series.length > 1) && <Legend {...s.legendProps} />}
          {props.series.map((x, i) => (
            <Bar
              {...chartAnimation(rows.length)}
              key={x.key}
              dataKey={x.key}
              name={x.label ?? x.key}
              fill={s.colors[i % s.colors.length]}
              stackId={stacked ? "a" : undefined}
              // Rounded only at the tip, and only on the outer piece of a stack.
              radius={stacked && i < props.series.length - 1 ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
              maxBarSize={horizontal ? 28 : 56}
            >
              {props.showValues && !props.percent && (
                <LabelList
                  dataKey={x.key}
                  position={stacked ? "center" : horizontal ? "right" : "top"}
                  formatter={(v) => tick(v, props.format)}
                  fill={stacked ? "#fff" : s.muted}
                  fontSize={10}
                />
              )}
            </Bar>
          ))}
          {(props.referenceLines ?? []).map((l, i) => (
            <ReferenceLine
              key={i}
              {...(horizontal ? { x: l.value } : { y: l.value })}
              stroke={s.amber}
              strokeDasharray="5 4"
              ifOverflow="extendDomain"
              label={l.label ? { value: l.label, fill: s.muted, fontSize: 11, position: "insideTopRight" } : undefined}
            />
          ))}
        </RBarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- LineChart ----------

const LineChartApi = {
  name: "LineChart",
  schema: z.object({
    title: z.string().optional(),
    data: CommonSchemas.DynamicValue,
    xKey: z.string(),
    series: z.array(seriesItem),
    format,
    ...axisOptions,
    weight,
  }),
};

const LineChart = createComponentImplementation(LineChartApi, ({ props }) => {
  const s = useChartStyle();
  const rows = useChartRows(props.data, props.series.map((x) => x.key));
  return (
    <ChartBox title={props.title} empty={rows.length === 0} height={props.height}>
      <ResponsiveContainer>
        <RLineChart data={rows} margin={{ top: props.showValues ? 16 : 4, bottom: props.xLabel ? 14 : 0 }}>
          <CartesianGrid {...s.gridProps} />
          <XAxis dataKey={props.xKey} {...s.axisProps} label={xLabelOf(props.xLabel, s.muted)} />
          <YAxis tickFormatter={(v) => tick(v, props.format)} {...s.axisProps} width={yWidth(props.yLabel, props.format)} label={yLabelOf(props.yLabel, s.muted)} />
          <Tooltip formatter={(v) => formatValue(v, props.format)} {...s.tooltip} />
          {(props.legend ?? props.series.length > 1) && <Legend {...s.legendProps} />}
          {props.series.map((x, i) => (
            <Line {...chartAnimation(rows.length)} key={x.key} type="monotone" dataKey={x.key} name={x.label ?? x.key} stroke={s.colors[i % s.colors.length]} strokeWidth={2.25} dot={rows.length < 25 ? { r: 3, strokeWidth: 2, fill: "hsl(var(--card))" } : false} activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--card))" }}>
              {props.showValues && <LabelList dataKey={x.key} position="top" formatter={(v) => tick(v, props.format)} fill={s.muted} fontSize={10} />}
            </Line>
          ))}
          {(props.referenceLines ?? []).map((l, i) => (
            <ReferenceLine
              key={i}
              y={l.value}
              stroke={s.amber}
              strokeDasharray="5 4"
              ifOverflow="extendDomain"
              label={l.label ? { value: l.label, fill: s.muted, fontSize: 11, position: "insideTopRight" } : undefined}
            />
          ))}
        </RLineChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- PieChart ----------

const PieChartApi = {
  name: "PieChart",
  schema: z.object({
    title: z.string().optional(),
    data: CommonSchemas.DynamicValue,
    nameKey: z.string(),
    valueKey: z.string(),
    donut: z.boolean().optional(),
    showValues: z.boolean().optional(),
    format,
    height: z.number().optional(),
    weight,
  }),
};

const PieChart = createComponentImplementation(PieChartApi, ({ props }) => {
  const s = useChartStyle();
  const rows = useChartRows(props.data, [props.valueKey]);
  const total = rows.reduce((sum, r) => sum + (typeof r[props.valueKey] === "number" ? (r[props.valueKey] as number) : 0), 0);
  return (
    <ChartBox title={props.title} empty={rows.length === 0} height={props.height}>
      <ResponsiveContainer>
        <RPieChart>
          <Pie {...chartAnimation(rows.length, 24)}
            data={rows}
            dataKey={props.valueKey}
            nameKey={props.nameKey}
            innerRadius={props.donut === false ? 0 : "45%"}
            outerRadius="75%"
            paddingAngle={1}
            label={props.showValues ? (e: { value?: number }) => (total > 0 && e.value ? `${((e.value / total) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%` : "") : false}
          >
            {rows.map((_, i) => (
              <Cell key={i} fill={s.colors[i % s.colors.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(v) => formatValue(v, props.format)} {...s.tooltip} />
          <Legend {...s.legendProps} />
        </RPieChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- DataTable ----------

const DataTableApi = {
  name: "DataTable",
  schema: z.object({
    title: z.string().optional(),
    data: CommonSchemas.DynamicValue,
    columns: z.array(
      z.object({
        key: z.string(),
        label: z.string().optional(),
        format,
        display: z.enum(["text", "bar", "heat", "delta"]).optional(),
        align: z.enum(["left", "right", "center"]).optional(),
        total: z.enum(["sum", "avg", "none"]).optional(),
      }),
    ),
    maxRows: z.number().optional(),
    pageSize: z.number().optional(),
    sortable: z.boolean().optional(),
    search: z.boolean().optional(),
    totals: z.boolean().optional(),
    weight,
  }),
};

const SUMMABLE: Format[] = ["number", "currency", "compact", "decimal"];

const DataTable = createComponentImplementation(DataTableApi, ({ props }) => {
  const s = useChartStyle();
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const all = rowsOf(props.data);
  const numericCols = props.columns.filter((c) => c.format && c.format !== "text" && c.format !== "date").map((c) => c.key);
  const rows = numericRows(all, numericCols);
  const sortable = props.sortable ?? true;

  const q = query.trim().toLowerCase();
  const filtered = q ? rows.filter((r) => props.columns.some((c) => String(r[c.key] ?? "").toLowerCase().includes(q))) : rows;
  const sorted = sort
    ? [...filtered].sort((a, b) => {
        const x = a[sort.key];
        const y = b[sort.key];
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        const nx = toNumber(x);
        const ny = toNumber(y);
        return (nx !== null && ny !== null ? nx - ny : String(x).localeCompare(String(y), "pt-BR")) * sort.dir;
      })
    : filtered;

  const pageSize = props.pageSize && props.pageSize > 0 ? props.pageSize : null;
  const pages = pageSize ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
  const current = Math.min(page, pages - 1);
  const shown = pageSize ? sorted.slice(current * pageSize, (current + 1) * pageSize) : sorted.slice(0, props.maxRows ?? 50);

  // Ranges of the numeric columns, for the bars and the heat colors.
  const range = (key: string) => {
    const v = sorted.map((r) => r[key]).filter((n): n is number => typeof n === "number");
    return { min: v.length ? Math.min(...v) : 0, max: v.length ? Math.max(...v) : 0 };
  };
  const ranges = new Map(props.columns.filter((c) => c.display === "bar" || c.display === "heat").map((c) => [c.key, range(c.key)]));

  const cellStyle = (key: string, display: string | undefined, v: unknown) => {
    if (typeof v !== "number") return undefined;
    const r = ranges.get(key);
    if (!r) return undefined;
    if (display === "heat") {
      const t = r.max === r.min ? 1 : (v - r.min) / (r.max - r.min);
      return { background: shade("var(--a2ui-color-primary)", 0.15 + t * 0.35) };
    }
    const pct = r.max > 0 ? Math.max(0, (v / r.max) * 100) : 0;
    return { background: `linear-gradient(to left, ${shade("var(--a2ui-color-primary)", 0.22)} ${pct}%, transparent ${pct}%)` };
  };

  const alignOf = (c: (typeof props.columns)[number]) => c.align ?? (c.format && c.format !== "text" && c.format !== "date" ? "right" : "left");
  const alignClass = (a: string) => (a === "right" ? "text-right" : a === "center" ? "text-center" : "text-left");

  const totalFor = (c: (typeof props.columns)[number]) => {
    const mode = c.total ?? (SUMMABLE.includes(c.format) ? "sum" : "none");
    if (mode === "none") return "";
    const v = sorted.map((r) => r[c.key]).filter((n): n is number => typeof n === "number");
    if (!v.length) return "";
    const sum = v.reduce((a, b) => a + b, 0);
    return formatValue(mode === "avg" ? sum / v.length : sum, c.format);
  };

  return (
    <div className="min-w-[16rem] flex-1">
      <Frame title={props.title}>
        {all.length === 0 ? (
          <Empty />
        ) : (
          <div className="space-y-2">
            {props.search && (
              <input
                className="h-8 w-full max-w-xs rounded-md border border-border bg-background px-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/60 focus:ring-2 focus:ring-primary/15"
                placeholder="Buscar na tabela…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                aria-label="Buscar na tabela"
              />
            )}
            <div
              className="table-wrapper overflow-x-auto"
              role="region"
              tabIndex={0}
              aria-label={props.title ? `Tabela: ${props.title}` : "Tabela de dados"}
            >
              <table className="w-full text-sm">
                <caption className="sr-only">{props.title ?? "Tabela de dados"}</caption>
                <thead>
                  <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                    {props.columns.map((c) => {
                      const active = sort?.key === c.key;
                      return (
                        <th
                          key={c.key}
                          scope="col"
                          className={`whitespace-nowrap px-2.5 py-2 font-medium ${alignClass(alignOf(c))}`}
                          aria-sort={active ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}
                        >
                          {sortable ? (
                            <button
                              type="button"
                              className="uppercase tracking-wider transition-colors hover:text-foreground"
                              onClick={() => setSort(active && sort!.dir === -1 ? null : { key: c.key, dir: active ? -1 : 1 })}
                              title="Ordenar por esta coluna"
                            >
                              {c.label ?? c.key}
                              {active ? (sort!.dir === 1 ? " ▲" : " ▼") : ""}
                            </button>
                          ) : (
                            (c.label ?? c.key)
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row: Row, i) => (
                    <tr key={i} className="border-b border-border/50 transition-colors last:border-0 hover:bg-muted/50">
                      {props.columns.map((c) => {
                        const v = row[c.key];
                        const delta = c.display === "delta" && typeof v === "number" ? (v >= 0 ? s.secondary : s.primary) : undefined;
                        return (
                          <td
                            key={c.key}
                            className={`px-2.5 py-2 ${alignClass(alignOf(c))} ${alignOf(c) === "right" ? "tabular-nums" : ""}`}
                            style={{ ...cellStyle(c.key, c.display, v), color: delta }}
                          >
                            {delta && typeof v === "number" ? (v >= 0 ? "▲ " : "▼ ") : ""}
                            {formatValue(delta && typeof v === "number" ? Math.abs(v) : v, c.format)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                {props.totals && (
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                      {props.columns.map((c, i) => (
                        <td key={c.key} className={`px-2.5 py-2 ${alignClass(alignOf(c))} ${alignOf(c) === "right" ? "tabular-nums" : ""}`}>
                          {i === 0 ? "Total" : totalFor(c)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {pageSize ? (
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {sorted.length === 0 ? "Nenhuma linha." : `${current * pageSize + 1}–${Math.min(sorted.length, (current + 1) * pageSize)} de ${sorted.length} linhas`}
                </span>
                <span className="flex items-center gap-1">
                  <button type="button" className="rounded-md border border-border px-2.5 py-1 transition-colors hover:bg-muted disabled:opacity-40" disabled={current === 0} onClick={() => setPage(current - 1)}>
                    ‹ Anterior
                  </button>
                  <button type="button" className="rounded-md border border-border px-2.5 py-1 transition-colors hover:bg-muted disabled:opacity-40" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
                    Próxima ›
                  </button>
                </span>
              </div>
            ) : (
              sorted.length > shown.length && <div className="text-xs text-muted-foreground">Mostrando {shown.length} de {sorted.length} linhas.</div>
            )}
          </div>
        )}
      </Frame>
    </div>
  );
});

/** The standard layout/text/button/tabs components plus ours. Only these names pass the server's check. */
export const dashboardCatalog = basicCatalog.derive({
  catalogId: CATALOG_ID,
  components: [
    "Column",
    "Row",
    "Card",
    "Text",
    "Divider",
    "Button",
    "Tabs",
    Stat,
    Progress,
    Insight,
    BarChart,
    LineChart,
    AreaChart,
    ComposedChart,
    PieChart,
    ScatterChart,
    RadarChart,
    FunnelChart,
    Treemap,
    Heatmap,
    WaterfallChart,
    SankeyChart,
    BoxPlot,
    DataTable,
  ],
});
