import { useQuery } from "@tanstack/react-query";
import { ArrowUp, BarChart3, CircleAlert, Database, Moon, Server, Sparkles, Sun, Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import type { AppConfig, Me } from "@/lib/types";
import { cn } from "@/lib/utils";

function StatusDot({ ok }: { ok: boolean | null }) {
  return (
    <span
      className={cn(
        "inline-flex size-2 rounded-full",
        ok === null ? "bg-muted-foreground/40" : ok ? "bg-secondary" : "bg-primary",
      )}
    />
  );
}

export default function App() {
  const [theme, setTheme] = useTheme();
  const configQuery = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/api/config"), retry: false });
  const meQuery = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/api/me"), retry: false });

  const config = configQuery.data;
  const error = configQuery.error ?? meQuery.error;
  const sourceOk = config ? config.source.kind === "simulated" || config.source.connected : null;

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex h-14 items-center gap-3 border-b border-border bg-card/80 px-4 backdrop-blur sm:px-6">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
          <BarChart3 className="size-4" />
        </span>
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="text-base font-semibold tracking-tight">namadash</h1>
          <span className="hidden text-xs text-muted-foreground sm:inline">converse com os dados</span>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {config && (
            <span className="hidden items-center gap-1.5 rounded-full border border-border bg-background/60 px-2.5 py-1 text-[11px] font-medium text-muted-foreground sm:inline-flex">
              <StatusDot ok={sourceOk} />
              {config.source.kind === "simulated" ? "Dados simulados" : "MCP"}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={theme === "dark" ? "Mudar para o modo claro" : "Mudar para o modo escuro"}
            title={theme === "dark" ? "Modo claro" : "Modo escuro"}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-8 px-4 py-10 sm:px-6 sm:py-16">
        <section className="space-y-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <Sparkles className="size-3.5" />
            Análise conversacional
          </span>
          <h2 className="max-w-3xl text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
            Converse com os dados.
            <span className="block text-muted-foreground">A dashboard aparece ao lado.</span>
          </h2>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            Pergunte em português. A IA consulta a fonte de dados por MCP, monta os gráficos e indicadores e deixa você
            atualizar, congelar ou versionar o resultado.
          </p>
        </section>

        <section>
          <div className="flex items-end gap-2 rounded-2xl border border-border bg-card p-2 shadow-sm focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
            <input
              className="h-10 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
              placeholder="Pergunte qualquer coisa sobre os dados…"
              aria-label="Mensagem"
              disabled
            />
            <Button size="icon" disabled title="Disponível quando o chat entrar no ar" aria-label="Enviar">
              <ArrowUp />
            </Button>
          </div>
          <p className="mt-2 px-2 text-xs text-muted-foreground">
            O chat e as dashboards entram no próximo marco. A fundação já está pronta.
          </p>
        </section>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm text-primary" role="alert">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{(error as Error).message}</span>
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="flex items-start gap-3 p-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary/10 text-secondary">
                <Server className="size-4" />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Fonte de dados</p>
                <p className="truncate text-sm font-semibold">
                  {config ? (config.source.kind === "simulated" ? "Simulada" : config.source.profile) : "…"}
                </p>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {config ? (
                    config.source.kind === "simulated" ? (
                      <>
                        <Wifi className="size-3" /> pronta para usar
                      </>
                    ) : config.source.connected ? (
                      <>
                        <Wifi className="size-3" /> conectada
                      </>
                    ) : (
                      <>
                        <WifiOff className="size-3" /> sem conexão
                      </>
                    )
                  ) : (
                    "verificando…"
                  )}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex items-start gap-3 p-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Sparkles className="size-4" />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Inteligência artificial</p>
                <p className="truncate text-sm font-semibold">{config ? (config.demo ? "Modo demonstração" : "Configurada") : "…"}</p>
                <p className="text-xs text-muted-foreground">
                  {config ? (config.demo ? "sem chave da OpenAI" : "respostas com streaming") : "verificando…"}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex items-start gap-3 p-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                <Database className="size-4" />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Banco</p>
                <p className="truncate text-sm font-semibold">
                  {config ? (config.database === "postgres" ? "PostgreSQL" : "PGlite") : "…"}
                </p>
                <p className="text-xs text-muted-foreground">{config?.database === "postgres" ? "servidor externo" : "local, sem instalar nada"}</p>
              </div>
            </CardContent>
          </Card>
        </section>
      </main>

      <footer className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">
        <span>namadash{config ? ` v${config.version}` : ""}</span>
        <span className="truncate">{meQuery.data ? `usando como ${meQuery.data.name}` : ""}</span>
      </footer>
    </div>
  );
}
