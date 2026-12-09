import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Share2, Trash2, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { ShareSummary } from "@/lib/types";
import { useModalDialog } from "@/lib/useModalDialog";

export function ShareDialog({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const dialogRef = useModalDialog(onClose);
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState<"view" | "edit">("view");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shares = useQuery({
    queryKey: ["shares", conversationId],
    queryFn: () => api<ShareSummary[]>(`/api/conversations/${conversationId}/shares`),
    retry: false,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["shares", conversationId] });
  const visibleShares = shares.error ? undefined : shares.data;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/conversations/${conversationId}/shares`, {
        method: "POST",
        body: JSON.stringify({ email, permission }),
      });
      setEmail("");
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function change(userId: string, next: "view" | "edit") {
    setError(null);
    try {
      await api(`/api/conversations/${conversationId}/shares/${userId}`, { method: "PATCH", body: JSON.stringify({ permission: next }) });
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(userId: string) {
    setError(null);
    try {
      await api(`/api/conversations/${conversationId}/shares/${userId}`, { method: "DELETE" });
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <dialog ref={dialogRef} className="namadash-dialog" aria-labelledby="share-title" {...({ closedby: "any" } as Record<string, string>)}>
      <div className="flex max-h-[85dvh] w-full flex-col rounded-2xl border border-border bg-card shadow-2xl">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Share2 className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="share-title" className="text-base font-semibold">
              Compartilhar conversa
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Dê acesso de leitura ou edição a outra conta.</p>
          </div>
          <Button variant="ghost" size="icon" onClick={() => dialogRef.current?.close()} aria-label="Fechar">
            <X />
          </Button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <form onSubmit={add} className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-muted/20 p-3">
            <label className="min-w-48 flex-1 space-y-1 text-sm">
              <span className="font-medium">E-mail da conta</span>
              <input
                className="field h-9"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="pessoa@empresa.com"
              />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Permissão</span>
              <select className="field h-9 w-36" value={permission} onChange={(e) => setPermission(e.target.value as "view" | "edit")}>
                <option value="view">Leitura</option>
                <option value="edit">Edição</option>
              </select>
            </label>
            <Button type="submit" size="sm" className="h-9" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Users />}
              Compartilhar
            </Button>
          </form>

          {error && (
            <p className="rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-sm text-primary" role="alert">
              {error}
            </p>
          )}

          {shares.isLoading && <p className="text-sm text-muted-foreground">Carregando acessos…</p>}
          {shares.error && <p className="text-sm text-primary">{(shares.error as Error).message}</p>}
          {visibleShares?.length === 0 && <p className="text-sm text-muted-foreground">Só o dono tem acesso por enquanto.</p>}
          {visibleShares && visibleShares.length > 0 && (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {visibleShares.map((share) => (
                <li key={share.user.id} className="flex flex-wrap items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{share.user.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{share.user.email}</p>
                  </div>
                  <select
                    className="field h-8 w-28 text-xs"
                    value={share.permission}
                    onChange={(e) => void change(share.user.id, e.target.value as "view" | "edit")}
                    aria-label={`Permissão de ${share.user.name}`}
                  >
                    <option value="view">Leitura</option>
                    <option value="edit">Edição</option>
                  </select>
                  <Button variant="ghost" size="icon" className="text-primary" onClick={() => void remove(share.user.id)} title="Remover acesso" aria-label={`Remover acesso de ${share.user.name}`}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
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
