import { useId, useMemo } from "react";
import { createComponentImplementation } from "@a2ui/react";
import { CommonSchemas } from "@a2ui/web_core/v1_0";
import {
  Area,
  AreaChart as RAreaChart,
  Bar,
  BarChart as RBarChart,
  CartesianGrid,
  Cell,
  ComposedChart as RComposedChart,
  LabelList,
  Legend,
  Line,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart as RRadarChart,
  Rectangle,
  ReferenceLine,
  ResponsiveContainer,
  Sankey as RSankey,
  Scatter,
  ScatterChart as RScatterChart,
  Tooltip,
  Treemap as RTreemap,
  XAxis,
  YAxis,
  ZAxis,
  useChartWidth,
  useMargin,
} from "recharts";
import { z } from "zod";
import {
  axisOptions,
  chartAnimation,
  ChartBox,
  Empty,
  format,
  formatValue,
  Frame,
  numericRows,
  rowsOf,
  seriesItem,
  shade,
  tick,
  toNumber,
  useChartRows,
  useChartStyle,
  yWidth,
  categoryAxis,
  type ChartStyle,
  type Format,
  type Row,
} from "./shared";

// More A2UI components for analysts. The server checks the same shapes in server/catalogo.ts: keep the two in step.

const weight = z.number().optional();
const data = CommonSchemas.DynamicValue;

type Lines = { value: number; label?: string }[] | undefined;

const xLabelOf = (text: string | undefined, s: ChartStyle) =>
  text ? { value: text, position: "insideBottom" as const, offset: -2, fill: s.muted, fontSize: 11 } : undefined;
const yLabelOf = (text: string | undefined, s: ChartStyle) =>
  text ? { value: text, angle: -90, position: "insideLeft" as const, fill: s.muted, fontSize: 11, style: { textAnchor: "middle" as const } } : undefined;

/** Dashed lines for goals or limits. They refer to the value axis (the vertical one, or the horizontal one in sideways bars). */
function referenceLines(lines: Lines, s: ChartStyle, opts: { sideways?: boolean; yAxisId?: string } = {}) {
  return (lines ?? []).map((l, i) => (
    <ReferenceLine
      key={i}
      {...(opts.sideways ? { x: l.value } : { y: l.value })}
      yAxisId={opts.yAxisId}
      stroke={s.amber}
      strokeDasharray="5 4"
      ifOverflow="extendDomain"
      label={l.label ? { value: l.label, fill: s.muted, fontSize: 11, position: "insideTopRight" } : undefined}
    />
  ));
}

const percentTick = (v: unknown) => `${Math.round(Number(v) * 100)}%`;

// ---------- AreaChart ----------

const AreaChartApi = {
  name: "AreaChart",
  schema: z.object({
    title: z.string().optional(),
    data,
    xKey: z.string(),
    series: z.array(seriesItem),
    stacked: z.boolean().optional(),
    percent: z.boolean().optional(),
    format,
    ...axisOptions,
    weight,
  }),
};

export const AreaChart = createComponentImplementation(AreaChartApi, ({ props }) => {
  const s = useChartStyle();
  const gradient = `area-${useId().replace(/:/g, "")}`;
  const keys = props.series.map((x) => x.key);
  const rows = useChartRows(props.data, keys);
  const stacked = Boolean(props.stacked || props.percent);
  return (
    <ChartBox title={props.title} empty={rows.length === 0} height={props.height}>
      <ResponsiveContainer>
        <RAreaChart data={rows} stackOffset={props.percent ? "expand" : undefined} margin={{ bottom: props.xLabel ? 14 : 0 }}>
          {/* A soft fade toward the axis reads better than a flat block of color. */}
          <defs>
            {props.series.map((x, i) => (
              <linearGradient key={x.key} id={`${gradient}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.colors[i % s.colors.length]} stopOpacity={stacked ? 0.85 : 0.35} />
                <stop offset="100%" stopColor={s.colors[i % s.colors.length]} stopOpacity={stacked ? 0.55 : 0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid {...s.gridProps} />
          <XAxis dataKey={props.xKey} {...s.axisProps} label={xLabelOf(props.xLabel, s)} />
          <YAxis tickFormatter={props.percent ? percentTick : (v) => tick(v, props.format)} {...s.axisProps} width={yWidth(props.yLabel, props.format)} label={yLabelOf(props.yLabel, s)} />
          <Tooltip formatter={(v) => formatValue(v, props.format)} {...s.tooltip} />
          {(props.legend ?? props.series.length > 1) && <Legend {...s.legendProps} />}
          {props.series.map((x, i) => (
            <Area
              {...chartAnimation(rows.length)}
              key={x.key}
              type="monotone"
              dataKey={x.key}
              name={x.label ?? x.key}
              stroke={s.colors[i % s.colors.length]}
              fill={`url(#${gradient}-${i})`}
              fillOpacity={1}
              strokeWidth={2.25}
              activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--card))" }}
              stackId={stacked ? "a" : undefined}
            >
              {props.showValues && !stacked && <LabelList dataKey={x.key} position="top" formatter={(v) => tick(v, props.format)} fill={s.muted} fontSize={10} />}
            </Area>
          ))}
          {referenceLines(props.referenceLines, s)}
        </RAreaChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- ComposedChart: bars, lines and areas together, with an optional second axis ----------

const composedSeries = z.object({
  key: z.string(),
  label: z.string().optional(),
  type: z.enum(["bar", "line", "area"]).optional(),
  axis: z.enum(["left", "right"]).optional(),
  format,
});

const ComposedChartApi = {
  name: "ComposedChart",
  schema: z.object({
    title: z.string().optional(),
    data,
    xKey: z.string(),
    series: z.array(composedSeries),
    stacked: z.boolean().optional(),
    format,
    rightFormat: format,
    rightLabel: z.string().optional(),
    ...axisOptions,
    weight,
  }),
};

export const ComposedChart = createComponentImplementation(ComposedChartApi, ({ props }) => {
  const s = useChartStyle();
  const rows = useChartRows(props.data, props.series.map((x) => x.key));
  const hasRight = props.series.some((x) => x.axis === "right");
  const fmtOf = (key: unknown): Format => props.series.find((x) => x.key === key)?.format ?? (props.series.find((x) => x.key === key)?.axis === "right" ? props.rightFormat : props.format);
  // Areas first, then bars, then lines: lines stay readable on top.
  const order = { area: 0, bar: 1, line: 2 } as const;
  const drawn = props.series.map((x, i) => ({ ...x, color: s.colors[i % s.colors.length], kind: x.type ?? "bar" })).sort((a, b) => order[a.kind] - order[b.kind]);
  return (
    <ChartBox title={props.title} empty={rows.length === 0} height={props.height}>
      <ResponsiveContainer>
        <RComposedChart data={rows} margin={{ bottom: props.xLabel ? 14 : 0 }}>
          <CartesianGrid {...s.gridProps} />
          <XAxis dataKey={props.xKey} {...s.axisProps} {...categoryAxis(rows, props.xKey)} label={xLabelOf(props.xLabel, s)} />
          <YAxis yAxisId="left" tickFormatter={(v) => tick(v, props.format)} {...s.axisProps} width={yWidth(props.yLabel, props.format)} label={yLabelOf(props.yLabel, s)} />
          {hasRight && (
            <YAxis
              yAxisId="right"
              orientation="right"
              tickFormatter={(v) => tick(v, props.rightFormat ?? props.format)}
              {...s.axisProps}
              width={props.rightLabel ? 64 : 52}
              label={props.rightLabel ? { value: props.rightLabel, angle: 90, position: "insideRight", fill: s.muted, fontSize: 11, style: { textAnchor: "middle" } } : undefined}
            />
          )}
          <Tooltip formatter={(v, _n, item) => formatValue(v, fmtOf((item as { dataKey?: unknown } | undefined)?.dataKey))} {...s.tooltip} />
          {(props.legend ?? props.series.length > 1) && <Legend {...s.legendProps} />}
          {drawn.map((x) => {
            const yAxisId = x.axis === "right" ? "right" : "left";
            const labels = props.showValues ? (
              <LabelList dataKey={x.key} position="top" formatter={(v) => tick(v, fmtOf(x.key))} fill={s.muted} fontSize={10} />
            ) : null;
            if (x.kind === "line")
              return (
                <Line {...chartAnimation(rows.length)} key={x.key} yAxisId={yAxisId} type="monotone" dataKey={x.key} name={x.label ?? x.key} stroke={x.color} strokeWidth={2.25} dot={rows.length < 25 ? { r: 3, strokeWidth: 2, fill: "hsl(var(--card))" } : false} activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--card))" }}>
                  {labels}
                </Line>
              );
            if (x.kind === "area")
              return (
                <Area {...chartAnimation(rows.length)} key={x.key} yAxisId={yAxisId} type="monotone" dataKey={x.key} name={x.label ?? x.key} stroke={x.color} fill={x.color} fillOpacity={0.3} strokeWidth={2}>
                  {labels}
                </Area>
              );
            return (
              <Bar {...chartAnimation(rows.length)} key={x.key} yAxisId={yAxisId} dataKey={x.key} name={x.label ?? x.key} fill={x.color} radius={2} stackId={props.stacked ? `stack-${yAxisId}` : undefined}>
                {labels}
              </Bar>
            );
          })}
          {referenceLines(props.referenceLines, s, { yAxisId: "left" })}
        </RComposedChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- ScatterChart (also bubbles, when sizeKey is given) ----------

const ScatterChartApi = {
  name: "ScatterChart",
  schema: z.object({
    title: z.string().optional(),
    data,
    xKey: z.string(),
    yKey: z.string(),
    sizeKey: z.string().optional(),
    groupKey: z.string().optional(),
    nameKey: z.string().optional(),
    xFormat: format,
    yFormat: format,
    sizeFormat: format,
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
    legend: z.boolean().optional(),
    height: z.number().optional(),
    weight,
  }),
};

export const ScatterChart = createComponentImplementation(ScatterChartApi, ({ props }) => {
  const s = useChartStyle();
  const keys = [props.xKey, props.yKey, ...(props.sizeKey ? [props.sizeKey] : [])];
  const numeric = useChartRows(props.data, keys);
  const rows = useMemo(
    () => numeric.filter((r) => typeof r[props.xKey] === "number" && typeof r[props.yKey] === "number"),
    [numeric, props.xKey, props.yKey],
  );
  const groups = useMemo(() => {
    const result = new Map<string, Row[]>();
    for (const r of rows) {
      const g = props.groupKey ? String(r[props.groupKey] ?? "—") : "";
      result.set(g, [...(result.get(g) ?? []), r]);
    }
    return result;
  }, [rows, props.groupKey]);
  const tip = ({ active, payload }: { active?: boolean; payload?: readonly { payload?: Row }[] }) => {
    const row = active ? payload?.[0]?.payload : undefined;
    if (!row) return null;
    return (
      <div className="rounded-[10px] border border-border bg-card px-3 py-2 text-xs text-foreground shadow-lg">
        {props.nameKey && <div className="mb-1 font-semibold">{String(row[props.nameKey] ?? "")}</div>}
        {props.groupKey && !props.nameKey && <div className="mb-1 font-semibold">{String(row[props.groupKey] ?? "")}</div>}
        <div>
          {props.xLabel ?? props.xKey}: {formatValue(row[props.xKey], props.xFormat)}
        </div>
        <div>
          {props.yLabel ?? props.yKey}: {formatValue(row[props.yKey], props.yFormat)}
        </div>
        {props.sizeKey && (
          <div>
            {props.sizeKey}: {formatValue(row[props.sizeKey], props.sizeFormat)}
          </div>
        )}
      </div>
    );
  };
  return (
    <ChartBox title={props.title} empty={rows.length === 0} height={props.height ?? 300}>
      <ResponsiveContainer>
        <RScatterChart margin={{ bottom: props.xLabel ? 14 : 0 }}>
          <CartesianGrid {...s.gridProps} vertical />
          <XAxis type="number" domain={["auto", "auto"]} dataKey={props.xKey} name={props.xLabel ?? props.xKey} tickFormatter={(v) => tick(v, props.xFormat)} {...s.axisProps} label={xLabelOf(props.xLabel, s)} />
          <YAxis type="number" domain={["auto", "auto"]} dataKey={props.yKey} name={props.yLabel ?? props.yKey} tickFormatter={(v) => tick(v, props.yFormat)} {...s.axisProps} width={yWidth(props.yLabel, props.yFormat)} label={yLabelOf(props.yLabel, s)} />
          {props.sizeKey ? <ZAxis type="number" dataKey={props.sizeKey} range={[50, 500]} /> : <ZAxis range={[60, 60]} />}
          <Tooltip content={tip} cursor={{ strokeDasharray: "3 3" }} />
          {(props.legend ?? (groups.size > 1 && Boolean(props.groupKey))) && <Legend {...s.legendProps} />}
          {[...groups.entries()].map(([name, list], i) => (
            <Scatter {...chartAnimation(rows.length, 120)} key={name} name={name || "Pontos"} data={list} fill={s.colors[i % s.colors.length]} fillOpacity={0.75} />
          ))}
        </RScatterChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- RadarChart ----------

const RadarChartApi = {
  name: "RadarChart",
  schema: z.object({
    title: z.string().optional(),
    data,
    categoryKey: z.string(),
    series: z.array(seriesItem),
    format,
    legend: z.boolean().optional(),
    height: z.number().optional(),
    weight,
  }),
};

export const RadarChart = createComponentImplementation(RadarChartApi, ({ props }) => {
  const s = useChartStyle();
  const rows = useChartRows(props.data, props.series.map((x) => x.key));
  return (
    <ChartBox title={props.title} empty={rows.length === 0} height={props.height ?? 300}>
      <ResponsiveContainer>
        <RRadarChart data={rows} outerRadius="70%">
          <PolarGrid stroke={s.grid} />
          <PolarAngleAxis dataKey={props.categoryKey} tick={{ fill: s.text, fontSize: 11 }} />
          <PolarRadiusAxis {...s.axisProps} tickFormatter={(v) => tick(v, props.format)} stroke={s.grid} />
          <Tooltip formatter={(v) => formatValue(v, props.format)} {...s.tooltip} />
          {(props.legend ?? props.series.length > 1) && <Legend {...s.legendProps} />}
          {props.series.map((x, i) => (
            <Radar {...chartAnimation(rows.length, 40)} key={x.key} name={x.label ?? x.key} dataKey={x.key} stroke={s.colors[i % s.colors.length]} fill={s.colors[i % s.colors.length]} fillOpacity={0.25} strokeWidth={2} />
          ))}
        </RRadarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- FunnelChart: stages with the conversion between them ----------

const FunnelChartApi = {
  name: "FunnelChart",
  schema: z.object({ title: z.string().optional(), data, nameKey: z.string(), valueKey: z.string(), format, weight }),
};

export const FunnelChart = createComponentImplementation(FunnelChartApi, ({ props }) => {
  const s = useChartStyle();
  const numeric = useChartRows(props.data, [props.valueKey]);
  const rows = useMemo(() => numeric.filter((r) => typeof r[props.valueKey] === "number"), [numeric, props.valueKey]);
  const first = rows.length ? (rows[0][props.valueKey] as number) : 0;
  const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "—");
  return (
    <div className="min-w-[16rem] flex-1">
      <Frame title={props.title}>
        {rows.length === 0 ? (
          <Empty />
        ) : (
          <div className="space-y-3 py-1">
            {rows.map((r, i) => {
              const v = r[props.valueKey] as number;
              const prev = i > 0 ? (rows[i - 1][props.valueKey] as number) : null;
              // Name above, bar across the whole card, conversion below: reads well in a wide card and in a narrow one.
              return (
                <div key={i} className="text-center">
                  <div className="mb-1 truncate text-xs font-medium text-foreground" title={String(r[props.nameKey])}>
                    {String(r[props.nameKey] ?? "")}
                  </div>
                  <div className="relative h-8 w-full">
                    <div
                      className="absolute inset-y-0 left-1/2 flex -translate-x-1/2 items-center justify-center rounded-md text-xs font-semibold text-white transition-[width] duration-500 motion-reduce:transition-none"
                      style={{ width: `${first > 0 ? Math.max(4, (v / first) * 100) : 4}%`, minWidth: "3.75rem", background: s.colors[i % s.colors.length] }}
                    >
                      <span className="whitespace-nowrap px-1.5">{formatValue(v, props.format)}</span>
                    </div>
                  </div>
                  <div className="mt-1 text-[11px] leading-snug text-muted-foreground">
                    {prev === null ? (
                      "Início do funil · 100%"
                    ) : (
                      <>
                        <span className="font-medium text-foreground/80">{pct(v, prev)}</span> da etapa anterior ·{" "}
                        <span className="font-medium text-foreground/80">{pct(v, first)}</span> do início
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Frame>
    </div>
  );
});

// ---------- Treemap ----------

const TreemapApi = {
  name: "Treemap",
  schema: z.object({
    title: z.string().optional(),
    data,
    nameKey: z.string(),
    valueKey: z.string(),
    groupKey: z.string().optional(),
    format,
    height: z.number().optional(),
    weight,
  }),
};

type CellProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  depth?: number;
  name?: string;
  value?: number;
  root?: { name?: string };
  /** Grouped treemaps draw only the leaves (depth 2); the groups only give them their color. */
  grouped: boolean;
  colorOf: (index: number | undefined, rootName: string | undefined) => string;
  fmt: Format;
  border: string;
};

function TreemapCell(p: CellProps) {
  const { x = 0, y = 0, width = 0, height = 0 } = p;
  if (p.depth !== (p.grouped ? 2 : 1)) return null;
  const name = p.name ?? "";
  const room = Math.max(3, Math.floor((width - 12) / 7));
  return (
    <g>
      <Rectangle x={x} y={y} width={width} height={height} fill={p.colorOf(p.index, p.root?.name)} fillOpacity={0.9} stroke={p.border} strokeWidth={2} />
      {width > 64 && height > 30 && (
        <text x={x + 6} y={y + 16} fill="#fff" fontSize={12} fontWeight={600}>
          {name.length > room ? `${name.slice(0, room - 1)}…` : name}
        </text>
      )}
      {width > 64 && height > 46 && (
        <text x={x + 6} y={y + 32} fill="#fff" fillOpacity={0.85} fontSize={11}>
          {formatValue(p.value, p.fmt)}
        </text>
      )}
    </g>
  );
}

export const Treemap = createComponentImplementation(TreemapApi, ({ props }) => {
  const s = useChartStyle();
  const numeric = useChartRows(props.data, [props.valueKey]);
  const rows = useMemo(
    () => numeric.filter((r) => typeof r[props.valueKey] === "number" && (r[props.valueKey] as number) > 0),
    [numeric, props.valueKey],
  );
  const { nodes, groupIndex } = useMemo(() => {
    const index = new Map<string, number>();
    const leaf = (r: Row) => ({ name: String(r[props.nameKey] ?? ""), size: r[props.valueKey] as number });
    let result: unknown[];
    if (props.groupKey) {
      const byGroup = new Map<string, Row[]>();
      for (const r of rows) {
        const g = String(r[props.groupKey] ?? "—");
        byGroup.set(g, [...(byGroup.get(g) ?? []), r]);
      }
      result = [...byGroup.entries()].map(([name, list], i) => {
        index.set(name, i);
        return { name, children: list.map(leaf) };
      });
    } else {
      result = rows.map(leaf);
    }
    return { nodes: result, groupIndex: index };
  }, [rows, props.groupKey, props.nameKey, props.valueKey]);
  const colorOf: CellProps["colorOf"] = (index, rootName) => s.colors[(props.groupKey ? (groupIndex.get(rootName ?? "") ?? 0) : (index ?? 0)) % s.colors.length];
  return (
    <ChartBox title={props.title} empty={nodes.length === 0} height={props.height ?? 300}>
      <ResponsiveContainer>
        <RTreemap
          {...chartAnimation(rows.length, 60)}
          data={nodes as never}
          dataKey="size"
          nameKey="name"
          content={<TreemapCell grouped={Boolean(props.groupKey)} colorOf={colorOf} fmt={props.format} border="hsl(var(--card))" />}
        >
          <Tooltip formatter={(v) => formatValue(v, props.format)} {...s.tooltip} />
        </RTreemap>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- Heatmap (cohorts, hour x weekday, channel x month...) ----------

const HeatmapApi = {
  name: "Heatmap",
  schema: z.object({
    title: z.string().optional(),
    data,
    xKey: z.string(),
    yKey: z.string(),
    valueKey: z.string(),
    format,
    xFormat: format,
    yFormat: format,
    scale: z.enum(["sequential", "diverging"]).optional(),
    showValues: z.boolean().optional(),
    weight,
  }),
};

export const Heatmap = createComponentImplementation(HeatmapApi, ({ props }) => {
  const rows = numericRows(rowsOf(props.data), [props.valueKey]);
  const xs: string[] = [];
  const ys: string[] = [];
  const cell = new Map<string, number | null>();
  for (const r of rows) {
    const x = String(r[props.xKey] ?? "");
    const y = String(r[props.yKey] ?? "");
    if (!xs.includes(x)) xs.push(x);
    if (!ys.includes(y)) ys.push(y);
    cell.set(`${y}\u0000${x}`, toNumber(r[props.valueKey]));
  }
  const values = [...cell.values()].filter((v): v is number => v !== null);
  const max = values.length ? Math.max(...values) : 0;
  const min = values.length ? Math.min(...values) : 0;
  const diverging = props.scale === "diverging";
  const reach = Math.max(Math.abs(max), Math.abs(min)) || 1;
  const background = (v: number | null | undefined) => {
    if (v === null || v === undefined) return undefined;
    if (diverging) return shade(v >= 0 ? "var(--a2ui-color-secondary)" : "var(--a2ui-color-primary)", Math.abs(v) / reach);
    return shade("var(--a2ui-color-primary)", max === min ? 1 : (v - min) / (max - min));
  };
  const show = props.showValues ?? xs.length * ys.length <= 120;
  return (
    <div className="min-w-[16rem] flex-1">
      <Frame title={props.title}>
        {rows.length === 0 ? (
          <Empty />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0.5 text-xs">
              <thead>
                <tr>
                  <th />
                  {xs.map((x) => (
                    <th key={x} className="px-1 py-1 text-center font-medium text-muted-foreground">
                      {formatValue(x, props.xFormat)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ys.map((y) => (
                  <tr key={y}>
                    <th className="whitespace-nowrap pr-2 text-right font-medium text-muted-foreground">{formatValue(y, props.yFormat)}</th>
                    {xs.map((x) => {
                      const v = cell.get(`${y}\u0000${x}`);
                      return (
                        <td
                          key={x}
                          className="rounded-sm px-1 py-1.5 text-center tabular-nums text-foreground"
                          style={{ background: background(v) }}
                          title={`${formatValue(y, props.yFormat)} · ${formatValue(x, props.xFormat)}: ${formatValue(v, props.format)}`}
                        >
                          {show ? formatValue(v, props.format) : " "}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Frame>
    </div>
  );
});

// ---------- WaterfallChart ----------

const WaterfallApi = {
  name: "WaterfallChart",
  schema: z.object({
    title: z.string().optional(),
    data,
    nameKey: z.string(),
    valueKey: z.string(),
    totalKey: z.string().optional(),
    totalLabel: z.string().optional(),
    format,
    showValues: z.boolean().optional(),
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
    height: z.number().optional(),
    weight,
  }),
};

export const WaterfallChart = createComponentImplementation(WaterfallApi, ({ props }) => {
  const s = useChartStyle();
  const numeric = useChartRows(props.data, [props.valueKey]);
  const steps = useMemo(() => {
    const rows = numeric.filter((r) => typeof r[props.valueKey] === "number");
    const truthy = (v: unknown) => v === true || v === "true" || v === "t" || v === 1 || v === "1" || v === "sim";
    let running = 0;
    const result = rows.map((r) => {
      const v = r[props.valueKey] as number;
      const isTotal = props.totalKey ? truthy(r[props.totalKey]) : false;
      const from = isTotal ? 0 : running;
      const to = isTotal ? v : running + v;
      running = to;
      return { name: String(r[props.nameKey] ?? ""), range: [Math.min(from, to), Math.max(from, to)] as [number, number], delta: v, total: to, kind: isTotal ? "total" : v >= 0 ? "up" : "down" };
    });
    if (props.totalLabel && result.length) {
      result.push({ name: props.totalLabel, range: [Math.min(0, running), Math.max(0, running)], delta: running, total: running, kind: "total" });
    }
    return result;
  }, [numeric, props.valueKey, props.nameKey, props.totalKey, props.totalLabel]);
  const color = (kind: string) => (kind === "total" ? s.graphite : kind === "up" ? s.secondary : s.primary);
  const signed = (v: number, kind: string) => (kind === "total" ? formatValue(v, props.format) : `${v > 0 ? "+" : ""}${formatValue(v, props.format)}`);
  const tip = ({ active, payload }: { active?: boolean; payload?: readonly { payload?: (typeof steps)[number] }[] }) => {
    const step = active ? payload?.[0]?.payload : undefined;
    if (!step) return null;
    return (
      <div className="rounded-[10px] border border-border bg-card px-3 py-2 text-xs text-foreground shadow-lg">
        <div className="mb-1 font-semibold">{step.name}</div>
        <div>{step.kind === "total" ? "Total" : "Variação"}: {signed(step.delta, step.kind)}</div>
        {step.kind !== "total" && <div>Acumulado: {formatValue(step.total, props.format)}</div>}
      </div>
    );
  };
  return (
    <ChartBox title={props.title} empty={steps.length === 0} height={props.height}>
      <ResponsiveContainer>
        <RBarChart data={steps} margin={{ bottom: props.xLabel ? 14 : 0, top: props.showValues ? 16 : 4 }}>
          <CartesianGrid {...s.gridProps} />
          <XAxis dataKey="name" {...s.axisProps} {...categoryAxis(steps, "name")} label={xLabelOf(props.xLabel, s)} />
          <YAxis tickFormatter={(v) => tick(v, props.format)} {...s.axisProps} width={yWidth(props.yLabel, props.format)} label={yLabelOf(props.yLabel, s)} />
          <Tooltip content={tip} cursor={{ fill: "hsl(var(--muted))", opacity: 0.5 }} />
          <ReferenceLine y={0} stroke={s.muted} />
          <Bar {...chartAnimation(steps.length, 80)} dataKey="range" radius={2}>
            {steps.map((st, i) => (
              <Cell key={i} fill={color(st.kind)} />
            ))}
            {props.showValues && <LabelList dataKey="delta" position="top" formatter={(v) => tick(v, props.format)} fill={s.muted} fontSize={10} />}
          </Bar>
        </RBarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- SankeyChart: flows between stages (source -> target) ----------

const SankeyApi = {
  name: "SankeyChart",
  schema: z.object({
    title: z.string().optional(),
    data,
    sourceKey: z.string(),
    targetKey: z.string(),
    valueKey: z.string(),
    format,
    height: z.number().optional(),
    weight,
  }),
};

type SankeyNodeProps = {
  x: number;
  y: number;
  width: number;
  height: number;
  index: number;
  payload: { name: string; value: number };
};
type SankeyLook = { colors: string[]; text: string; muted: string; fmt: Format };

function SankeyNode(p: SankeyNodeProps & SankeyLook) {
  const chartWidth = useChartWidth() ?? 0;
  const margin = useMargin();
  const plotLeft = margin?.left ?? 0;
  const plotRight = chartWidth - (margin?.right ?? 0);
  // Nós da coluna da esquerda recebem rótulo na margem esquerda; os da direita, na margem direita.
  const onLeft = p.x + p.width / 2 < (plotLeft + plotRight) / 2;
  const labelX = onLeft ? p.x - 6 : p.x + p.width + 6;
  const anchor = onLeft ? "end" : "start";
  return (
    <g>
      <Rectangle x={p.x} y={p.y} width={p.width} height={p.height} fill={p.colors[p.index % p.colors.length]} fillOpacity={0.95} />
      <text x={labelX} y={p.y + p.height / 2 - 2} textAnchor={anchor} fill={p.text} fontSize={11} fontWeight={600}>
        {p.payload.name}
      </text>
      <text x={labelX} y={p.y + p.height / 2 + 11} textAnchor={anchor} fill={p.muted} fontSize={10}>
        {formatValue(p.payload.value, p.fmt)}
      </text>
    </g>
  );
}

export const SankeyChart = createComponentImplementation(SankeyApi, ({ props }) => {
  const s = useChartStyle();
  const rows = numericRows(rowsOf(props.data), [props.valueKey]).filter(
    (r) => typeof r[props.valueKey] === "number" && (r[props.valueKey] as number) > 0 && String(r[props.sourceKey]) !== String(r[props.targetKey]),
  );
  const names: string[] = [];
  const idx = (n: string) => {
    let i = names.indexOf(n);
    if (i < 0) {
      names.push(n);
      i = names.length - 1;
    }
    return i;
  };
  const links = rows.map((r) => ({ source: idx(String(r[props.sourceKey])), target: idx(String(r[props.targetKey])), value: r[props.valueKey] as number }));
  // A flow that loops back on itself cannot be drawn: stop with the readable "could not draw" message.
  const out = new Map<number, number[]>();
  for (const l of links) out.set(l.source, [...(out.get(l.source) ?? []), l.target]);
  const state = new Map<number, 1 | 2>();
  const visit = (n: number) => {
    if (state.get(n) === 2) return;
    if (state.get(n) === 1) throw new Error("loop");
    state.set(n, 1);
    for (const t of out.get(n) ?? []) visit(t);
    state.set(n, 2);
  };
  for (let i = 0; i < names.length; i++) visit(i);
  const nodes = names.map((name) => ({ name }));
  return (
    <ChartBox title={props.title} empty={links.length === 0} height={props.height ?? 320}>
      <ResponsiveContainer>
        <RSankey
          data={{ nodes, links }}
          nodePadding={18}
          nodeWidth={10}
          margin={{ top: 8, right: 120, bottom: 8, left: 120 }}
          link={{ stroke: s.muted, strokeOpacity: 0.25 }}
          node={(p) => <SankeyNode {...(p as unknown as SankeyNodeProps)} colors={s.colors} text={s.text} muted={s.muted} fmt={props.format} />}
        >
          <Tooltip formatter={(v) => formatValue(v, props.format)} {...s.tooltip} />
        </RSankey>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- BoxPlot: distribution per group, from the five-number summary ----------

const BoxPlotApi = {
  name: "BoxPlot",
  schema: z.object({
    title: z.string().optional(),
    data,
    xKey: z.string(),
    minKey: z.string(),
    q1Key: z.string(),
    medianKey: z.string(),
    q3Key: z.string(),
    maxKey: z.string(),
    format,
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
    height: z.number().optional(),
    weight,
  }),
};

type BoxShapeProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: { min: number; q1: number; median: number; q3: number; max: number };
  stroke: string;
  fill: string;
  line: string;
};

function BoxShape({ x = 0, y = 0, width = 0, height = 0, payload, stroke, fill, line }: BoxShapeProps) {
  if (!payload) return null;
  const { min, q1, median, q3, max } = payload;
  const span = q3 - q1;
  const px = span > 0 ? height / span : 0; // pixels per unit of value, taken from the box itself
  const mid = x + width / 2;
  const yOf = (v: number) => y + (q3 - v) * px;
  return (
    <g>
      {px > 0 && (
        <>
          <line x1={mid} x2={mid} y1={yOf(max)} y2={y} stroke={line} strokeWidth={1.5} />
          <line x1={mid} x2={mid} y1={y + height} y2={yOf(min)} stroke={line} strokeWidth={1.5} />
          <line x1={x + width * 0.3} x2={x + width * 0.7} y1={yOf(max)} y2={yOf(max)} stroke={line} strokeWidth={1.5} />
          <line x1={x + width * 0.3} x2={x + width * 0.7} y1={yOf(min)} y2={yOf(min)} stroke={line} strokeWidth={1.5} />
        </>
      )}
      <rect x={x} y={y} width={width} height={Math.max(height, 2)} fill={fill} fillOpacity={0.35} stroke={stroke} strokeWidth={1.5} rx={2} />
      <line x1={x} x2={x + width} y1={px > 0 ? yOf(median) : y} y2={px > 0 ? yOf(median) : y} stroke={stroke} strokeWidth={2.5} />
    </g>
  );
}

export const BoxPlot = createComponentImplementation(BoxPlotApi, ({ props }) => {
  const s = useChartStyle();
  const numeric = useChartRows(props.data, [props.minKey, props.q1Key, props.medianKey, props.q3Key, props.maxKey]);
  const boxes = useMemo(
    () =>
      numeric
        .filter((r) => [props.minKey, props.q1Key, props.medianKey, props.q3Key, props.maxKey].every((k) => typeof r[k] === "number"))
        .map((r) => ({
          name: String(r[props.xKey] ?? ""),
          min: r[props.minKey] as number,
          q1: r[props.q1Key] as number,
          median: r[props.medianKey] as number,
          q3: r[props.q3Key] as number,
          max: r[props.maxKey] as number,
          box: [r[props.q1Key] as number, r[props.q3Key] as number] as [number, number],
        })),
    [numeric, props.minKey, props.q1Key, props.medianKey, props.q3Key, props.maxKey, props.xKey],
  );
  const lo = boxes.length ? Math.min(...boxes.map((b) => b.min)) : 0;
  const hi = boxes.length ? Math.max(...boxes.map((b) => b.max)) : 0;
  const pad = (hi - lo) * 0.05 || 1;
  const tip = ({ active, payload }: { active?: boolean; payload?: readonly { payload?: (typeof boxes)[number] }[] }) => {
    const b = active ? payload?.[0]?.payload : undefined;
    if (!b) return null;
    return (
      <div className="rounded-[10px] border border-border bg-card px-3 py-2 text-xs text-foreground shadow-lg">
        <div className="mb-1 font-semibold">{b.name}</div>
        <div>Máximo: {formatValue(b.max, props.format)}</div>
        <div>3º quartil: {formatValue(b.q3, props.format)}</div>
        <div>Mediana: {formatValue(b.median, props.format)}</div>
        <div>1º quartil: {formatValue(b.q1, props.format)}</div>
        <div>Mínimo: {formatValue(b.min, props.format)}</div>
      </div>
    );
  };
  return (
    <ChartBox title={props.title} empty={boxes.length === 0} height={props.height ?? 300}>
      <ResponsiveContainer>
        <RBarChart data={boxes} margin={{ bottom: props.xLabel ? 14 : 0 }}>
          <CartesianGrid {...s.gridProps} />
          <XAxis dataKey="name" {...s.axisProps} {...categoryAxis(boxes, "name")} label={xLabelOf(props.xLabel, s)} />
          <YAxis domain={[lo - pad, hi + pad]} tickFormatter={(v) => tick(v, props.format)} {...s.axisProps} width={yWidth(props.yLabel, props.format)} label={yLabelOf(props.yLabel, s)} />
          <Tooltip content={tip} cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }} />
          <Bar {...chartAnimation(boxes.length, 80)} dataKey="box" maxBarSize={56} shape={<BoxShape stroke={s.primary} fill={s.primary} line={s.muted} />} />
        </RBarChart>
      </ResponsiveContainer>
    </ChartBox>
  );
});

// ---------- Progress: a value against its goal ----------

const ProgressApi = {
  name: "Progress",
  schema: z.object({
    label: CommonSchemas.DynamicString,
    value: CommonSchemas.DynamicValue,
    target: CommonSchemas.DynamicValue,
    format,
    caption: CommonSchemas.DynamicString.optional(),
    weight,
  }),
};

export const Progress = createComponentImplementation(ProgressApi, ({ props }) => {
  const s = useChartStyle();
  const value = toNumber(props.value);
  const target = toNumber(props.target);
  const ratio = value !== null && target !== null && target !== 0 ? value / target : null;
  const color = ratio === null ? s.muted : ratio >= 1 ? s.secondary : ratio >= 0.7 ? s.amber : s.primary;
  return (
    <div className="dash-card h-full min-w-[12rem] flex-1 p-4">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{String(props.label ?? "")}</div>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">{ratio === null ? "—" : `${(ratio * 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%`}</span>
        <span className="text-xs text-muted-foreground">
          {formatValue(props.value, props.format)} de {formatValue(props.target, props.format)}
        </span>
      </div>
      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ width: `${Math.min(100, Math.max(0, (ratio ?? 0) * 100))}%`, background: color }} />
      </div>
      {props.caption ? <div className="mt-1.5 text-xs text-muted-foreground">{String(props.caption)}</div> : null}
    </div>
  );
});
