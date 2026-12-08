import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AlertTriangle, ChevronUp, Download, FileImage, FileSpreadsheet, FileText, Loader2, Lock, RefreshCw, Save, SlidersHorizontal, Snowflake, Trash2 } from "lucide-react";
import { DashboardSurface, type SurfaceAction } from "@/a2ui/Surface";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { api } from "@/lib/api";
import { exportDashboardCsv, exportDashboardPdf, exportDashboardPng } from "@/lib/exportDashboard";
import type { DashboardData, Snapshot, SnapshotMeta } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  dashboardId: string;
  /** Bumped by the parent when the AI republishes, so the panel reloads. */
  reloadKey: number;
  onAction: (action: SurfaceAction) => void;
  /** Called after this dashboard was deleted, so the parent can show another one. */
  onDeleted: () => void;
};

/** Refresh choices shown on screen. Must match REFRESH_MINUTES in server/schema.ts. */
const INTERVALS: { minutes: number | null; label: string; short: string }[] = [
  { minutes: null, label: "Congelada", short: "congelada" },
  { minutes: 5, label: "A cada 5 minutos", short: "a cada 5 min" },
  { minutes: 15, label: "A cada 15 minutos", short: "a cada 15 min" },
  { minutes: 30, label: "A cada 30 minutos", short: "a cada 30 min" },
  { minutes: 60, label: "A cada 1 hora", short: "a cada 1 hora" },
  { minutes: 360, label: "A cada 6 horas", short: "a cada 6 horas" },
  { minutes: 1440, label: "Uma vez por dia", short: "1 vez por dia" },
];
const intervalShort = (m: number | null) => INTERVALS.find((i) => i.minutes === m)?.short ?? `a cada ${m} min`;

const LIVE = "__live__";
const PREVIEW = "__preview__";

const when = (iso: string | number) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

/** "14:32" when it is today, "03/12 14:32" otherwise. */
function moment(iso: string | number) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${time}`;
}

type RefreshResult = { saved: boolean; snapshot: Snapshot; snapshots: SnapshotMeta[] };

export function DashboardPanel({ dashboardId, reloadKey, onAction, onDeleted }: Props) {
  const [confirm, confirmDialog] = useConfirm();
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  /** Minutes between automatic refreshes, or null when the dashboard is frozen. */
  const [refreshMinutes, setRefreshMinutes] = useState<number | null>(null);
  /** In automatic mode: true while showing the live numbers, false while looking at an older saved version. */
  const [following, setFollowing] = useState(true);
  /** The numbers on screen came from a run that was not saved (live data or a manual preview). */
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState<null | "manual" | "auto" | "freeze" | "save">(null);
  const [error, setError] = useState<string | null>(null);
  /** When the last automatic try happened, so a failing source is retried once per interval and not in a loop. */
  const [lastTry, setLastTry] = useState(0);
  const inFlight = useRef(false);
  const generation = useRef(0); // ignores answers that arrive after the person switched dashboards
  const exportRef = useRef<HTMLDivElement>(null);

  // The settings bar (filters, versions, refresh) can be folded to leave the whole panel to the dashboard. Remembered.
  const [headerOpen, setHeaderOpen] = useState(() => localStorage.getItem("namadash:cabecalho") !== "recolhido");
  const toggleHeader = () =>
    setHeaderOpen((v) => {
      localStorage.setItem("namadash:cabecalho", v ? "recolhido" : "aberto");
      return !v;
    });

  const canEdit = dash?.canEdit ?? false;
  const auto = refreshMinutes !== null;
  const live = auto && following;

  const load = useCallback(
    async (snapshotId?: string) => {
      const gen = ++generation.current;
      setError(null);
      try {
        const d = await api<DashboardData>(`/api/dashboards/${dashboardId}${snapshotId ? `?snapshot=${snapshotId}` : ""}`);
        if (gen !== generation.current) return;
        setDash(d);
        setSnapshot(d.snapshot);
        setSnapshots(d.snapshots);
        setValues(d.snapshot.params);
        setRefreshMinutes(d.refreshMinutes);
        setFollowing(!snapshotId);
        setUnsaved(false);
        setLastTry(0);
      } catch (e) {
        if (gen === generation.current) setError((e as Error).message);
      }
    },
    [dashboardId],
  );

  useEffect(() => {
    setDash(null);
    void load();
  }, [load, reloadKey]);

  /** Runs the queries again. `save` keeps the result as a new version (editors only). */
  const refresh = useCallback(
    async (kind: "manual" | "auto" | "save", params: Record<string, unknown>) => {
      if (inFlight.current) return;
      inFlight.current = true;
      const gen = generation.current;
      setBusy(kind);
      if (kind !== "auto") setError(null);
      if (kind === "auto") setLastTry(Date.now());
      try {
        const r = await api<RefreshResult>(`/api/dashboards/${dashboardId}/refresh`, {
          method: "POST",
          body: JSON.stringify({ params, save: kind === "save" }),
        });
        if (gen !== generation.current) return;
        setSnapshot(r.snapshot);
        setSnapshots(r.snapshots);
        setValues(r.snapshot.params);
        setUnsaved(!r.saved);
        if (kind === "auto") setError(null);
      } catch (e) {
        if (gen !== generation.current) return;
        const msg = (e as Error).message;
        setError(kind === "auto" ? `Não foi possível atualizar agora (${msg}). Tentamos de novo no próximo intervalo.` : msg);
      } finally {
        inFlight.current = false;
        setBusy(null);
      }
    },
    [dashboardId],
  );

  // Automatic refresh: while the numbers on screen are older than the interval, fetch them again. Only while the
  // tab is visible; coming back to the tab catches up at once.
  const dueAt = useMemo(() => {
    if (!snapshot || refreshMinutes === null) return null;
    return Math.max(new Date(snapshot.createdAt).getTime(), lastTry) + refreshMinutes * 60_000;
  }, [snapshot, refreshMinutes, lastTry]);

  useEffect(() => {
    if (!live || dueAt === null || !snapshot) return;
    const params = snapshot.params;
    const tick = () => {
      if (document.visibilityState === "visible" && Date.now() >= dueAt) void refresh("auto", params);
    };
    const timer = window.setTimeout(tick, Math.max(0, dueAt - Date.now()) + 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [live, dueAt, snapshot, refresh]);

  async function changeInterval(minutes: number | null) {
    if (!snapshot || minutes === refreshMinutes) return;
    if (minutes === null) return freeze();
    setError(null);
    try {
      await api(`/api/dashboards/${dashboardId}`, { method: "PATCH", body: JSON.stringify({ refreshMinutes: minutes }) });
      setRefreshMinutes(minutes);
      setFollowing(true);
      setLastTry(0);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** Keeps the numbers of now as a version and stops the automatic refresh. */
  async function freeze() {
    if (!snapshot || inFlight.current) return;
    inFlight.current = true;
    setBusy("freeze");
    setError(null);
    try {
      const r = await api<RefreshResult & { refreshMinutes: null }>(`/api/dashboards/${dashboardId}/freeze`, {
        method: "POST",
        body: JSON.stringify({ params: snapshot.params }),
      });
      setRefreshMinutes(null);
      setFollowing(true);
      setSnapshot(r.snapshot);
      setSnapshots(r.snapshots);
      setValues(r.snapshot.params);
      setUnsaved(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function removeSnapshot() {
    if (!snapshot?.id) return;
    const ok = await confirm({
      title: `Excluir a versão #${snapshot.seq}?`,
      message: (
        <>
          Os números de <strong className="font-medium text-foreground">{snapshot.label ?? "esta versão"}</strong> ({when(snapshot.createdAt)}) deixam de
          existir. As outras versões e a dashboard continuam. Isso não pode ser desfeito.
        </>
      ),
      confirmLabel: "Excluir versão",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/dashboards/${dashboardId}/snapshots/${snapshot.id}`, { method: "DELETE" });
      await load(); // back to the newest remaining version
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function removeDashboard() {
    if (!dash) return;
    const ok = await confirm({
      title: "Apagar esta dashboard?",
      message: (
        <>
          <strong className="font-medium text-foreground">{dash.title}</strong> e todas as {snapshots.length > 1 ? `${snapshots.length} versões` : "versões"}{" "}
          serão apagadas. A conversa continua. Isso não pode ser desfeito.
        </>
      ),
      confirmLabel: "Apagar dashboard",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/dashboards/${dashboardId}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function pickVersion(value: string) {
    if (value === LIVE) {
      setFollowing(true);
      setLastTry(0);
      if (snapshot) void refresh("auto", snapshot.params);
      return;
    }
    if (value && value !== PREVIEW) void load(value);
  }

  const failed = useMemo(() => Object.entries(snapshot?.errors ?? {}), [snapshot]);

  if (error && !dash) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <p className="flex items-center gap-2 text-sm text-primary">
          <AlertTriangle className="size-4" /> {error}
        </p>
      </div>
    );
  }
  if (!dash || !snapshot) return <PanelSkeleton />;

  const set = (name: string, v: unknown) => setValues((cur) => ({ ...cur, [name]: v }));
  const dirty = dash.paramDefs.some((p) => String(values[p.name] ?? "") !== String(snapshot.params[p.name] ?? ""));
  // When the dashboard already opens with its own heading, repeating the title in this bar only wastes a line.
  const hasHeading = dash.components.some((c) => {
    const x = c as { component?: string; text?: unknown };
    return x.component === "Text" && typeof x.text === "string" && /^\s*#/.test(x.text);
  });

  const versionValue = live ? LIVE : snapshot.id ?? PREVIEW;
  const updating = busy === "auto" || busy === "manual";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-border bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/70">
        {/* Line 1: what is on screen and how it refreshes. */}
        <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:px-4">
          {!hasHeading && <h2 className="mr-1 truncate text-base font-semibold text-foreground">{dash.title}</h2>}
          <StatusPill live={live} auto={auto} unsaved={unsaved} updating={updating} seq={snapshot.seq} />
          <span className="text-xs text-muted-foreground">
            {live ? (
              <>
                Atualizado às {moment(snapshot.createdAt)} · {intervalShort(refreshMinutes)}
                {dueAt && !updating ? <span className="hidden sm:inline"> · próxima às {moment(dueAt)}</span> : null}
              </>
            ) : auto ? (
              <>
                Dados de {when(snapshot.createdAt)} ·{" "}
                <button className="font-medium text-secondary-strong hover:underline" onClick={() => pickVersion(LIVE)}>
                  voltar ao vivo
                </button>
              </>
            ) : (
              <>Dados de {when(snapshot.createdAt)}</>
            )}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            {dash.simulated && (
              <span className="hidden rounded-full bg-secondary/15 px-2 py-0.5 text-[11px] font-medium text-secondary-strong sm:inline">
                Dados simulados
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              disabled={busy !== null}
              onClick={() => void refresh("manual", snapshot.params)}
              title={auto ? "Atualizar agora" : "Rodar de novo com os dados de agora (prévia, não salva)"}
              aria-label="Atualizar agora"
            >
              <RefreshCw className={cn(updating && "animate-spin")} />
            </Button>
            <ExportMenu title={dash.title} queries={dash.queries} data={snapshot.data} targetRef={exportRef} onError={setError} />
            <Button
              variant={headerOpen ? "outline" : "ghost"}
              size="sm"
              onClick={toggleHeader}
              aria-expanded={headerOpen}
              title={headerOpen ? "Recolher filtros e versões" : "Mostrar filtros, versões e atualização automática"}
            >
              {headerOpen ? <ChevronUp /> : <SlidersHorizontal />}
              <span className="hidden sm:inline">{headerOpen ? "Recolher" : "Ajustes"}</span>
            </Button>
          </div>
        </div>

        {/* Line 2 (foldable): filters, refresh interval, versions and actions. */}
        {headerOpen && (
          <div className="space-y-3 border-t border-border/70 bg-muted/30 px-3 py-3 sm:px-4">
            {dash.paramDefs.length > 0 && (
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void refresh("manual", values);
                }}
              >
                {dash.paramDefs.map((p) => (
                  <Field key={p.name} label={p.label}>
                    {p.type === "select" ? (
                      <Select className="h-8 w-40 text-xs" value={String(values[p.name] ?? "")} onChange={(e) => set(p.name, e.target.value)}>
                        <option value="">Todos</option>
                        {(p.options ?? []).map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        className="h-8 w-40 text-xs"
                        type={p.type === "date" ? "date" : p.type === "number" ? "number" : "text"}
                        value={String(values[p.name] ?? "")}
                        onChange={(e) => set(p.name, e.target.value)}
                      />
                    )}
                  </Field>
                ))}
                <Button type="submit" size="sm" disabled={busy !== null || !dirty} title="Rodar a dashboard com estes filtros">
                  {busy === "manual" ? <Loader2 className="animate-spin" /> : null}
                  Aplicar filtros
                </Button>
              </form>
            )}

            <div className="flex flex-wrap items-end gap-3">
              <Field label="Atualização automática">
                {canEdit ? (
                  <Select
                    className="h-8 w-52 text-xs"
                    value={refreshMinutes === null ? "" : String(refreshMinutes)}
                    disabled={busy !== null}
                    onChange={(e) => void changeInterval(e.target.value === "" ? null : Number(e.target.value))}
                    aria-label="Atualização automática"
                  >
                    {INTERVALS.map((i) => (
                      <option key={i.label} value={i.minutes === null ? "" : String(i.minutes)}>
                        {i.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <span className="flex h-8 items-center text-xs text-foreground">{auto ? intervalShort(refreshMinutes) : "Congelada"}</span>
                )}
              </Field>

              <Field label="Versão">
                <Select className="h-8 w-auto max-w-[18rem] text-xs" value={versionValue} onChange={(e) => pickVersion(e.target.value)} aria-label="Versão dos dados">
                  {auto && <option value={LIVE}>Ao vivo (atualiza sozinha)</option>}
                  {!live && unsaved && <option value={PREVIEW}>Prévia não salva · {moment(snapshot.createdAt)}</option>}
                  {snapshots.map((s) => (
                    <option key={s.id ?? s.seq} value={s.id ?? ""}>
                      #{s.seq} · {s.label ?? "Versão"} · {when(s.createdAt)}
                    </option>
                  ))}
                </Select>
              </Field>

              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  {auto ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => void freeze()}
                      title="Guarda os números de agora como uma versão e para a atualização automática"
                    >
                      {busy === "freeze" ? <Loader2 className="animate-spin" /> : <Snowflake />}
                      Congelar agora
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => void refresh("save", values)}
                      title="Roda a dashboard de novo com estes filtros e guarda o resultado como uma nova versão"
                    >
                      {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />}
                      Salvar nova versão
                    </Button>
                  )}
                  {snapshot.id && snapshots.length > 1 && !live && (
                    <Button size="sm" variant="ghost" className="text-primary hover:text-primary" onClick={removeSnapshot} title="Excluir esta versão dos dados">
                      <Trash2 />
                      Excluir versão
                    </Button>
                  )}
                </div>
              )}
              {canEdit && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto hover:text-primary"
                  disabled={busy !== null}
                  onClick={removeDashboard}
                  title="Apaga esta dashboard com todas as versões (a conversa continua)"
                >
                  <Trash2 />
                  Apagar dashboard
                </Button>
              )}
            </div>
          </div>
        )}

        {(error || failed.length > 0) && (
          <div className="space-y-1 border-t border-primary/20 bg-primary/5 px-3 py-2 text-xs text-primary sm:px-4" role="alert">
            {error && (
              <p className="flex items-start gap-1.5">
                <AlertTriangle className="mt-px size-3.5 shrink-0" /> {error}
              </p>
            )}
            {failed.length > 0 && (
              <p className="flex items-start gap-1.5">
                <AlertTriangle className="mt-px size-3.5 shrink-0" />
                Algumas consultas falharam ({failed.map(([id, m]) => `${id}: ${m}`).join("; ")}).
              </p>
            )}
          </div>
        )}
      </header>
      <div className={cn("dashboard-canvas min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 transition-opacity sm:p-5", busy === "manual" && "opacity-60")}>
        <div ref={exportRef} className="mx-auto max-w-[1600px]">
          <DashboardSurface components={dash.components} data={snapshot.data} params={snapshot.params} onAction={onAction} />
        </div>
        {confirmDialog}
      </div>
    </div>
  );
}

function ExportMenu({
  title,
  queries,
  data,
  targetRef,
  onError,
}: {
  title: string;
  queries: { id: string; title: string }[];
  data: Record<string, unknown[]>;
  targetRef: RefObject<HTMLDivElement>;
  onError: (message: string) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState<null | "png" | "pdf" | "csv">(null);
  const close = () => menu.current?.removeAttribute("open");

  useEffect(() => {
    const details = menu.current;
    if (!details) return;
    const onPointerDown = (event: PointerEvent) => {
      if (details.open && !details.contains(event.target as Node)) details.removeAttribute("open");
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !details.open) return;
      details.removeAttribute("open");
      details.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  async function run(kind: "png" | "pdf" | "csv", action: () => Promise<void>) {
    close();
    if (busy) return;
    setBusy(kind);
    onError("");
    try {
      await action();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Não foi possível exportar a dashboard.");
    } finally {
      setBusy(null);
    }
  }

  const capture = () => {
    const node = targetRef.current;
    if (!node) {
      onError("A dashboard ainda não terminou de carregar.");
      return null;
    }
    return node;
  };

  return (
    <details ref={menu} className="relative">
      <summary
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}
        title="Exportar dashboard"
        aria-label="Exportar dashboard"
      >
        {busy ? <Loader2 className="animate-spin" /> : <Download />}
        <span className="hidden sm:inline">Exportar</span>
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-56 rounded-xl border border-border bg-card p-1 shadow-xl">
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
          disabled={Boolean(busy)}
          onClick={() => {
            const node = capture();
            if (node) void run("png", () => exportDashboardPng(node, title));
          }}
        >
          {busy === "png" ? <Loader2 className="size-4 animate-spin" /> : <FileImage className="size-4" />}
          Imagem (PNG)
        </button>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
          disabled={Boolean(busy)}
          onClick={() => {
            const node = capture();
            if (node) void run("pdf", () => exportDashboardPdf(node, title));
          }}
        >
          {busy === "pdf" ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}
          Documento (PDF)
        </button>
        <button
          type="button"
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
          disabled={Boolean(busy)}
          onClick={() => void run("csv", () => exportDashboardCsv(title, queries, data))}
        >
          {busy === "csv" ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />}
          Planilhas (CSV .zip)
        </button>
        <p className="px-2.5 pb-1 pt-1 text-[10px] leading-snug text-muted-foreground">Imagem e PDF exportam a aba ativa.</p>
      </div>
    </details>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function StatusPill({ live, auto, unsaved, updating, seq }: { live: boolean; auto: boolean; unsaved: boolean; updating: boolean; seq: number | null }) {
  const base = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold";
  if (live) {
    return (
      <span className={cn(base, "bg-secondary/15 text-secondary-strong")}>
        {updating ? (
          <Loader2 className="size-3 animate-spin" />
        ) : (
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-secondary opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-secondary" />
          </span>
        )}
        Ao vivo
      </span>
    );
  }
  if (unsaved) return <span className={cn(base, "bg-primary/10 text-primary")}>Prévia não salva</span>;
  if (auto) return <span className={cn(base, "bg-muted text-foreground")}>Versão #{seq}</span>;
  return (
    <span className={cn(base, "bg-muted text-foreground")}>
      <Lock className="size-3" /> Congelada
    </span>
  );
}

function PanelSkeleton() {
  return (
    <div className="flex h-full flex-col" aria-busy="true" aria-label="Carregando dashboard">
      <div className="flex h-12 items-center gap-3 border-b border-border bg-card px-4">
        <div className="h-4 w-40 animate-pulse rounded bg-muted" />
        <div className="h-4 w-20 animate-pulse rounded-full bg-muted" />
      </div>
      <div className="space-y-4 p-5">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    </div>
  );
}
