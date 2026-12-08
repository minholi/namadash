import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Check,
  Database,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { ProbeResult, SourceInfo, SourceSummary, SourceAuth } from "@/lib/source";
import { useModalDialog } from "@/lib/useModalDialog";
import { cn } from "@/lib/utils";

// Gestão das fontes de dados. Sem login na v1: a tela avisa que segredos são locais.

const authLabel: Record<SourceAuth, string> = { none: "Sem autenticação", bearer: "Token Bearer", oauth: "OAuth" };

export function SourcesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState<SourceSummary | "new" | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const sources = useQuery({ queryKey: ["sources"], queryFn: () => api<SourceSummary[]>("/api/sources") });
  const items = sources.data ?? [];

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["sources"] });

  async function newConversation(sourceId: string) {
    setBusy(`new:${sourceId}`);
    try {
      const { id } = await api<{ id: string }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({ sourceId }),
      });
      localStorage.setItem("namadash:fonte", sourceId);
      navigate(`/c/${id}`);
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function probe(source: SourceSummary) {
    setBusy(`probe:${source.id}`);
    setNotice(null);
    try {
      const r = await api<ProbeResult>(`/api/sources/${source.id}/probe`, { method: "POST" });
      setNotice({ ok: true, text: `${source.name}: conexão OK, ${r.tools} ferramenta(s) de leitura.` });
      await invalidate();
    } catch (e) {
      setNotice({ ok: false, text: `${source.name}: ${(e as Error).message}` });
    } finally {
      setBusy(null);
    }
  }

  async function connect(source: SourceSummary) {
    setBusy(`connect:${source.id}`);
    setNotice(null);
    try {
      const { url } = await api<{ url: string }>(`/api/sources/${source.id}/connect`, { method: "POST" });
      window.location.href = url;
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
      setBusy(null);
    }
  }

  async function disconnect(source: SourceSummary) {
    setBusy(`disconnect:${source.id}`);
    try {
      await api(`/api/sources/${source.id}/disconnect`, { method: "POST" });
      await invalidate();
      setNotice({ ok: true, text: `${source.name} desconectada.` });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function toggle(source: SourceSummary) {
    setBusy(`toggle:${source.id}`);
    try {
      await api(`/api/sources/${source.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !source.enabled }) });
      await invalidate();
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function remove(source: SourceSummary) {
    const ok = await confirm({
      title: "Excluir esta fonte?",
      message: (
        <>
          <strong className="font-medium text-foreground">{source.name}</strong> será removida junto com os tokens de acesso. Se houver conversas ou
          dashboards usando a fonte, a exclusão é recusada — desative em vez disso.
        </>
      ),
      confirmLabel: "Excluir fonte",
      danger: true,
    });
    if (!ok) return;
    setBusy(`delete:${source.id}`);
    try {
      await api(`/api/sources/${source.id}`, { method: "DELETE" });
      await invalidate();
      setNotice({ ok: true, text: `${source.name} excluída.` });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex min-h-14 items-center gap-2 border-b border-border bg-card px-3 sm:gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate("/")} aria-label="Voltar para as conversas" title="Voltar para as conversas">
          <ArrowLeft />
        </Button>
        <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <Database className="size-4" />
          </span>
          Fontes de dados
        </h1>
        <Button className="ml-auto" size="sm" onClick={() => setEditing("new")}>
          <Plus />
          Adicionar fonte
        </Button>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 p-4 sm:p-6">
        <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm text-primary" role="note">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          <p>
            A gestão de fontes é restrita a administradores. Os tokens são criptografados no banco e nunca voltam para o navegador.
          </p>
        </div>

        {notice && (
          <div
            className={cn(
              "flex items-center justify-between gap-2 rounded-xl border p-3 text-sm",
              notice.ok ? "border-secondary/25 bg-secondary/10 text-secondary-strong" : "border-primary/25 bg-primary/5 text-primary",
            )}
            role="status"
          >
            <span className="flex items-center gap-1.5">
              {notice.ok ? <Check className="size-4" /> : <WifiOff className="size-4" />}
              {notice.text}
            </span>
            <button className="text-muted-foreground hover:underline" onClick={() => setNotice(null)}>
              Fechar
            </button>
          </div>
        )}

        {sources.isLoading && <p className="text-sm text-muted-foreground">Carregando fontes…</p>}
        {sources.error && <p className="text-sm text-primary">{(sources.error as Error).message}</p>}

        <div className="grid gap-3">
          {items.map((source) => {
            const working = busy?.endsWith(`:${source.id}`) ?? false;
            return (
              <article key={source.id} className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-sm">
                <div className="flex flex-wrap items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Database className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold">{source.name}</h2>
                      {source.isDefault && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">padrão</span>}
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                        {source.kind === "simulated" ? "simulada" : source.profile}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                          source.connected ? "bg-secondary/15 text-secondary-strong" : "bg-primary/10 text-primary",
                        )}
                      >
                        {source.connected ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
                        {source.enabled ? (source.connected ? "conectada" : "sem conexão") : "desativada"}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-muted-foreground">{source.url ?? "Fonte embutida, sem servidor externo."}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {authLabel[source.auth]}
                      {source.scopes.length ? ` · ${source.scopes.join(" · ")}` : ""}
                    </p>
                    {source.error && <p className="mt-1 text-xs text-primary">{source.error}</p>}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                    {source.enabled && (
                      <Button size="sm" variant="outline" onClick={() => newConversation(source.id)} disabled={working}>
                        {busy === `new:${source.id}` ? <Loader2 className="animate-spin" /> : <BarChart3 />}
                        Usar
                      </Button>
                    )}
                    <Link
                      to={`/fontes/${source.id}/dicionarios`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium hover:bg-muted"
                      title="Dicionários de dados desta fonte"
                    >
                      <BookOpen className="size-4" />
                      Dicionários
                    </Link>
                    {source.auth === "oauth" && source.enabled && (
                      <Button
                        size="sm"
                        variant={source.connected ? "outline" : "default"}
                        onClick={() => (source.connected ? disconnect(source) : connect(source))}
                        disabled={working}
                      >
                        {working ? <Loader2 className="animate-spin" /> : source.connected ? <WifiOff /> : <Wifi />}
                        {source.connected ? "Desconectar" : "Conectar"}
                      </Button>
                    )}
                    {source.kind !== "simulated" && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setExpanded(expanded === source.id ? null : source.id)}>
                          {expanded === source.id ? "Ocultar" : "Ferramentas"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => probe(source)} disabled={working || !source.enabled}>
                          {busy === `probe:${source.id}` ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                          Testar
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(source)} disabled={working}>
                          <Pencil />
                          Editar
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => toggle(source)} disabled={working}>
                          {source.enabled ? "Desativar" : "Ativar"}
                        </Button>
                        <Button size="sm" variant="ghost" className="text-primary" onClick={() => remove(source)} disabled={working}>
                          <Trash2 />
                          Excluir
                        </Button>
                      </>
                    )}
                </div>
                {expanded === source.id && <SourceTools id={source.id} />}
              </article>
            );
          })}
        </div>

        <p className="text-xs text-muted-foreground">
          Cada conversa usa uma fonte. Para trocar de fonte, crie uma nova conversa na fonte desejada. As dashboards guardam a fonte de onde vieram os
          números.
        </p>
      </main>

      {editing && <SourceForm source={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={invalidate} />}
      {confirmDialog}
    </div>
  );
}

function SourceTools({ id }: { id: string }) {
  const info = useQuery({ queryKey: ["source", id], queryFn: () => api<SourceInfo>(`/api/sources/${id}`), retry: false });
  if (info.isLoading) return <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">Lendo ferramentas…</p>;
  if (info.error) return <p className="mt-3 border-t border-border pt-3 text-xs text-primary">{(info.error as Error).message}</p>;
  const data = info.data!;
  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      {data.instructions && (
        <details className="rounded-lg bg-muted/40 p-2 text-xs">
          <summary className="cursor-pointer font-medium">Instruções do servidor</summary>
          <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{data.instructions}</p>
        </details>
      )}
      {data.tools.length === 0 ? (
        <p className="text-xs text-muted-foreground">{data.error ?? "Nenhuma ferramenta de leitura encontrada."}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {data.tools.map((tool) => (
            <li key={tool.name} className="p-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <code className="text-xs font-semibold">{tool.name}</code>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                    tool.readOnly ? "bg-secondary/15 text-secondary-strong" : "bg-primary/10 text-primary",
                  )}
                >
                  {tool.readOnly ? "leitura" : "escrita"}
                </span>
                {tool.queryCapable && <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">dashboards</span>}
              </div>
              <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{tool.description}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">Ferramentas de escrita não são liberadas para a IA.</p>
    </div>
  );
}

type FormState = {
  name: string;
  url: string;
  profile: "metabase" | "auto";
  auth: SourceAuth;
  token: string;
  headers: string;
  scopes: string;
  enabled: boolean;
};

function SourceForm({ source, onClose, onSaved }: { source: SourceSummary | null; onClose: () => void; onSaved: () => void }) {
  const dialogRef = useModalDialog(onClose);
  const [form, setForm] = useState<FormState>({
    name: source?.name ?? "",
    url: source?.url ?? "",
    profile: source?.profile === "metabase" ? "metabase" : "auto",
    auth: source?.auth ?? "none",
    token: "",
    headers: "",
    scopes: source?.scopes.join(" ") ?? "",
    enabled: source?.enabled ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        url: form.url.trim(),
        profile: form.profile,
        auth: form.auth,
        scopes: form.scopes.trim() || undefined,
        enabled: form.enabled,
      };
      if (form.token.trim()) body.token = form.token.trim();
      if (form.headers.trim()) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(form.headers);
        } catch {
          throw new Error("Os headers precisam ser um JSON válido.");
        }
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Os headers precisam ser um objeto JSON.");
        body.headers = parsed;
      }
      if (source && form.auth === "none") body.clearSecret = true;
      return source
        ? api<SourceSummary>(`/api/sources/${source.id}`, { method: "PATCH", body: JSON.stringify(body) })
        : api<SourceSummary>("/api/sources", { method: "POST", body: JSON.stringify(body) });
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError((e as Error).message),
    onSettled: () => setSaving(false),
  });

  return (
    <dialog ref={dialogRef} className="namadash-dialog" aria-labelledby="source-form-title" {...({ closedby: "any" } as Record<string, string>)}>
      <form
        className="flex max-h-[85dvh] w-full flex-col rounded-2xl border border-border bg-card shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setSaving(true);
          save.mutate();
        }}
      >
        <header className="flex items-start gap-3 border-b border-border p-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Database className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="source-form-title" className="text-base font-semibold">
              {source ? "Editar fonte" : "Adicionar fonte"}
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">A IA só recebe as ferramentas de leitura descobertas nesta fonte.</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={() => dialogRef.current?.close()} aria-label="Fechar">
            <X />
          </Button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          <Field label="Nome">
            <input className="field" value={form.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} placeholder="Metabase da equipe" />
          </Field>
          <Field label="URL do servidor MCP">
            <input
              className="field"
              type="url"
              value={form.url}
              onChange={(e) => set("url", e.target.value)}
              required
              placeholder="https://metabase.exemplo.com/api/metabase-mcp"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Perfil">
              <select className="field" value={form.profile} onChange={(e) => set("profile", e.target.value as FormState["profile"])}>
                <option value="metabase">Metabase</option>
                <option value="auto">Genérico</option>
              </select>
            </Field>
            <Field label="Autenticação">
              <select className="field" value={form.auth} onChange={(e) => set("auth", e.target.value as SourceAuth)}>
                <option value="none">Sem autenticação</option>
                <option value="bearer">Token Bearer</option>
                <option value="oauth">OAuth</option>
              </select>
            </Field>
          </div>
          {form.auth === "bearer" && (
            <Field label={source ? "Novo token (deixe em branco para manter)" : "Token"}>
              <input
                className="field"
                type="password"
                autoComplete="off"
                value={form.token}
                onChange={(e) => set("token", e.target.value)}
                required={!source}
              />
            </Field>
          )}
          <Field label="Headers adicionais (JSON, opcional)">
            <textarea
              className="field min-h-20 resize-y font-mono text-xs"
              value={form.headers}
              onChange={(e) => set("headers", e.target.value)}
              placeholder={'{"X-Api-Key":"..."}'}
            />
          </Field>
          <Field label="Escopos OAuth (opcional)">
            <input
              className="field"
              value={form.scopes}
              onChange={(e) => set("scopes", e.target.value)}
              placeholder="agent:content:read agent:query:run agent:sql:run"
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} />
            Fonte ativa
          </label>
          {error && (
            <p className="rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-sm text-primary" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-border p-4">
          <Button type="button" variant="outline" onClick={() => dialogRef.current?.close()}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            {source ? "Salvar" : "Adicionar"}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}
