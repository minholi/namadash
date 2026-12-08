import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Database, KeyRound, LayoutGrid, Loader2, LogOut, Maximize2, Menu, MessageSquare, Minimize2, Monitor, Moon, PanelLeft, ScrollText, Share2, Sun, Trash2, Users } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { SurfaceAction } from "@/a2ui/Surface";
import { AuthPage } from "@/components/AuthPage";
import { ChatPane } from "@/components/ChatPane";
import { useConfirm } from "@/components/ConfirmDialog";
import { ConversationList } from "@/components/ConversationList";
import { PasswordDialog } from "@/components/PasswordDialog";
import { ShareDialog } from "@/components/ShareDialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { streamChat } from "@/lib/chatStream";
import { cycleTheme, useTheme, useThemePreference } from "@/lib/theme";
import type { SourceSummary } from "@/lib/source";
import type { AppConfig, AuthState, ChatMessage, Conversation, ConversationSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

// A dashboard (A2UI + Recharts) é o maior pedaço do bundle: só chega quando há uma para mostrar.
const DashboardPanel = lazy(() => import("@/components/DashboardPanel").then((module) => ({ default: module.DashboardPanel })));

export default function App() {
  const { id: routeId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const activeId = routeId ?? null;

  const authQuery = useQuery({ queryKey: ["auth"], queryFn: () => api<AuthState>("/api/auth/me"), retry: false });
  const configQuery = useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/api/config"), retry: false });
  const user = authQuery.data?.user ?? null;
  const listQuery = useQuery({ queryKey: ["conversations"], queryFn: () => api<ConversationSummary[]>("/api/conversations"), enabled: Boolean(user) });
  const sourcesQuery = useQuery({ queryKey: ["sources"], queryFn: () => api<SourceSummary[]>("/api/sources"), enabled: Boolean(user) });
  const config = configQuery.data;
  const items = listQuery.data ?? [];
  const sources = sourcesQuery.data ?? [];
  const enabledSources = sources.filter((s) => s.enabled);

  const [conv, setConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [dashboardId, setDashboardId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [listOpen, setListOpen] = useState(() => localStorage.getItem("namadash:lista") !== "fechada");
  const [chatOpen, setChatOpen] = useState(() => localStorage.getItem("namadash:chat") !== "fechado");
  const [tab, setTab] = useState<"chat" | "dashboard">("chat");
  const [notice, setNotice] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState(() => localStorage.getItem("namadash:fonte") ?? "");
  const [creatingDemo, setCreatingDemo] = useState(false);
  const [creatingCatalog, setCreatingCatalog] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const canWrite = Boolean(conv && conv.access !== "view");
  const wasBusy = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const theme = useTheme();
  const preference = useThemePreference();

  useEffect(() => {
    localStorage.setItem("namadash:lista", listOpen ? "aberta" : "fechada");
    localStorage.setItem("namadash:chat", chatOpen ? "aberto" : "fechado");
  }, [listOpen, chatOpen]);

  useEffect(() => {
    if (!enabledSources.length) return;
    if (enabledSources.some((s) => s.id === sourceId)) return;
    const preferred = enabledSources.find((s) => s.isDefault) ?? enabledSources[0];
    setSourceId(preferred.id);
  }, [enabledSources, sourceId]);

  useEffect(() => {
    if (sourceId) localStorage.setItem("namadash:fonte", sourceId);
  }, [sourceId]);

  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.setQueryData<AuthState>(["auth"], (old) => ({ user: null, hasUsers: old?.hasUsers ?? true }));
    };
    window.addEventListener("namadash:unauthorized", onUnauthorized);
    return () => window.removeEventListener("namadash:unauthorized", onUnauthorized);
  }, [queryClient]);

  // A região viva fica fora das abas: no celular, a resposta continua sendo anunciada mesmo com a dashboard aberta.
  useEffect(() => {
    if (wasBusy.current && !busy) {
      const last = [...messages].reverse().find((m) => m.role === "assistant" && m.content.trim());
      if (last) setAnnouncement(last.content);
    }
    wasBusy.current = busy;
  }, [busy, messages]);

  const activeRef = useRef(activeId);
  activeRef.current = activeId;

  const loadConversation = useCallback(async (id: string, keepDashboard = false) => {
    try {
      const c = await api<Conversation>(`/api/conversations/${id}`);
      if (activeRef.current !== id) return;
      setConv(c);
      setMessages(c.messages);
      setDashboardId((cur) => (keepDashboard && cur ? cur : (c.dashboards[0]?.id ?? null)));
    } catch (e) {
      if (activeRef.current === id) {
        setConv(null);
        setNotice((e as Error).message);
      }
    }
  }, []);

  useEffect(() => {
    setConv(null);
    setMessages([]);
    setDashboardId(null);
    setTab("chat");
    if (activeId) void loadConversation(activeId);
  }, [activeId, loadConversation]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("fonte");
    if (!result) return;
    const reason = params.get("motivo");
    setNotice(
      result === "conectada"
        ? "Fonte conectada."
        : reason
          ? `Não foi possível conectar: ${reason}`
          : "Não foi possível conectar a fonte.",
    );
    void queryClient.invalidateQueries({ queryKey: ["config"] });
    void queryClient.invalidateQueries({ queryKey: ["source"] });
    void queryClient.invalidateQueries({ queryKey: ["sources"] });
    window.history.replaceState(null, "", window.location.pathname);
  }, [queryClient]);

  const refreshList = useCallback(() => queryClient.invalidateQueries({ queryKey: ["conversations"] }), [queryClient]);

  const open = (id: string) => {
    navigate(`/c/${id}`);
    setMenu(false);
  };

  async function newConversation() {
    // Dentro de uma conversa, a próxima começa na mesma fonte; na tela inicial vale o seletor.
    const target = conv?.source.id ?? sourceId;
    const { id } = await api<{ id: string }>("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ sourceId: target || undefined }),
    });
    if (target) setSourceId(target);
    await refreshList();
    open(id);
  }

  async function removeConversation() {
    if (!conv) return;
    const ok = await confirm({
      title: "Apagar esta conversa?",
      message: (
        <>
          <strong className="font-medium text-foreground">{conv.title}</strong>, com todas as mensagens e dashboards, será apagada. Isso não pode ser
          desfeito.
        </>
      ),
      confirmLabel: "Apagar conversa",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/conversations/${conv.id}`, { method: "DELETE" });
      navigate("/");
      await refreshList();
    } catch (e) {
      setNotice((e as Error).message);
    }
  }

  async function removeMessage(message: ChatMessage) {
    if (!conv) return;
    const linked = conv.dashboards.filter((d) => d.messageId === message.id);
    const ok = await confirm({
      title: message.role === "user" ? "Apagar esta mensagem?" : "Apagar esta resposta?",
      message: (
        <>
          Ela sai da conversa e a IA deixa de levá-la em conta nas próximas respostas.
          {linked.length > 0 && (
            <>
              {" "}
              {linked.length === 1 ? "A dashboard " : "As dashboards "}
              <strong className="font-medium text-foreground">{linked.map((d) => d.title).join(", ")}</strong>
              {linked.length === 1 ? ", criada nesta resposta, também será apagada" : ", criadas nesta resposta, também serão apagadas"}, com todas as
              versões.
            </>
          )}{" "}
          Isso não pode ser desfeito.
        </>
      ),
      confirmLabel: "Apagar",
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await api<{ deletedDashboards: string[] }>(`/api/conversations/${conv.id}/messages/${message.id}`, { method: "DELETE" });
      if (dashboardId && r.deletedDashboards.includes(dashboardId)) setDashboardId(null);
      await loadConversation(conv.id, true);
      await refreshList();
    } catch (e) {
      setNotice((e as Error).message);
    }
  }

  async function dashboardDeleted() {
    if (!conv) return;
    setDashboardId(null);
    await loadConversation(conv.id, true);
    await refreshList();
  }

  async function createDemo() {
    if (!conv) return;
    setCreatingDemo(true);
    try {
      const r = await api<{ dashboardId: string }>(`/api/conversations/${conv.id}/demo`, { method: "POST" });
      setDashboardId(r.dashboardId);
      setReloadKey((k) => k + 1);
      setTab("dashboard");
      await loadConversation(conv.id, true);
      await refreshList();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setCreatingDemo(false);
    }
  }

  async function createCatalog() {
    setCreatingCatalog(true);
    try {
      let id = conv?.id;
      if (!id) {
        const simulatedSource = sources.find((s) => s.kind === "simulated");
        if (!simulatedSource) throw new Error("A fonte de dados simulados não está disponível.");
        const created = await api<{ id: string }>("/api/conversations", {
          method: "POST",
          body: JSON.stringify({ sourceId: simulatedSource.id }),
        });
        id = created.id;
      }
      const r = await api<{ dashboardId: string }>(`/api/conversations/${id}/catalogo`, { method: "POST" });
      await refreshList();
      if (conv) {
        setDashboardId(r.dashboardId);
        setReloadKey((k) => k + 1);
        setTab("dashboard");
        await loadConversation(conv.id, true);
      } else {
        navigate(`/c/${id}`);
      }
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setCreatingCatalog(false);
    }
  }

  const send = useCallback(
    async (text: string) => {
      const id = activeRef.current;
      if (!id || !user) return;
      const stamp = Date.now();
      const controller = new AbortController();
      abortRef.current = controller;
      setMessages((m) => [...m, { id: `u${stamp}`, role: "user", content: text, authorId: user.id }, { id: `a${stamp}`, role: "assistant", content: "", authorId: null }]);
      setBusy(true);
      setStatus("Pensando…");
      let interrupted = false;
      try {
        await streamChat(
          id,
          text,
          (e) => {
            if (activeRef.current !== id) return;
            if (e.type === "text") {
              setStatus(null);
              setMessages((m) => m.map((x) => (x.id === `a${stamp}` ? { ...x, content: x.content + e.delta } : x)));
            } else if (e.type === "status") setStatus(e.text);
            else if (e.type === "dashboard") {
              setDashboardId(e.id);
              setReloadKey((k) => k + 1);
              setTab("dashboard");
            } else if (e.type === "error") {
              setMessages((m) =>
                m.map((x) => (x.id === `a${stamp}` ? { ...x, content: x.content ? `${x.content}\n\n${e.message}` : e.message } : x)),
              );
            }
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name === "AbortError") interrupted = true;
        else setMessages((m) => m.map((x) => (x.id === `a${stamp}` ? { ...x, content: (err as Error).message } : x)));
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        // No cancelamento por fallback, dá tempo de o servidor salvar a resposta parcial antes de recarregar.
        if (interrupted) await new Promise((resolve) => setTimeout(resolve, 500));
        setBusy(false);
        setStatus(null);
        if (activeRef.current === id) await loadConversation(id, true);
        await refreshList();
      }
    },
    [user, loadConversation, refreshList],
  );

  const stop = useCallback(async () => {
    const id = activeRef.current;
    if (!id) return;
    const controller = abortRef.current;
    setStatus("Interrompendo…");
    try {
      await api(`/api/conversations/${id}/stop`, { method: "POST" });
      // Rede de segurança: se o stream não fechar, cancela a conexão e recarrega a resposta salva.
      window.setTimeout(() => {
        if (abortRef.current === controller) controller?.abort();
      }, 5000);
    } catch (e) {
      setNotice((e as Error).message);
    }
  }, []);

  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      queryClient.clear();
      window.location.assign("/");
    }
  }

  const onDashboardAction = useCallback(
    (a: SurfaceAction) => {
      if (!canWrite) return;
      const ask = typeof a.context.pedido === "string" ? a.context.pedido : `${a.name} ${JSON.stringify(a.context)}`;
      setTab("chat");
      setChatOpen(true);
      void send(`[Ação na dashboard] ${ask}`);
    },
    [send, canWrite],
  );

  if (authQuery.isLoading) return <p className="p-8 text-muted-foreground">Carregando…</p>;
  if (authQuery.error) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <p className="text-primary">{authQuery.error.message}</p>
      </main>
    );
  }
  if (!user) {
    return <AuthPage state={authQuery.data ?? { user: null, hasUsers: false }} onAuthenticated={() => void authQuery.refetch()} />;
  }
  if (configQuery.error) {
    return (
      <main className="mx-auto max-w-xl p-8">
        <p className="text-primary">{configQuery.error.message}</p>
      </main>
    );
  }

  const themeLabel = preference === "system" ? "Tema do sistema" : preference === "light" ? "Tema claro" : "Tema escuro";
  const sidebarFooter = (
    <div className="space-y-1">
      <div className="mb-2 flex items-center gap-2 rounded-lg bg-muted/50 p-2">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Users className="size-3.5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-foreground">{user.name}</p>
          <p className="truncate text-[10px] text-muted-foreground" title={user.email}>
            {user.email}
          </p>
        </div>
      </div>
      <Link to="/compartilhados" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "w-full justify-start")} onClick={() => setMenu(false)}>
        <Share2 />
        Compartilhados comigo
      </Link>
      {user.role === "admin" && (
        <>
          <Link to="/usuarios" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "w-full justify-start")} onClick={() => setMenu(false)}>
            <Users />
            Gerenciar usuários
          </Link>
          <Link to="/auditoria" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "w-full justify-start")} onClick={() => setMenu(false)}>
            <ScrollText />
            Auditoria
          </Link>
        </>
      )}
      <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => setPasswordOpen(true)}>
        <KeyRound />
        Trocar senha
      </Button>
      <Button variant="ghost" size="sm" className="w-full justify-start" onClick={cycleTheme} title={themeLabel}>
        {preference === "system" ? <Monitor /> : theme === "dark" ? <Moon /> : <Sun />}
        {themeLabel}
      </Button>
      <Button variant="ghost" size="sm" className="w-full justify-start text-primary" onClick={logout}>
        <LogOut />
        Sair
      </Button>
    </div>
  );

  const controls = conv && (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="hidden lg:inline-flex"
        onClick={() => setChatOpen((v) => !v)}
        title={chatOpen ? "Recolher o chat e dar mais espaço à dashboard" : "Mostrar o chat"}
      >
        <MessageSquare />
        {chatOpen ? "Recolher chat" : "Mostrar chat"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="hidden lg:inline-flex"
        onClick={() => {
          const focus = listOpen || chatOpen;
          setListOpen(!focus);
          setChatOpen(!focus);
        }}
        title="Esconde a lista e o chat de uma vez (ou mostra os dois de volta)"
      >
        {listOpen || chatOpen ? <Maximize2 /> : <Minimize2 />}
        {listOpen || chatOpen ? "Só a dashboard" : "Mostrar tudo"}
      </Button>
      {conv.access === "owner" && (
        <Button size="icon" variant="ghost" onClick={() => setShareOpen(true)} title="Compartilhar conversa" aria-label="Compartilhar conversa">
          <Share2 />
        </Button>
      )}
      {conv.access === "owner" && (
        <Button
          size="icon"
          variant="ghost"
          className="hover:text-primary"
          onClick={removeConversation}
          title="Apagar conversa"
          aria-label="Apagar conversa"
        >
          <Trash2 />
        </Button>
      )}
    </>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-primary/40"
      >
        Pular para o conteúdo
      </a>
      <header className="app-header flex min-h-14 items-center gap-2 border-b border-border bg-card px-3 sm:gap-3">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMenu((v) => !v)} aria-label="Conversas">
          <Menu />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="hidden lg:inline-flex"
          onClick={() => setListOpen((v) => !v)}
          aria-label={listOpen ? "Recolher a lista de conversas" : "Mostrar a lista de conversas"}
          title={listOpen ? "Recolher a lista de conversas" : "Mostrar a lista de conversas"}
        >
          <PanelLeft />
        </Button>
        <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight text-foreground">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <BarChart3 className="size-4" />
          </span>
          namadash
        </h1>
        <Link
          to="/fontes"
          className="inline-flex items-center gap-1.5 rounded-full bg-secondary/15 px-2.5 py-1 text-xs font-medium text-secondary-strong transition-colors hover:bg-secondary/25"
          title="Gerenciar as fontes de dados e ver as ferramentas descobertas"
        >
          <Database className="size-3" />
          <span className="max-w-32 truncate">
            {conv?.source.name ?? enabledSources.find((s) => s.id === sourceId)?.name ?? config?.source.profile ?? "Fontes"}
          </span>
        </Link>
        {config?.demo && (
          <span className="hidden rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary sm:inline">
            IA em modo demonstração
          </span>
        )}
        {conv && (
          <h2 className="ml-2 hidden min-w-0 flex-1 truncate border-l border-border pl-4 text-sm font-semibold lg:block" title={conv.title}>
            {conv.title}
          </h2>
        )}
        {conv && <div className="ml-auto hidden shrink-0 items-center gap-2 lg:flex">{controls}</div>}
      </header>

      {notice && (
        <div className="flex items-center justify-between gap-2 bg-secondary/15 px-3 py-1.5 text-sm" role="status">
          <span>{notice}</span>
          <button className="text-muted-foreground hover:underline" onClick={() => setNotice(null)}>
            Fechar
          </button>
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {busy ? (status ?? "") : announcement}
      </div>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {menu && (
          <button
            type="button"
            className="absolute inset-0 z-20 bg-foreground/30 backdrop-blur-[1px] lg:hidden"
            onClick={() => setMenu(false)}
            aria-label="Fechar a lista de conversas"
          />
        )}
        <aside
          className={cn(
            "z-30 min-h-0 w-64 shrink-0 overflow-hidden border-r border-border p-3 mobile-sidebar",
            "bg-card lg:bg-card/50",
            "max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:w-72 max-lg:max-w-[85vw] max-lg:shadow-2xl",
            menu ? "max-lg:block" : "max-lg:hidden",
            !listOpen && "lg:hidden",
          )}
        >
          <ConversationList items={items} activeId={activeId} onOpen={open} onNew={newConversation} footer={sidebarFooter} />
        </aside>

        <main id="conteudo" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden outline-none">
          {!activeId ? (
            <div className="m-auto max-w-md space-y-4 p-6 text-center">
              <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <BarChart3 className="size-6" />
              </span>
              <h2 className="text-xl font-semibold tracking-tight">Converse com os dados</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Peça uma análise e a IA monta uma dashboard. Deixe os números se atualizando sozinhos ou congele um momento.
              </p>
              {enabledSources.length > 0 ? (
                <div className="mx-auto flex max-w-sm flex-col gap-2 sm:flex-row">
                  <select
                    className="field"
                    value={sourceId}
                    onChange={(e) => setSourceId(e.target.value)}
                    aria-label="Fonte de dados da nova conversa"
                  >
                    {enabledSources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.kind === "simulated" ? " (exemplo)" : ""}
                      </option>
                    ))}
                  </select>
                  <Button onClick={newConversation} className="shrink-0">
                    Começar uma conversa
                  </Button>
                </div>
              ) : (
                <Link to="/fontes" className={buttonVariants()}>
                  Configurar uma fonte
                </Link>
              )}
              <Button variant="outline" onClick={createCatalog} disabled={creatingCatalog} className="mx-auto">
                {creatingCatalog ? <Loader2 className="animate-spin" /> : <LayoutGrid />}
                Ver catálogo de componentes
              </Button>
            </div>
          ) : !conv ? (
            <p className="p-6 text-sm text-muted-foreground">{notice ?? "Carregando conversa…"}</p>
          ) : (
            <>
              <div className="flex items-center gap-1.5 border-b border-border bg-card px-3 py-2 lg:hidden">
                <div className="mr-auto min-w-0">
                  <h2 className="truncate text-sm font-semibold">{conv.title}</h2>
                  <p className="truncate text-[11px] text-muted-foreground">Fonte: {conv.source.name}</p>
                </div>
                {controls}
              </div>
              <div className="border-b border-border bg-card px-3 py-2 lg:hidden">
                <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist">
                  {(["chat", "dashboard"] as const).map((t) => (
                    <button
                      key={t}
                      role="tab"
                      aria-selected={tab === t}
                      onClick={() => setTab(t)}
                      className={cn(
                        "flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition-colors",
                        tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t === "chat" ? <MessageSquare className="size-4" /> : <BarChart3 className="size-4" />}
                      {t === "chat" ? "Conversa" : "Dashboard"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex min-h-0 flex-1">
                <section
                  className={cn(
                    "min-h-0 min-w-0 overflow-hidden border-border",
                    chatOpen ? "lg:block lg:w-[24rem] lg:shrink-0 lg:border-r lg:bg-card/40" : "lg:hidden",
                    tab === "chat" ? "block w-full" : "hidden",
                  )}
                >
                  <ChatPane
                    messages={messages}
                    dashboards={conv.dashboards}
                    activeDashboardId={dashboardId}
                    busy={busy}
                    status={status}
                    canWrite={canWrite}
                    onSend={send}
                    onStop={stop}
                    onDeleteMessage={removeMessage}
                    onOpenDashboard={(id) => {
                      setDashboardId(id);
                      setTab("dashboard");
                    }}
                  />
                </section>
                <section className={cn("min-h-0 min-w-0 flex-1 overflow-hidden lg:block", tab === "dashboard" ? "block" : "hidden")}>
                  {dashboardId ? (
                    <Suspense fallback={<DashboardLoading />}>
                      <DashboardPanel dashboardId={dashboardId} reloadKey={reloadKey} onAction={onDashboardAction} onDeleted={dashboardDeleted} />
                    </Suspense>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                      <BarChart3 className="size-8 text-muted-foreground/50" />
                      <p className="text-sm text-muted-foreground">A dashboard aparece aqui quando a IA montar uma.</p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {sources.find((s) => s.id === conv.source.id)?.profile !== "metabase" && (
                          <Button variant="outline" size="sm" onClick={createDemo} disabled={creatingDemo || creatingCatalog}>
                            {creatingDemo ? <Loader2 className="animate-spin" /> : <BarChart3 />}
                            Criar dashboard de exemplo
                          </Button>
                        )}
                        {canWrite && conv.source.kind === "simulated" && (
                          <Button size="sm" onClick={createCatalog} disabled={creatingDemo || creatingCatalog}>
                            {creatingCatalog ? <Loader2 className="animate-spin" /> : <LayoutGrid />}
                            Ver catálogo de componentes
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </main>
      </div>
      {confirmDialog}
      {passwordOpen && <PasswordDialog onClose={() => setPasswordOpen(false)} onSaved={(text) => setNotice(text)} />}
      {shareOpen && conv && <ShareDialog conversationId={conv.id} onClose={() => setShareOpen(false)} />}
    </div>
  );
}

function DashboardLoading() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-sm text-muted-foreground" role="status">
      <Loader2 className="size-4 animate-spin" />
      Carregando dashboard…
    </div>
  );
}
