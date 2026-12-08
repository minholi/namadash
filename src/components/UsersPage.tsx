import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, AlertTriangle, ArrowLeft, Link2, Loader2, Plus, ShieldCheck, UserPlus, Users, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { apiClient } from "@/lib/apiClient";
import type { UsageSummary, UserSummary } from "@/lib/types";
import { useModalDialog } from "@/lib/useModalDialog";
import { cn } from "@/lib/utils";

export function UsersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [resetting, setResetting] = useState<UserSummary | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<UserSummary[]>("/api/users"), retry: false });
  const usage = useQuery({
    queryKey: ["usage", 7],
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET("/api/admin/usage", { params: { query: { days: 7 } } });
      if (error || !data) throw new Error(error?.error ?? `Não foi possível carregar o uso (${response.status}).`);
      return data;
    },
    retry: false,
  });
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
        <div className="ml-auto flex items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setInviting(true)}>
            <Link2 />
            Convidar
          </Button>
          <Button size="sm" onClick={() => setCreating(true)}>
            <UserPlus />
            Novo usuário
          </Button>
        </div>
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
              notice.ok ? "border-secondary/25 bg-secondary/10 text-secondary-strong" : "border-primary/25 bg-primary/5 text-primary",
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
                          user.role === "admin" ? "bg-primary/10 text-primary" : "bg-secondary/15 text-secondary-strong",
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
        <UsagePanel data={usage.data} loading={usage.isLoading} error={usage.error as Error | null} />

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
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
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

function UsagePanel({ data, loading, error }: { data?: UsageSummary; loading: boolean; error: Error | null }) {
  if (loading && !data) return <p className="text-sm text-muted-foreground">Carregando uso da IA…</p>;
  if (error) return <p className="text-sm text-primary">{error.message}</p>;
  if (!data) return null;

  const used = data.today.tokens;
  const limit = data.budget.limit;
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : null;
  const maxTokens = Math.max(1, ...data.days.map((day) => day.tokens));

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-sm" aria-labelledby="usage-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="usage-title" className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <Activity className="size-4 text-primary" />
          Uso da IA
        </h2>
        <span className="ml-auto text-xs text-muted-foreground">
          {limit > 0 ? `${used.toLocaleString("pt-BR")} de ${limit.toLocaleString("pt-BR")} tokens hoje` : "Sem teto diário configurado"}
        </span>
      </div>

      {data.budget.exceeded && (
        <p className="mt-3 flex items-start gap-1.5 rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-xs text-primary" role="alert">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          O teto diário foi atingido; novas mensagens ficam bloqueadas até amanhã ou até o administrador aumentar o limite.
        </p>
      )}

      {pct !== null && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className={cn("h-full rounded-full", data.budget.exceeded ? "bg-primary" : "bg-secondary")} style={{ width: `${pct}%` }} />
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <MiniStat label="Execuções hoje" value={data.today.runs.toLocaleString("pt-BR")} />
        <MiniStat label="Tokens hoje" value={used.toLocaleString("pt-BR")} />
        <MiniStat label="Latência média" value={formatLatency(data.totals.avgLatencyMs)} />
        <MiniStat label="Erros (7 dias)" value={data.totals.errors.toLocaleString("pt-BR")} />
      </div>

      <div className="mt-4">
        <div className="flex items-end gap-1.5" aria-label="Tokens por dia nos últimos 7 dias" role="img">
          {data.days.map((day) => (
            <div
              key={day.date}
              title={`${formatDay(day.date)}: ${day.tokens.toLocaleString("pt-BR")} tokens · ${day.runs} execuções`}
              className="min-h-1 flex-1 rounded-t bg-primary/65 transition-[height] duration-300 motion-reduce:transition-none"
              style={{ height: `${Math.max(3, Math.round((day.tokens / maxTokens) * 84))}px` }}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
          <span>{formatDay(data.days[0]?.date)}</span>
          <span>Hoje</span>
        </div>
      </div>

      <div className="mt-4">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Conversas que mais consumiram</p>
        {data.topConversations.length ? (
          <ul className="mt-1.5 divide-y divide-border/60 text-sm">
            {data.topConversations.map((item) => (
              <li key={item.conversationId ?? "none"} className="flex items-center gap-3 py-1.5">
                <span className="min-w-0 flex-1 truncate">{item.title ?? "(sem conversa)"}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {item.runs.toLocaleString("pt-BR")} exec. · {item.tokens.toLocaleString("pt-BR")} tokens
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-sm text-muted-foreground">Nenhuma execução registrada neste período.</p>
        )}
      </div>
    </section>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/30 p-2.5">
      <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums tracking-tight">{value}</p>
    </div>
  );
}

function formatLatency(value: number | null): string {
  if (value === null) return "—";
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s`;
}

function formatDay(value: string | undefined): string {
  if (!value) return "—";
  return new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useModalDialog(onClose);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "admin">("member");
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ url: string; email: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const create = useMutation({
    mutationFn: () =>
      api<{ url: string; email: string; expiresAt: string }>("/api/invites", {
        method: "POST",
        body: JSON.stringify({ email, role }),
      }),
    onSuccess: (data) => setInvite(data),
    onError: (e) => setError((e as Error).message),
  });

  async function copy() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Não foi possível copiar automaticamente. Selecione o link e copie manualmente.");
    }
  }

  return (
    <dialog ref={dialogRef} className="namadash-dialog namadash-dialog-sm" aria-labelledby="invite-title" {...({ closedby: "any" } as Record<string, string>)}>
      <div className="rounded-2xl border border-border bg-card shadow-2xl">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary/15 text-secondary-strong">
            <Link2 className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="invite-title" className="text-base font-semibold">
              Convidar pessoa
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Gere um link de uso único. Não enviamos e-mail; entregue o link por um canal seguro.</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={() => dialogRef.current?.close()} aria-label="Fechar">
            <X />
          </Button>
        </header>

        {invite ? (
          <div className="space-y-3 p-5">
            <p className="rounded-lg border border-secondary/25 bg-secondary/10 p-2.5 text-sm text-secondary-strong" role="status">
              Convite para <strong>{invite.email}</strong> criado. Ele expira em {new Date(invite.expiresAt).toLocaleDateString("pt-BR")}.
            </p>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Link do convite</span>
              <input className="field" readOnly value={invite.url} onFocus={(e) => e.currentTarget.select()} />
            </label>
            {error && <p className="text-sm text-primary" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => void copy()}>
                {copied ? "Copiado!" : "Copiar link"}
              </Button>
              <Button type="button" onClick={() => dialogRef.current?.close()}>
                Fechar
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              create.mutate();
            }}
            className="space-y-3 p-5"
          >
            <Field label="E-mail">
              <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} autoFocus />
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
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => dialogRef.current?.close()}>
                Cancelar
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending ? <Loader2 className="animate-spin" /> : <Link2 />}
                Gerar link
              </Button>
            </div>
          </form>
        )}
      </div>
    </dialog>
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
