import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Share2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

type SharedDashboard = { id: string; title: string; sourceName: string; createdAt: string; ownerName: string };

export function SharedWithMePage() {
  const navigate = useNavigate();
  const shared = useQuery({
    queryKey: ["shared-dashboards"],
    queryFn: () => api<{ items: SharedDashboard[] }>("/api/dashboards/shared"),
    retry: false,
  });

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex min-h-14 flex-wrap items-center gap-2 border-b border-border bg-card px-3 sm:gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate("/")} aria-label="Voltar para as conversas" title="Voltar para as conversas">
          <ArrowLeft />
        </Button>
        <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <Share2 className="size-4" />
          </span>
          Compartilhados comigo
        </h1>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-4 p-4 sm:p-6">
        <p className="text-sm text-muted-foreground">Dashboards que outras pessoas compartilharam com a sua conta. O acesso é somente leitura e não inclui o chat.</p>
        {shared.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {shared.error && <p className="text-sm text-primary">{(shared.error as Error).message}</p>}
        {shared.data?.items.length === 0 && (
          <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            Nenhuma dashboard compartilhada com você ainda.
          </div>
        )}
        {shared.data && shared.data.items.length > 0 && (
          <ul className="space-y-2">
            {shared.data.items.map((item) => (
              <li key={item.id}>
                <Link
                  to={`/d/${item.id}`}
                  className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/40"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Share2 className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {item.sourceName} · compartilhada em {new Date(item.createdAt).toLocaleDateString("pt-BR")}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
