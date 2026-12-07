import { useEffect, useRef } from "react";

/**
 * Abre um `<dialog>` nativo como modal e entrega o `returnValue` ao fechar.
 *
 * O navegador cuida de foco, top layer, Esc e gesto de voltar. Para navegadores sem `closedby`,
 * um clique no backdrop também fecha — sem `role="dialog"`, `aria-modal` ou focus trap manual.
 */
export function useModalDialog(onClose: (returnValue: string) => void) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();

    const handleClose = () => {
      const value = dialog.returnValue;
      dialog.returnValue = "";
      onCloseRef.current(value);
    };
    dialog.addEventListener("close", handleClose);

    let removeFallback: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const onBackdropClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
        if (!inside) dialog.close();
      };
      dialog.addEventListener("click", onBackdropClick);
      removeFallback = () => dialog.removeEventListener("click", onBackdropClick);
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      removeFallback?.();
    };
  }, []);

  return dialogRef;
}
