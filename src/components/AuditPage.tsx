import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ScrollText } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/apiClient";
import type { AuditEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

export function AuditPage() {
  const navigate = useNavigate();
  const audit = useQuery({
    queryKey: ["audit", 100],
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET("/api/audit", { params: { query: { limit: 100 } } });
      if (error || !data) throw new Error(error?.error ?? `Não foi possível carregar a auditoria (${response.status}).`);
      return data;
    },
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
            <ScrollText className="size-4" />
          </span>
          Auditoria
        </h1>
        <span className="ml-auto text-xs text-muted-foreground">Últimas 100 ações</span>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-4 p-4 sm:p-6">
        <p className="text-sm text-muted-foreground">
          Ações administrativas, autenticação e mutações da API. O conteúdo das mensagens e os segredos não são registrados.
        </p>

        {audit.isLoading && <p className="text-sm text-muted-foreground">Carregando auditoria…</p>}
        {audit.error && <p className="text-sm text-primary">{(audit.error as Error).message}</p>}
        {audit.data && (
          <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
            <table className="w-full text-sm">
              <caption className="sr-only">Registro de auditoria</caption>
              <thead>
                <tr className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th scope="col" className="px-4 py-2.5 text-left font-medium">Quando</th>
                  <th scope="col" className="px-4 py-2.5 text-left font-medium">Autor</th>
                  <th scope="col" className="px-4 py-2.5 text-left font-medium">Ação</th>
                  <th scope="col" className="hidden px-4 py-2.5 text-left font-medium md:table-cell">Caminho</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {audit.data.items.map((item: AuditEntry) => (
                  <tr key={item.id} className="border-b border-border/60 last:border-0">
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground">
                      {new Date(item.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td className="max-w-48 truncate px-4 py-2.5">{item.actorEmail ?? item.actorId ?? "—"}</td>
                    <td className="px-4 py-2.5 font-medium">{item.action}</td>
                    <td className="hidden max-w-72 truncate px-4 py-2.5 text-xs text-muted-foreground md:table-cell">{item.path}</td>
                    <td className="px-4 py-2.5 text-right">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums",
                          (item.status ?? 0) >= 400 ? "bg-primary/10 text-primary" : "bg-secondary/15 text-secondary-strong",
                        )}
                      >
                        {item.status ?? "—"}
                      </span>
                    </td>
                  </tr>
                ))}
                {audit.data.items.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      Nenhuma ação registrada ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {audit.data && <p className="text-xs text-muted-foreground">{audit.data.total.toLocaleString("pt-BR")} registro(s) no total.</p>}
      </main>
    </div>
  );
}
