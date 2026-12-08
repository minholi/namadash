import { useState } from "react";
import { KeyRound, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useModalDialog } from "@/lib/useModalDialog";

export function PasswordDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (message: string) => void }) {
  const dialogRef = useModalDialog(onClose);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      onSaved("Senha alterada. A sessão atual continua ativa.");
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="namadash-dialog namadash-dialog-sm" aria-labelledby="password-title" {...({ closedby: "any" } as Record<string, string>)}>
      <form onSubmit={submit} className="rounded-2xl border border-border bg-card shadow-2xl">
        <header className="flex items-start gap-3 border-b border-border p-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <KeyRound className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="password-title" className="text-base font-semibold">
              Trocar senha
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Confirme a senha atual para definir uma nova.</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={() => dialogRef.current?.close()} aria-label="Fechar">
            <X />
          </Button>
        </header>
        <div className="space-y-3 p-5">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Senha atual</span>
            <input
              className="field"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
              autoFocus
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Nova senha</span>
            <input
              className="field"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
              placeholder="Pelo menos 8 caracteres"
            />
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
            {saving ? <Loader2 className="animate-spin" /> : <KeyRound />}
            Salvar senha
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
