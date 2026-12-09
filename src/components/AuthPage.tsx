import { useState } from "react";
import { BarChart3, KeyRound, Loader2, LockKeyhole, Mail, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { AuthState, AuthUser } from "@/lib/types";

type Props = {
  state: AuthState;
  onAuthenticated: () => void;
};

export function AuthPage({ state, onAuthenticated }: Props) {
  const setup = !state.hasUsers;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api<{ user: AuthUser }>(setup ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        body: JSON.stringify(setup ? { name, email, password, setupToken: setupToken.trim() || undefined } : { email, password }),
      });
      onAuthenticated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2 text-base font-semibold tracking-tight">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <BarChart3 className="size-4" />
          </span>
          namadash
        </div>
        <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-semibold tracking-tight">{setup ? "Crie a conta de administrador" : "Entrar no namadash"}</h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {setup
              ? "Este é o primeiro acesso. A conta criada aqui administra as fontes, os segredos e os dicionários, e herda as conversas e dashboards que já existem."
              : "Use o e-mail e a senha da sua conta para acessar as conversas e as fontes de dados."}
          </p>

          <div className="mt-5 space-y-3">
            {setup && (
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Nome</span>
                <span className="relative block">
                  <User className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
                  <input
                    className="field pl-9"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    required
                    maxLength={80}
                    autoFocus
                    placeholder="Seu nome"
                  />
                </span>
              </label>
            )}
            <label className="block space-y-1 text-sm">
              <span className="font-medium">E-mail</span>
              <span className="relative block">
                <Mail className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
                <input
                  className="field pl-9"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                  maxLength={200}
                  autoFocus={!setup}
                  placeholder="voce@empresa.com"
                />
              </span>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Senha</span>
              <span className="relative block">
                <LockKeyhole className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
                <input
                  className="field pl-9"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={setup ? "new-password" : "current-password"}
                  required
                  minLength={setup ? 8 : undefined}
                  maxLength={200}
                  placeholder={setup ? "Pelo menos 8 caracteres" : "Sua senha"}
                />
              </span>
            </label>
            {setup && (
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Token de configuração</span>
                <span className="relative block">
                  <KeyRound className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
                  <input
                    className="field pl-9"
                    type="password"
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    autoComplete="off"
                    maxLength={200}
                    placeholder="Só se o servidor exigir (SETUP_TOKEN)"
                  />
                </span>
                <span className="block text-[11px] text-muted-foreground">O administrador do servidor pode ter definido um token para criar a primeira conta.</span>
              </label>
            )}
          </div>

          {error && (
            <p className="mt-3 rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-sm text-primary" role="alert">
              {error}
            </p>
          )}

          <Button type="submit" className="mt-5 w-full" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}
            {setup ? "Criar conta e entrar" : "Entrar"}
          </Button>
          <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground">
            O cookie de sessão é HttpOnly e expira em 7 dias. Não há cadastro público: as próximas contas entram com um convite futuro.
          </p>
        </form>
      </div>
    </main>
  );
}
