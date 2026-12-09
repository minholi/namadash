import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Link2, Loader2, Share2, Trash2, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { ShareSummary } from "@/lib/types";
import { useModalDialog } from "@/lib/useModalDialog";

type PublicLink = { url: string; expiresAt: string | null; createdAt: string };
type State = { public: PublicLink | null; users: ShareSummary[] };

export function DashboardShareDialog({ dashboardId, title, onClose }: { dashboardId: string; title: string; onClose: () => void }) {
  const dialogRef = useModalDialog(onClose);
  const state = useQuery({
    queryKey: ["dashboard-share", dashboardId],
    queryFn: () => api<State>(`/api/dashboards/${dashboardId}/share`),
    retry: false,
  });
  const [publicLink, setPublicLink] = useState<PublicLink | null | undefined>(undefined);
  const [users, setUsers] = useState<ShareSummary[] | null>(null);
  const [expiresInDays, setExpiresInDays] = useState<"7" | "30" | "90" | "never">("30");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<null | "public" | "revoke" | "user">(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const link = state.error ? null : publicLink === undefined ? state.data?.public ?? null : publicLink;
  const people = state.error && users === null ? [] : users ?? state.data?.users ?? [];
  const dashboardUrl = `${window.location.origin}/d/${dashboardId}`;

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Não foi possível copiar automaticamente. Selecione o link e copie manualmente.");
    }
  }

  async function createPublic() {
    setBusy("public");
    setError(null);
    try {
      const days = expiresInDays === "never" ? null : Number(expiresInDays);
      const next = await api<PublicLink>(`/api/dashboards/${dashboardId}/share/public`, {
        method: "POST",
        body: JSON.stringify({ expiresInDays: days }),
      });
      setPublicLink(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function revokePublic() {
    setBusy("revoke");
    setError(null);
    try {
      await api(`/api/dashboards/${dashboardId}/share/public`, { method: "DELETE" });
      setPublicLink(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function addPerson(e: React.FormEvent) {
    e.preventDefault();
    setBusy("user");
    setError(null);
    try {
      const next = await api<ShareSummary[]>(`/api/dashboards/${dashboardId}/share/users`, {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setUsers(next);
      setEmail("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function removePerson(userId: string) {
    setError(null);
    try {
      const next = await api<ShareSummary[]>(`/api/dashboards/${dashboardId}/share/users/${userId}`, { method: "DELETE" });
      setUsers(next);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <dialog ref={dialogRef} className="namadash-dialog" aria-labelledby="dashboard-share-title" {...({ closedby: "any" } as Record<string, string>)}>
      <div className="flex max-h-[85dvh] w-full flex-col rounded-2xl border border-border bg-card shadow-2xl">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Share2 className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="dashboard-share-title" className="text-base font-semibold">
              Compartilhar dashboard
            </h2>
            <p className="mt-0.5 truncate text-sm text-muted-foreground">{title}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => dialogRef.current?.close()} aria-label="Fechar">
            <X />
          </Button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <section className="space-y-3" aria-labelledby="public-link-title">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <h3 id="public-link-title" className="flex items-center gap-1.5 text-sm font-semibold">
                  <Link2 className="size-4 text-primary" /> Link público
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Quem tiver o link vê a dashboard em modo leitura, sem chat. A atualização segue a configuração da dashboard.
                </p>
              </div>
              <label className="w-full space-y-1 text-xs sm:w-32">
                <span className="font-medium">Expiração</span>
                <select className="field h-8 w-32 text-xs" value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value as typeof expiresInDays)}>
                  <option value="7">7 dias</option>
                  <option value="30">30 dias</option>
                  <option value="90">90 dias</option>
                  <option value="never">Nunca</option>
                </select>
              </label>
            </div>

            {link ? (
              <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input className="field h-8 min-w-48 flex-1 text-xs" readOnly value={link.url} aria-label="Link público da dashboard" onFocus={(e) => e.currentTarget.select()} />
                  <Button type="button" size="sm" variant="outline" onClick={() => void copy(link.url, "public")}>
                    <Copy />
                    {copied === "public" ? "Copiado" : "Copiar"}
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{link.expiresAt ? `Expira em ${new Date(link.expiresAt).toLocaleDateString("pt-BR")}` : "Sem expiração"}</span>
                  <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => void createPublic()} disabled={busy !== null}>
                    {busy === "public" ? <Loader2 className="animate-spin" /> : null}
                    Gerar novo link
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="text-primary" onClick={() => void revokePublic()} disabled={busy !== null}>
                    {busy === "revoke" ? <Loader2 className="animate-spin" /> : <Trash2 />}
                    Revogar
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" size="sm" onClick={() => void createPublic()} disabled={busy !== null || state.isLoading}>
                {busy === "public" ? <Loader2 className="animate-spin" /> : <Link2 />}
                Gerar link público
              </Button>
            )}
          </section>

          <section className="space-y-3 border-t border-border pt-5" aria-labelledby="people-share-title">
            <div>
              <h3 id="people-share-title" className="flex items-center gap-1.5 text-sm font-semibold">
                <Users className="size-4 text-primary" /> Pessoas com acesso
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                A pessoa precisa entrar com a conta dela e abrir o link direto. Ela vê só esta dashboard, sem o chat.
              </p>
            </div>

            <form onSubmit={addPerson} className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-muted/20 p-3">
              <label className="min-w-48 flex-1 space-y-1 text-sm">
                <span className="font-medium">E-mail da conta</span>
                <input className="field h-9" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="pessoa@empresa.com" />
              </label>
              <Button type="submit" size="sm" className="h-9" disabled={busy !== null}>
                {busy === "user" ? <Loader2 className="animate-spin" /> : <Users />}
                Dar acesso
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="min-w-0 flex-1 truncate">Link para quem já tem acesso: {dashboardUrl}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void copy(dashboardUrl, "people")}>
                <Copy />
                {copied === "people" ? "Copiado" : "Copiar link"}
              </Button>
            </div>

            {state.isLoading && <p className="text-sm text-muted-foreground">Carregando acessos…</p>}
            {state.error && <p className="text-sm text-primary">{(state.error as Error).message}</p>}
            {people.length === 0 ? (
              <p className="text-sm text-muted-foreground">Ninguém além do dono tem acesso por enquanto.</p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {people.map((person) => (
                  <li key={person.user.id} className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{person.user.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{person.user.email}</p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-primary"
                      onClick={() => void removePerson(person.user.id)}
                      title="Remover acesso"
                      aria-label={`Remover acesso de ${person.user.name}`}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {error && (
            <p className="rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-sm text-primary" role="alert">
              {error}
            </p>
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
