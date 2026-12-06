import { A2uiSurface, MarkdownComponentContext, type ReactCatalogComponent } from "@a2ui/react";
import { MessageProcessor } from "@a2ui/web_core";
import { useEffect, useMemo, useRef } from "react";
import { dashboardCatalog } from "./catalog";
import { CATALOG_ID, SURFACE_ID } from "./ids";

export type SurfaceAction = { name: string; context: Record<string, unknown> };

type Props = {
  /** The flat A2UI component list the AI produced. */
  components: unknown[];
  /** Query results, by query id: they are what the components' "/data/<id>" paths read. */
  data: Record<string, unknown[]>;
  /** Parameter values in use, exposed to components at "/params". */
  params: Record<string, unknown>;
  /** Called when someone clicks a button of the dashboard (for example a drill-down). */
  onAction?: (action: SurfaceAction) => void;
};

/** Minimal, safe Markdown for Text: headings and **bold**, built as React elements (never as HTML). */
function Markdown({ markdown }: { markdown: string }) {
  return (
    <>
      {markdown.split("\n").map((line, i) => {
        const heading = line.match(/^(#{1,3})\s+(.*)$/);
        const body = (heading ? heading[2] : line).split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
          part.startsWith("**") && part.endsWith("**") ? <strong key={j}>{part.slice(2, -2)}</strong> : part,
        );
        if (!heading) return <p key={i}>{body}</p>;
        const size = heading[1].length === 1 ? "text-2xl" : heading[1].length === 2 ? "text-xl sm:text-2xl" : "text-base";
        return (
          <p key={i} className={`${size} font-semibold tracking-tight text-foreground`}>
            {body}
          </p>
        );
      })}
    </>
  );
}

/** Draws an AI-made dashboard with the A2UI renderer. Numbers are swapped in through the data model, so refreshing is cheap. */
export function DashboardSurface({ components, data, params, onAction }: Props) {
  const actionRef = useRef(onAction);
  actionRef.current = onAction;

  // A new processor (and surface) whenever the layout changes; data changes only update the data model below.
  const layoutKey = useMemo(() => JSON.stringify(components), [components]);
  const { surface, processor, error } = useMemo(() => {
    const processor = new MessageProcessor<ReactCatalogComponent>([dashboardCatalog as never], (payload: { name: string; context?: Record<string, unknown> }) => {
      actionRef.current?.({ name: payload.name, context: payload.context ?? {} });
    });
    try {
      processor.processMessages([
        {
          version: "1.0",
          createSurface: { surfaceId: SURFACE_ID, catalogId: CATALOG_ID, components: JSON.parse(layoutKey), dataModel: { data: {}, params: {} } },
        },
      ] as never);
      return { processor, surface: processor.model.surfacesMap.get(SURFACE_ID) ?? null, error: null };
    } catch (e) {
      return { processor, surface: null, error: e instanceof Error ? e.message : "Erro ao desenhar a dashboard." };
    }
  }, [layoutKey]);

  useEffect(() => {
    try {
      processor.processMessages([
        { version: "1.0", updateDataModel: { surfaceId: SURFACE_ID, path: "/data", value: data } },
        { version: "1.0", updateDataModel: { surfaceId: SURFACE_ID, path: "/params", value: params } },
      ] as never);
    } catch (e) {
      console.error("Erro ao atualizar os dados da dashboard:", e);
    }
  }, [processor, data, params]);

  if (error || !surface) {
    return <p className="text-sm text-primary">Não foi possível desenhar esta dashboard.{error ? ` (${error})` : ""}</p>;
  }
  return (
    <MarkdownComponentContext.Provider value={Markdown}>
      <A2uiSurface surface={surface as never} />
    </MarkdownComponentContext.Provider>
  );
}
