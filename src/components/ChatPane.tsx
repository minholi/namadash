import { useEffect, useRef, useState } from "react";
import { ArrowUp, BarChart3, ChevronRight, Sparkles, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChatMessage, DashboardRef } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = {
  messages: ChatMessage[];
  dashboards: DashboardRef[];
  activeDashboardId: string | null;
  busy: boolean;
  status: string | null;
  canWrite: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  onOpenDashboard: (id: string) => void;
  onDeleteMessage: (message: ChatMessage) => void;
};

/** Messages still being written have temporary ids until the conversation reloads; only saved ones can be deleted. */
const SAVED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const SUGGESTIONS = [
  "Pedidos por mês e por canal neste ano",
  "Qual região vende mais?",
  "Receita contra a meta por região",
];

/** **bold** and line breaks only, as React elements. */
function Text({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <p key={i} className={line ? "" : "h-2"}>
          {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
            part.startsWith("**") && part.endsWith("**") ? <strong key={j}>{part.slice(2, -2)}</strong> : part,
          )}
        </p>
      ))}
    </>
  );
}

export function ChatPane({ messages, dashboards, activeDashboardId, busy, status, canWrite, onSend, onStop, onOpenDashboard, onDeleteMessage }: Props) {
  const [draft, setDraft] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || busy || !canWrite) return;
    setDraft("");
    onSend(text);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain p-3" aria-busy={busy}>
        {messages.length === 0 && (
          <div className="space-y-4 pt-4 text-sm text-muted-foreground">
            <div className="flex items-start gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary/15 text-secondary-strong">
                <Sparkles className="size-3.5" />
              </span>
              <p className="pt-1 leading-relaxed">Pergunte qualquer coisa sobre os dados e eu monto uma dashboard. Dá para continuar a conversa para aprofundar.</p>
            </div>
            {canWrite && (
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider">Sugestões</span>
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => onSend(s)}
                    className="group flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2.5 text-left text-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/60"
                  >
                    {s}
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {messages.map((m, idx) => {
          // The answer being written right now: it carries the "typing" dots and, when there is one, the current step.
          const working = busy && m.role === "assistant" && idx === messages.length - 1;
          const deletable = canWrite && !busy && SAVED_ID.test(m.id);
          const remove = deletable && (
            <button
              type="button"
              onClick={() => onDeleteMessage(m)}
              className="mb-1 shrink-0 rounded-md p-1.5 text-muted-foreground/70 opacity-0 transition hover:bg-muted hover:text-primary focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60"
              title={m.role === "user" ? "Apagar esta mensagem" : "Apagar esta resposta"}
              aria-label={m.role === "user" ? "Apagar esta mensagem" : "Apagar esta resposta"}
            >
              <Trash2 className="size-3.5" />
            </button>
          );
          return (
          <div key={m.id} className={cn("group flex items-end gap-1", m.role === "user" ? "justify-end" : "justify-start")}>
            {m.role === "user" && remove}
            <div className={cn("flex min-w-0 max-w-[88%] flex-col gap-1", m.role === "user" ? "items-end" : "items-start")}>
              <div
                className={cn(
                  "min-w-0 max-w-full px-3.5 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere]",
                  m.role === "user"
                    ? "rounded-2xl rounded-br-md bg-primary text-primary-foreground shadow-sm"
                    : "rounded-2xl rounded-bl-md border border-border/70 bg-card shadow-sm",
                )}
              >
                {m.content ? <Text text={m.content} /> : !working && <span className="text-muted-foreground">…</span>}
                {working && !m.content && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <TypingDots />
                  </div>
                )}
                {m.role === "assistant" &&
                  dashboards
                    .filter((d) => d.messageId === m.id)
                    .map((d) => (
                      <button
                        key={d.id}
                        onClick={() => onOpenDashboard(d.id)}
                        title={d.title}
                        className={cn(
                          "mt-2.5 flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors hover:bg-muted",
                          d.id === activeDashboardId ? "border-secondary/60 bg-secondary/10 text-secondary-strong" : "border-border text-foreground",
                        )}
                      >
                        <BarChart3 className="size-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{d.title}</span>
                        <ChevronRight className="size-3.5 shrink-0 opacity-60" />
                      </button>
                    ))}
              </div>
              {working && status && (
                <p className="px-1 text-xs text-muted-foreground">{status}</p>
              )}
            </div>
            {m.role === "assistant" && remove}
          </div>
          );
        })}
        <div ref={bottom} />
      </div>
      <form onSubmit={submit} className="chat-composer border-t border-border bg-card p-3">
        {canWrite ? (
          <div className="flex items-end gap-2 rounded-xl border border-border bg-background p-1.5 shadow-sm transition-[border-color,box-shadow] focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) submit(e);
              }}
              rows={2}
              placeholder="O que você quer ver nos dados?"
              aria-label="Mensagem"
              className="max-h-40 min-h-[2.75rem] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
            />
            {busy ? (
              <Button type="button" size="icon" variant="outline" className="size-9 rounded-lg" onClick={onStop} aria-label="Parar geração" title="Parar geração">
                <Square />
              </Button>
            ) : (
              <Button type="submit" size="icon" className="size-9 rounded-lg" disabled={!draft.trim()} aria-label="Enviar" title="Enviar (Enter)">
                <ArrowUp />
              </Button>
            )}
          </div>
        ) : (
          <p className="text-center text-sm text-muted-foreground">Você pode ler esta conversa, mas só quem tem permissão de edição conversa com a IA.</p>
        )}
      </form>
    </div>
  );
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1" aria-label="Pensando">
      {[0, 150, 300].map((d) => (
        <span key={d} className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60" style={{ animationDelay: `${d}ms` }} />
      ))}
    </span>
  );
}
