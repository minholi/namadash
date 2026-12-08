import { Component, useMemo, type ReactNode } from "react";
import { z } from "zod";
import { useTheme } from "@/lib/theme";

// Pieces shared by every chart/table of our A2UI catalog (src/a2ui/catalog.tsx and src/a2ui/charts.tsx).

const LIGHT_COLORS = ["#4F46E5", "#0F766E", "#334155", "#D97706", "#7C3AED", "#65A30D", "#94A3B8", "#E11D48"];
// Os mesmos tons, mais claros para continuar legíveis no fundo escuro.
const DARK_COLORS = ["#818CF8", "#2DD4BF", "#CBD5E1", "#FBBF24", "#A78BFA", "#A3E635", "#94A3B8", "#FB7185"];

/** Colors and text styles for the charts, following the light/dark theme. */
export function useChartStyle() {
  const dark = useTheme() === "dark";
  const text = "hsl(var(--foreground))";
  const muted = "hsl(var(--muted-foreground))";
  const grid = "hsl(var(--border))";
  const colors = dark ? DARK_COLORS : LIGHT_COLORS;
  const axis = { fill: muted, fontSize: 11 };
  return {
    colors,
    primary: colors[0],
    secondary: colors[1],
    graphite: colors[2],
    amber: colors[3],
    text,
    muted,
    grid,
    axis,
    /** Light horizontal guide lines only: the bars and lines carry the eye, not the grid. */
    gridProps: { stroke: grid, strokeOpacity: dark ? 0.5 : 0.7, vertical: false },
    /** Axes without the heavy black line and tick marks. */
    axisProps: { tick: axis, axisLine: false, tickLine: false, tickMargin: 6 },
    tooltip: {
      contentStyle: {
        background: "hsl(var(--card))",
        border: "1px solid hsl(var(--border))",
        borderRadius: 10,
        color: text,
        fontSize: 12,
        padding: "8px 12px",
        boxShadow: dark ? "0 8px 24px rgba(0,0,0,.45)" : "0 8px 24px rgba(61,60,60,.12)",
      },
      labelStyle: { color: text, fontWeight: 600, marginBottom: 4 },
      itemStyle: { color: text, padding: "1px 0" },
      cursor: { fill: "hsl(var(--muted))", opacity: 0.6 },
    },
    legend: (value: string) => <span style={{ color: muted, fontSize: 12 }}>{value}</span>,
    /** Small round markers in the legend instead of the default squares. */
    legendProps: {
      formatter: (value: string) => <span style={{ color: muted, fontSize: 12 }}>{value}</span>,
      iconType: "circle" as const,
      iconSize: 8,
      wrapperStyle: { paddingTop: 8 },
    },
  };
}
export type ChartStyle = ReturnType<typeof useChartStyle>;

// ---------- number and date formats ----------

export const FORMATS = ["number", "currency", "percent", "text", "compact", "ratio", "decimal", "date"] as const;
export const format = z.enum(FORMATS).optional();
export type Format = z.infer<typeof format>;

/** A number, also when the database sent it as text ("327605.13"). Anything else is null. */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return null;
}

function formatDate(value: unknown): string {
  const text = String(value);
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!m) return text;
  const day = `${m[3]}/${m[2]}/${m[1]}`;
  return m[4] && `${m[4]}:${m[5]}` !== "00:00" ? `${day} ${m[4]}:${m[5]}` : day;
}

const compactFormat = (value: number, digits = 1) =>
  new Intl.NumberFormat("pt-BR", { notation: "compact", compactDisplay: "short", maximumFractionDigits: digits }).format(value);

/** The text a value is shown as. Text stays text; numbers follow `fmt` (pt-BR). */
export function formatValue(value: unknown, fmt: Format): string {
  if (value === null || value === undefined || value === "") return "—";
  if (fmt === "date") return formatDate(value);
  if (fmt === "text") return String(value);
  const n = toNumber(value);
  if (n === null || (fmt === undefined && typeof value !== "number")) return String(value);
  switch (fmt) {
    case "currency":
      return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
    case "percent":
      return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
    case "ratio":
      return `${(n * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
    case "compact":
      return compactFormat(n);
    case "decimal":
      return n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    default:
      return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  }
}

/** Big-number form for indicators: "R$ 4,5 mi" instead of a number too wide for the card. */
export function headline(value: unknown, fmt: Format): string {
  const n = toNumber(value);
  // Money gets short earlier than plain numbers: "R$ 327,6 mil" fits a card where "R$ 327.605" does not.
  const limit = fmt === "currency" ? 100_000 : 1_000_000;
  if (n === null || fmt === "text" || fmt === "date" || fmt === "percent" || fmt === "ratio" || fmt === "decimal" || Math.abs(n) < limit) {
    return formatValue(value, fmt);
  }
  const short = compactFormat(n, Math.abs(n) < 1_000_000 ? 0 : 1);
  return fmt === "currency" ? `R$ ${short}` : short;
}

/** Compact form for axis ticks, so long numbers do not eat the chart. */
export function tick(value: unknown, fmt: Format): string {
  const n = toNumber(value);
  if (n === null) return String(value);
  if (fmt === "date") return formatDate(value);
  if (fmt === "ratio") return `${Math.round(n * 100)}%`;
  const short = compactFormat(n);
  return fmt === "currency" ? `R$ ${short}` : fmt === "percent" ? `${short}%` : short;
}

// ---------- data ----------

export type Row = Record<string, unknown>;
export const rowsOf = (data: unknown): Row[] => (Array.isArray(data) ? (data.filter((r) => r && typeof r === "object") as Row[]) : []);

/** Rows where the listed columns are real numbers (text numbers from the database are converted). */
export function numericRows(rows: Row[], keys: string[]): Row[] {
  return rows.map((r) => {
    const copy: Row = { ...r };
    for (const k of keys) {
      const n = toNumber(r[k]);
      if (n !== null) copy[k] = n;
    }
    return copy;
  });
}

/**
 * Recharts anima de novo quando a referência dos dados muda. Memoizar aqui evita que um
 * re-render do chat/tema/resize faça o gráfico inteiro animar outra vez. A assinatura das
 * chaves entra na dependência para o memo continuar correto quando o schema muda.
 */
export function useChartRows(data: unknown, keys: string[]): Row[] {
  const signature = keys.join("\u0000");
  return useMemo(() => numericRows(rowsOf(data), keys), [data, signature]);
}

/** Entrada curta e suave; desligada em séries grandes e respeitando prefers-reduced-motion. */
export function chartAnimation(points: number, maxPoints = 300) {
  return {
    isAnimationActive: points > maxPoints ? (false as const) : ("auto" as const),
    animationDuration: 500,
    animationEasing: "ease-out" as const,
  };
}

// ---------- frame ----------

/** One broken chart (bad data, a loop in a flow...) must not blank the whole dashboard. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="py-10 text-center text-sm text-muted-foreground">Não foi possível desenhar este gráfico com os dados recebidos.</div>
    ) : (
      this.props.children
    );
  }
}

export function Frame({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="dash-card h-full w-full p-4">
      {title && <div className="mb-3 text-sm font-semibold leading-snug tracking-tight text-foreground">{title}</div>}
      <Boundary>{children}</Boundary>
    </div>
  );
}

export const Empty = () => (
  <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
    <span className="text-sm font-medium text-muted-foreground">Sem dados para este filtro</span>
    <span className="text-xs text-muted-foreground/80">Tente outro período ou outra opção nos filtros.</span>
  </div>
);

/** The common box of a chart: title, empty state and a fixed height. */
export function ChartBox({ title, empty, height = 260, children }: { title?: string; empty: boolean; height?: number; children: ReactNode }) {
  return (
    <div className="min-w-[16rem] flex-1">
      <Frame title={title}>{empty ? <Empty /> : <div style={{ height }}>{children}</div>}</Frame>
    </div>
  );
}

// ---------- shared schema pieces ----------

export const seriesItem = z.object({ key: z.string(), label: z.string().optional() });

/** Options every chart with axes accepts. */
export const axisOptions = {
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
  legend: z.boolean().optional(),
  height: z.number().optional(),
  showValues: z.boolean().optional(),
  referenceLines: z.array(z.object({ value: z.number(), label: z.string().optional() })).optional(),
};

/** Where a color sits between "almost nothing" and "the most", as a CSS color. `css` is a color variable or value. */
export function shade(css: string, fraction: number): string {
  const pct = Math.round(10 + 80 * Math.min(1, Math.max(0, fraction)));
  return `color-mix(in srgb, ${css} ${pct}%, transparent)`;
}

/** Width of the value axis: wider for a title and for "R$ 1,2 mil"-style ticks. */
export const yWidth = (title: string | undefined, fmt: Format) => (title ? 64 : 52) + (fmt === "currency" ? 20 : 0);

/** Props for a category axis: every label shown when there are few, tilted when they would collide. */
export function categoryAxis(rows: Row[], key: string) {
  const labels = rows.map((r) => String(r[key] ?? ""));
  const longest = Math.max(0, ...labels.map((l) => l.length));
  const tilted = (labels.length >= 6 && longest > 5) || (labels.length >= 3 && longest > 10);
  const interval: number | "preserveStartEnd" = labels.length <= 16 ? 0 : "preserveStartEnd";
  return tilted
    ? { interval, angle: -30, textAnchor: "end" as const, height: 58 }
    : { interval };
}
