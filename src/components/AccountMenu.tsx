import { useEffect, useRef, useState } from "react";
import { KeyRound, LogOut, Monitor, Moon, ScrollText, Settings, Share2, Sun, UserRound, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { Button, buttonVariants } from "@/components/ui/button";
import type { AuthUser } from "@/lib/types";
import type { Theme, ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Props = {
  user: AuthUser;
  theme: Theme;
  preference: ThemePreference;
  themeLabel: string;
  onTheme: () => void;
  onPassword: () => void;
  onLogout: () => void;
  onNavigate: () => void;
};

export function AccountMenu({ user, theme, preference, themeLabel, onTheme, onPassword, onLogout, onNavigate }: Props) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const navigate = (action: () => void) => {
    setOpen(false);
    action();
  };

  const ThemeIcon = preference === "system" ? Monitor : theme === "dark" ? Moon : Sun;

  return (
    <div ref={container} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="account-menu"
        className="flex w-full items-center gap-2 rounded-xl border border-border/70 bg-card px-2.5 py-2 text-left shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <UserRound className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium text-foreground">{user.name}</span>
          <span className="block truncate text-[10px] text-muted-foreground" title={user.email}>
            {user.email}
          </span>
        </span>
        <Settings
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            open && "rotate-45 text-primary",
          )}
        />
        <span className="sr-only">Abrir menu da conta</span>
      </button>

      {open && (
        <div
          id="account-menu"
          className="absolute bottom-full left-0 right-0 z-40 mb-2 max-h-[60dvh] overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-xl"
        >
          <Link
            to="/compartilhados"
            className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "w-full justify-start")}
            onClick={() => navigate(onNavigate)}
          >
            <Share2 />
            Compartilhados comigo
          </Link>
          {user.role === "admin" && (
            <>
              <Link
                to="/usuarios"
                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "w-full justify-start")}
                onClick={() => navigate(onNavigate)}
              >
                <Users />
                Gerenciar usuários
              </Link>
              <Link
                to="/auditoria"
                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "w-full justify-start")}
                onClick={() => navigate(onNavigate)}
              >
                <ScrollText />
                Auditoria
              </Link>
            </>
          )}
          <div className="my-1 border-t border-border" />
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => navigate(onPassword)}>
            <KeyRound />
            Trocar senha
          </Button>
          <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => navigate(onTheme)} title={themeLabel}>
            <ThemeIcon />
            {themeLabel}
          </Button>
          <Button variant="ghost" size="sm" className="w-full justify-start text-primary" onClick={() => navigate(onLogout)}>
            <LogOut />
            Sair
          </Button>
        </div>
      )}
    </div>
  );
}
