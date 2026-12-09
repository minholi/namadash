import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, Clock3, LockKeyhole } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { DashboardSurface } from "@/a2ui/Surface";
import { api } from "@/lib/api";
import type { DashboardData, Snapshot } from "@/lib/types";

const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function refreshLabel(minutes: number): string {
  if (minutes === 5) return "Atualiza a cada 5 minutos";
  if (minutes === 15) return "Atualiza a cada 15 minutos";
  if (minutes === 30) return "Atualiza a cada 30 minutos";
  if (minutes === 60) return "Atualiza a cada hora";
  if (minutes === 360) return "Atualiza a cada 6 horas";
  if (minutes === 1440) return "Atualiza uma vez por dia";
  return `Atualiza a cada ${minutes} minutos`;
}

type RefreshResult = { snapshot: Snapshot };

export function SharedDashboardPage() {
  const { id = "" } = useParams<{ id: string }>();
  const dashboard = useQuery({
    queryKey: ["shared-dashboard", id],
    queryFn: () => api<DashboardData>(`/api/dashboards/${id}`),
    retry: false,
    enabled: Boolean(id),
  });
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  useEffect(() => {
    setSnapshot(dashboard.data?.snapshot ?? null);
  }, [dashboard.data]);

  useEffect(() => {
    const data = dashboard.data;
    if (!data || !snapshot || !data.refreshMinutes) return;
    let cancelled = false;
    let running = false;
    const run = async () => {
      if (running || cancelled) return;
      running = true;
      try {
        const result = await api<RefreshResult>(`/api/dashboards/${id}/refresh`, {
          method: "POST",
          body: JSON.stringify({ save: false, params: snapshot.params }),
        });
        if (!cancelled) {
          setSnapshot(result.snapshot);
          setRefreshError(null);
        }
      } catch (e) {
        if (!cancelled) setRefreshError((e as Error).message);
      } finally {
        running = false;
      }
    };
    const timer = window.setInterval(() => void run(), data.refreshMinutes * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [dashboard.data, id, snapshot]);

  const data = dashboard.error ? undefined : dashboard.data;
  const current = snapshot ?? data?.snapshot ?? null;

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <BarChart3 className="size-4" />
            </span>
            namadash
          </Link>
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <LockKeyhole className="size-3" />
            Compartilhada com você
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] space-y-4 p-4 sm:p-6">
        {dashboard.isLoading && <p className="text-sm text-muted-foreground">Carregando dashboard…</p>}
        {dashboard.error && (
          <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-sm" role="alert">
            <h1 className="text-xl font-semibold tracking-tight">Dashboard indisponível</h1>
            <p className="mt-2 text-sm text-muted-foreground">{(dashboard.error as Error).message}</p>
            <Link to="/" className="mt-4 inline-block text-sm font-medium text-primary underline underline-offset-2">
              Voltar para as conversas
            </Link>
          </div>
        )}
        {data && current && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{data.title}</h1>
                <p className="mt-1 text-sm text-muted-foreground">Dados de {when(current.createdAt as string)}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary/15 px-2.5 py-1 text-xs font-medium text-secondary-strong">
                <Clock3 className="size-3.5" />
                {data.refreshMinutes ? refreshLabel(data.refreshMinutes) : "Congelada"}
              </span>
            </div>

            {refreshError && (
              <p className="flex items-start gap-1.5 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm text-primary" role="alert">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                Não foi possível atualizar agora: {refreshError}
              </p>
            )}

            <div className="dashboard-canvas">
              <DashboardSurface components={data.components} data={current.data} params={current.params} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
