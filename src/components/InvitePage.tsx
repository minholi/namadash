import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Loader2, LockKeyhole, Mail, User } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { AuthUser } from "@/lib/types";

type InviteInfo = { email: string; role: "admin" | "member"; expiresAt: string };

export function InvitePage() {
  const { token = "" } = useParams<{ token: string }>();
  const info = useQuery({
    queryKey: ["invite", token],
    queryFn: () => api<InviteInfo>(`/api/invites/${encodeURIComponent(token)}`),
    retry: false,
    enabled: Boolean(token),
  });
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("As senhas não conferem.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api<{ user: AuthUser }>(`/api/invites/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        body: JSON.stringify({ name, password }),
      });
      window.location.assign("/");
    } catch (err) {
      setError((err as Error).message);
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

        {info.isLoading && <p className="text-center text-sm text-muted-foreground">Verificando o convite…</p>}

        {info.error && (
          <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-sm" role="alert">
            <h1 className="text-xl font-semibold tracking-tight">Convite indisponível</h1>
            <p className="mt-2 text-sm text-muted-foreground">{(info.error as Error).message}</p>
            <Link to="/" className="mt-4 inline-block text-sm font-medium text-primary underline underline-offset-2">
              Ir para o login
            </Link>
          </div>
        )}

        {info.data && (
          <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-6 shadow-sm">
            <h1 className="text-xl font-semibold tracking-tight">Criar sua conta</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Convite para <strong>{info.data.email}</strong> como {info.data.role === "admin" ? "administrador" : "membro"}. Defina seu nome e senha para
              entrar.
            </p>

            <div className="mt-5 space-y-3">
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
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Senha</span>
                <span className="relative block">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
                  <input
                    className="field pl-9"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={200}
                    placeholder="Pelo menos 8 caracteres"
                  />
                </span>
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Confirmar senha</span>
                <span className="relative block">
                  <LockKeyhole className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
                  <input
                    className="field pl-9"
                    type="password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={200}
                    placeholder="Repita a senha"
                  />
                </span>
              </label>
            </div>

            {error && (
              <p className="mt-3 rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-sm text-primary" role="alert">
                {error}
              </p>
            )}

            <Button type="submit" className="mt-5 w-full" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Mail />}
              Criar conta e entrar
            </Button>
            <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground">
              Este link é de uso único e expira em {new Date(info.data.expiresAt).toLocaleDateString("pt-BR")}.
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
