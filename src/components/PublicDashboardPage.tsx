import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, Clock3, LockKeyhole } from "lucide-react";
import { useParams } from "react-router-dom";
import { DashboardSurface } from "@/a2ui/Surface";
import { api } from "@/lib/api";
import type { PublicDashboard } from "@/lib/types";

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

export function PublicDashboardPage() {
  const { token = "" } = useParams<{ token: string }>();
  const query = useQuery({
    queryKey: ["public-dashboard", token],
    queryFn: () => api<PublicDashboard>(`/api/public/dashboards/${encodeURIComponent(token)}`),
    retry: false,
    enabled: Boolean(token),
    refetchInterval: (q) => {
      const data = q.state.data as PublicDashboard | undefined;
      return data?.refreshMinutes ? data.refreshMinutes * 60_000 : false;
    },
  });

  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  const data = query.data;

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <BarChart3 className="size-4" />
          </span>
          <span className="text-base font-semibold tracking-tight">namadash</span>
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <LockKeyhole className="size-3" />
            Dashboard compartilhada
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1600px] space-y-4 p-4 sm:p-6">
        {query.isLoading && <p className="text-sm text-muted-foreground">Carregando dashboard…</p>}
        {query.error && (
          <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-sm" role="alert">
            <h1 className="text-xl font-semibold tracking-tight">Dashboard indisponível</h1>
            <p className="mt-2 text-sm text-muted-foreground">{(query.error as Error).message}</p>
          </div>
        )}
        {data && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{data.title}</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Compartilhada por <span className="font-medium text-foreground">{data.ownerName}</span> · Dados de {when(data.dataAt)}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary/15 px-2.5 py-1 text-xs font-medium text-secondary-strong">
                <Clock3 className="size-3.5" />
                {data.refreshMinutes ? refreshLabel(data.refreshMinutes) : "Congelada"}
              </span>
            </div>

            {data.hasErrors && (
              <p className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm text-primary" role="status">
                Algumas consultas não retornaram dados nesta atualização.
              </p>
            )}

            {data.refreshFailed && (
              <p className="flex items-start gap-1.5 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm text-primary" role="alert">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                Não foi possível atualizar agora; mostrando a última versão disponível.
              </p>
            )}

            <div className="dashboard-canvas">
              <DashboardSurface components={data.components} data={data.data} params={data.params} />
            </div>
          </>
        )}
      </main>

      <footer className="border-t border-border px-4 py-6 text-center text-xs text-muted-foreground">Compartilhado com namadash. Somente leitura.</footer>
    </div>
  );
}
