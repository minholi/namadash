import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Plus, ShieldCheck, UserPlus, Users, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { UserSummary } from "@/lib/types";
import { useModalDialog } from "@/lib/useModalDialog";
import { cn } from "@/lib/utils";

export function UsersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<UserSummary | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<UserSummary[]>("/api/users"), retry: false });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["users"] });

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex min-h-14 flex-wrap items-center gap-2 border-b border-border bg-card px-3 sm:gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate("/")} aria-label="Voltar para as conversas" title="Voltar para as conversas">
          <ArrowLeft />
        </Button>
        <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <Users className="size-4" />
          </span>
          Usuários
        </h1>
        <Button className="ml-auto" size="sm" onClick={() => setCreating(true)}>
          <UserPlus />
          Novo usuário
        </Button>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-4 p-4 sm:p-6">
        <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm text-primary" role="note">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          <p>
            Contas criadas aqui recebem uma senha temporária definida por você. Não há envio de e-mail; entregue a senha à pessoa por um canal seguro. Ela
            pode trocá-la depois em <strong>Trocar senha</strong>.
          </p>
        </div>

        {notice && (
          <div
            className={cn(
              "flex items-center justify-between gap-2 rounded-xl border p-3 text-sm",
              notice.ok ? "border-secondary/25 bg-secondary/10 text-secondary" : "border-primary/25 bg-primary/5 text-primary",
            )}
            role="status"
          >
            <span>{notice.text}</span>
            <button className="text-muted-foreground hover:underline" onClick={() => setNotice(null)}>
              Fechar
            </button>
          </div>
        )}

        {users.isLoading && <p className="text-sm text-muted-foreground">Carregando usuários…</p>}
        {users.error && <p className="text-sm text-primary">{(users.error as Error).message}</p>}
        {users.data && (
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-2.5 text-left font-medium">Pessoa</th>
                  <th className="hidden px-4 py-2.5 text-left font-medium sm:table-cell">Papel</th>
                  <th className="hidden px-4 py-2.5 text-left font-medium md:table-cell">Criada em</th>
                  <th className="px-4 py-2.5 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody>
                {users.data.map((user) => (
                  <tr key={user.id} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium">{user.name}</div>
                      <div className="text-xs text-muted-foreground">{user.email}</div>
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                          user.role === "admin" ? "bg-primary/10 text-primary" : "bg-secondary/15 text-secondary",
                        )}
                      >
                        {user.role === "admin" ? "administrador" : "membro"}
                      </span>
                    </td>
                    <td className="hidden px-4 py-3 text-xs text-muted-foreground md:table-cell">
                      {new Date(user.createdAt).toLocaleDateString("pt-BR")}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="ghost" onClick={() => setResetting(user)}>
                        Redefinir senha
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Compartilhamento de conversas e tokens MCP por pessoa ainda não existem nesta versão. Membros podem usar as fontes e criar as próprias conversas.
        </p>
      </main>

      {creating && (
        <CreateUserDialog
          onClose={() => setCreating(false)}
          onSaved={(text) => {
            setNotice({ ok: true, text });
            void refresh();
          }}
        />
      )}
      {resetting && (
        <ResetPasswordDialog
          user={resetting}
          onClose={() => setResetting(null)}
          onSaved={(text) => {
            setNotice({ ok: true, text });
            setResetting(null);
          }}
        />
      )}
    </div>
  );
}

function CreateUserDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (message: string) => void }) {
  const dialogRef = useModalDialog(onClose);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api("/api/users", { method: "POST", body: JSON.stringify({ name, email, password, role }) }),
    onSuccess: () => {
      onSaved(`Conta de ${name} criada. Entregue a senha temporária por um canal seguro.`);
      onClose();
    },
    onError: (e) => setError((e as Error).message),
  });

  return (
    <dialog ref={dialogRef} className="namadash-dialog" aria-labelledby="new-user-title" {...({ closedby: "any" } as Record<string, string>)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          save.mutate();
        }}
        className="rounded-2xl border border-border bg-card shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b border-border p-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <UserPlus className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="new-user-title" className="text-base font-semibold">
              Novo usuário
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">A pessoa entra com o e-mail e a senha temporária definidos aqui.</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={() => dialogRef.current?.close()} aria-label="Fechar">
            <X />
          </Button>
        </header>
        <div className="space-y-3 p-5">
          <Field label="Nome">
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoFocus />
          </Field>
          <Field label="E-mail">
            <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} />
          </Field>
          <Field label="Senha temporária">
            <input
              className="field"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              maxLength={200}
              autoComplete="new-password"
              placeholder="Pelo menos 8 caracteres"
            />
          </Field>
          <Field label="Papel">
            <select className="field" value={role} onChange={(e) => setRole(e.target.value as "member" | "admin")}>
              <option value="member">Membro — usa as fontes e conversa</option>
              <option value="admin">Administrador — também gerencia fontes e usuários</option>
            </select>
          </Field>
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
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
            Criar usuário
          </Button>
        </footer>
      </form>
    </dialog>
  );
}

function ResetPasswordDialog({ user, onClose, onSaved }: { user: UserSummary; onClose: () => void; onSaved: (message: string) => void }) {
  const dialogRef = useModalDialog(onClose);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api(`/api/users/${user.id}/password`, { method: "POST", body: JSON.stringify({ password }) }),
    onSuccess: () => {
      onSaved(`Senha de ${user.name} redefinida. As sessões antigas foram encerradas.`);
    },
    onError: (e) => setError((e as Error).message),
  });

  return (
    <dialog ref={dialogRef} className="namadash-dialog namadash-dialog-sm" aria-labelledby="reset-title" {...({ closedby: "any" } as Record<string, string>)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          save.mutate();
        }}
        className="rounded-2xl border border-border bg-card shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b border-border p-5">
          <div className="min-w-0 flex-1">
            <h2 id="reset-title" className="text-base font-semibold">
              Redefinir senha
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {user.name} · {user.email}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={() => dialogRef.current?.close()} aria-label="Fechar">
            <X />
          </Button>
        </header>
        <div className="space-y-3 p-5">
          <Field label="Nova senha temporária">
            <input
              className="field"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              maxLength={200}
              autoComplete="new-password"
              autoFocus
              placeholder="Pelo menos 8 caracteres"
            />
          </Field>
          <p className="text-xs text-muted-foreground">Todas as sessões dessa pessoa serão encerradas.</p>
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
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
            Redefinir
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
