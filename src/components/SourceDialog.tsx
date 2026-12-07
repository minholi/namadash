import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Database, Loader2, RefreshCw, Server, ShieldCheck, Wifi, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { ProbeResult, SourceInfo, SourceTool } from "@/lib/source";
import { useModalDialog } from "@/lib/useModalDialog";
import { cn } from "@/lib/utils";

export function SourceDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const dialogRef = useModalDialog(() => onClose());
  const [probing, setProbing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [probe, setProbe] = useState<{ ok: boolean; message: string } | null>(null);
  const source = useQuery({ queryKey: ["source"], queryFn: () => api<SourceInfo>("/api/source"), retry: false });

  async function connect() {
    setConnecting(true);
    setProbe(null);
    try {
      const { url } = await api<{ url: string }>("/api/source/connect", { method: "POST" });
      window.location.href = url;
    } catch (e) {
      setProbe({ ok: false, message: (e as Error).message });
      setConnecting(false);
    }
  }

  async function disconnect() {
    setDisconnecting(true);
    setProbe(null);
    try {
      await api("/api/source/disconnect", { method: "POST" });
      await queryClient.invalidateQueries({ queryKey: ["source"] });
      await queryClient.invalidateQueries({ queryKey: ["config"] });
      setProbe({ ok: true, message: "Fonte desconectada." });
    } catch (e) {
      setProbe({ ok: false, message: (e as Error).message });
    } finally {
      setDisconnecting(false);
    }
  }

  async function testConnection() {
    setProbing(true);
    setProbe(null);
    try {
      const r = await api<ProbeResult>("/api/source/probe", { method: "POST" });
      setProbe({ ok: true, message: `Conexão OK · ${r.tools} ferramenta(s) de leitura.` });
      await queryClient.invalidateQueries({ queryKey: ["source"] });
    } catch (e) {
      setProbe({ ok: false, message: (e as Error).message });
    } finally {
      setProbing(false);
    }
  }

  const data = source.data;

  return (
    <dialog
      ref={dialogRef}
      className="namadash-dialog"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="flex max-h-[85dvh] w-full flex-col rounded-2xl border border-border bg-card shadow-2xl">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Database className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold">
              Fonte de dados
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">O que está conectado e quais ferramentas podem ser usadas.</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => dialogRef.current?.close()} aria-label="Fechar" autoFocus>
            <X />
          </Button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {source.isLoading && <p className="text-sm text-muted-foreground">Verificando a fonte…</p>}
          {source.error && (
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm text-primary" role="alert">
              {(source.error as Error).message}
            </div>
          )}

          {data && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium">
                  <Server className="size-3.5" /> {data.kind === "simulated" ? "Simulada" : data.name}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
                    data.connected ? "bg-secondary/15 text-secondary" : "bg-primary/10 text-primary",
                  )}
                >
                  {data.connected ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
                  {data.connected ? "conectada" : "sem conexão"}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                  <ShieldCheck className="size-3.5" /> {data.tools.filter((t) => t.readOnly).length} ferramenta(s) de leitura
                </span>
              </div>

              {data.scopes?.length ? (
                <p className="text-xs text-muted-foreground">
                  Escopos: <code className="font-medium text-foreground">{data.scopes.join(" · ")}</code>
                </p>
              ) : null}

              {data.error && (
                <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm text-primary" role="alert">
                  {data.error}
                </div>
              )}

              {data.instructions && (
                <details className="rounded-xl border border-border bg-muted/30 p-3 text-sm">
                  <summary className="cursor-pointer font-medium">Instruções do servidor</summary>
                  <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{data.instructions}</p>
                </details>
              )}

              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Ferramentas descobertas</h3>
                {data.tools.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhuma ferramenta de leitura encontrada.</p>
                ) : (
                  <ul className="divide-y divide-border rounded-xl border border-border">
                    {data.tools.map((tool) => (
                      <ToolRow key={tool.name} tool={tool} />
                    ))}
                  </ul>
                )}
                <p className="text-xs text-muted-foreground">Ferramentas de escrita não são liberadas para a IA.</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {data.auth === "oauth" && !data.connected && (
                  <Button size="sm" onClick={connect} disabled={connecting}>
                    {connecting ? <Loader2 className="animate-spin" /> : <Wifi />}
                    Conectar
                  </Button>
                )}
                {data.auth === "oauth" && data.connected && (
                  <Button variant="outline" size="sm" onClick={disconnect} disabled={disconnecting}>
                    {disconnecting ? <Loader2 className="animate-spin" /> : <WifiOff />}
                    Desconectar
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={testConnection} disabled={probing || !data.connected}>
                  {probing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                  Testar conexão
                </Button>
                {probe && (
                  <span className={cn("inline-flex items-center gap-1.5 text-xs", probe.ok ? "text-secondary" : "text-primary")}>
                    {probe.ok ? <Check className="size-3.5" /> : <WifiOff className="size-3.5" />}
                    {probe.message}
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        <footer className="flex justify-end border-t border-border p-4">
          <Button variant="outline" onClick={() => dialogRef.current?.close()}>
            Fechar
          </Button>
        </footer>
      </div>
    </dialog>
  );
}

function ToolRow({ tool }: { tool: SourceTool }) {
  return (
    <li className="p-3">
      <div className="flex flex-wrap items-center gap-2">
        <code className="text-xs font-semibold text-foreground">{tool.name}</code>
        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", tool.readOnly ? "bg-secondary/15 text-secondary" : "bg-primary/10 text-primary")}>
          {tool.readOnly ? "leitura" : "escrita"}
        </span>
        {tool.queryCapable && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">alimenta dashboards</span>}
      </div>
      {tool.description && <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">{tool.description}</p>}
    </li>
  );
}
