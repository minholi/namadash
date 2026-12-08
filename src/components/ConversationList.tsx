import type { ReactNode } from "react";
import { MessageSquare, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ConversationSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  items: ConversationSummary[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  footer?: ReactNode;
};

export function ConversationList({ items, activeId, onOpen, onNew, footer }: Props) {
  return (
    <nav className="flex h-full flex-col gap-3">
      <Button onClick={onNew}>
        <Plus />
        Nova conversa
      </Button>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <h2 className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Conversas</h2>
        {items.length ? (
          <ul className="space-y-0.5">
            {items.map((c) => {
              const active = c.id === activeId;
              return (
                <li key={c.id}>
                  <button
                    onClick={() => onOpen(c.id)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                      active ? "bg-primary/10 text-primary" : "text-foreground hover:bg-muted",
                    )}
                  >
                    <MessageSquare
                      className={cn(
                        "mt-0.5 size-4 shrink-0 transition-colors",
                        active ? "text-primary" : "text-muted-foreground/70 group-hover:text-muted-foreground",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={cn("line-clamp-2 block leading-snug", active && "font-medium")}>{c.title}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                        {c.sourceName}
                        {c.access !== "owner" ? ` · ${c.access === "edit" ? "edição" : "leitura"} · ${c.ownerName}` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-2.5 text-sm text-muted-foreground">Nada por aqui ainda.</p>
        )}
      </div>
      {footer && <div className="border-t border-border pt-3">{footer}</div>}
    </nav>
  );
}
