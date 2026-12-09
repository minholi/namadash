import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useModalDialog } from "@/lib/useModalDialog";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Botão vermelho e ícone de alerta, para ações que apagam algo. */
  danger?: boolean;
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

/**
 * A janela de confirmação do app, em um `<dialog>` nativo.
 *
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (!(await confirm({ title: "Apagar?", danger: true }))) return;
 */
export function useConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        // Um segundo pedido não pode deixar o primeiro promise órfão.
        pendingRef.current?.resolve(false);
        const next = { ...options, resolve };
        pendingRef.current = next;
        setPending(next);
      }),
    [],
  );
  const close = useCallback((ok: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    current?.resolve(ok);
    setPending(null);
  }, []);
  // Fecha uma confirmação pendente quando a identidade muda: o diálogo não pode
  // continuar mostrando títulos da conta anterior.
  const reset = useCallback(() => close(false), [close]);
  const dialog = pending ? <ConfirmDialog {...pending} onClose={close} /> : null;
  return [confirm, dialog, reset] as const;
}

function ConfirmDialog({
  title,
  message,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  danger,
  onClose,
}: ConfirmOptions & { onClose: (ok: boolean) => void }) {
  const titleId = useId();
  const dialogRef = useModalDialog((value) => onClose(value === "confirm"));

  return (
    <dialog
      ref={dialogRef}
      className="namadash-dialog namadash-dialog-sm"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div className="w-full rounded-2xl border border-border bg-card p-5 shadow-2xl">
        <form method="dialog">
          <div className="flex items-start gap-3">
            {danger && (
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <AlertTriangle className="size-4" />
              </span>
            )}
            <div className="min-w-0 space-y-1.5 pt-0.5">
              <h2 id={titleId} className="text-base font-semibold leading-snug text-foreground">
                {title}
              </h2>
              {message && <div className="text-sm leading-relaxed text-muted-foreground">{message}</div>}
            </div>
          </div>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button value="cancel" variant="outline" autoFocus>
              {cancelLabel}
            </Button>
            <Button value="confirm" className={cn(!danger && "bg-secondary hover:bg-secondary/90")}>
              {confirmLabel}
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
