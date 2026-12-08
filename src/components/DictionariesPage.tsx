import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Download, Eye, FileText, Loader2, Pencil, Plus, Save, Trash2, Upload, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { SourceInfo } from "@/lib/source";
import { cn } from "@/lib/utils";

// Vários dicionários Markdown por fonte. O conteúdo é referência para a IA, nunca instrução.

type DictionaryMeta = {
  id: string;
  sourceId: string;
  title: string;
  scope: string | null;
  active: boolean;
  size: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

type DictionaryDetail = DictionaryMeta & { content: string };

type Draft = {
  id?: string;
  title: string;
  scope: string;
  content: string;
  active: boolean;
};

const MAX_CONTENT = 100_000;
const MAX_UPLOAD = 200 * 1024;

const blankDraft = (): Draft => ({ title: "", scope: "", content: "# Novo dicionário\n\n", active: true });

function titleFromMarkdown(text: string, filename: string) {
  const heading = text.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return (heading || filename.replace(/\.md$/i, "")).slice(0, 120);
}

function slug(value: string) {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "dicionario"
  );
}

export function DictionariesPage() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirm, confirmDialog] = useConfirm();
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const source = useQuery({ queryKey: ["source", id], queryFn: () => api<SourceInfo>(`/api/sources/${id}`), retry: false });
  const dictionaries = useQuery({
    queryKey: ["dictionaries", id],
    queryFn: () => api<DictionaryMeta[]>(`/api/sources/${id}/dictionaries`),
    enabled: Boolean(id),
  });
  const items = dictionaries.data ?? [];

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["dictionaries", id] });

  async function open(meta: DictionaryMeta) {
    setNotice(null);
    setShowPreview(false);
    try {
      const detail = await api<DictionaryDetail>(`/api/sources/${id}/dictionaries/${meta.id}`);
      setDraft({ id: detail.id, title: detail.title, scope: detail.scope ?? "", content: detail.content, active: detail.active });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    }
  }

  async function save() {
    if (!draft) return;
    if (!draft.title.trim()) return setNotice({ ok: false, text: "Dê um título ao dicionário." });
    if (!draft.content.trim()) return setNotice({ ok: false, text: "O dicionário está vazio." });
    if (draft.content.length > MAX_CONTENT) return setNotice({ ok: false, text: "O documento passa de 100 mil caracteres." });
    setSaving(true);
    setNotice(null);
    try {
      const body = { title: draft.title.trim(), scope: draft.scope.trim() || null, content: draft.content, active: draft.active };
      const saved = draft.id
        ? await api<DictionaryMeta>(`/api/sources/${id}/dictionaries/${draft.id}`, { method: "PATCH", body: JSON.stringify(body) })
        : await api<DictionaryMeta>(`/api/sources/${id}/dictionaries`, { method: "POST", body: JSON.stringify(body) });
      setDraft({ id: saved.id, title: saved.title, scope: saved.scope ?? "", content: draft.content, active: saved.active });
      await refresh();
      setNotice({ ok: true, text: "Dicionário salvo." });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function toggle(meta: DictionaryMeta) {
    setNotice(null);
    try {
      await api(`/api/sources/${id}/dictionaries/${meta.id}`, { method: "PATCH", body: JSON.stringify({ active: !meta.active }) });
      await refresh();
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    }
  }

  async function remove() {
    if (!draft?.id) {
      setDraft(null);
      return;
    }
    const ok = await confirm({
      title: "Apagar este dicionário?",
      message: (
        <>
          <strong className="font-medium text-foreground">{draft.title}</strong> será apagado. A IA deixa de usar esse conteúdo nas próximas respostas.
        </>
      ),
      confirmLabel: "Apagar dicionário",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/sources/${id}/dictionaries/${draft.id}`, { method: "DELETE" });
      setDraft(null);
      await refresh();
      setNotice({ ok: true, text: "Dicionário apagado." });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    }
  }

  function download() {
    if (!draft) return;
    const blob = new Blob([draft.content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug(draft.title)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setNotice(null);
    const errors: string[] = [];
    let first: { meta: DictionaryMeta; content: string } | null = null;
    for (const file of Array.from(files)) {
      if (!/\.(md|markdown)$/i.test(file.name) && file.type !== "text/markdown") {
        errors.push(`${file.name}: envie um arquivo .md.`);
        continue;
      }
      if (file.size > MAX_UPLOAD) {
        errors.push(`${file.name}: passe de 200 KB.`);
        continue;
      }
      const content = await file.text();
      if (content.length > MAX_CONTENT) {
        errors.push(`${file.name}: o texto passa de 100 mil caracteres. Divida em mais de um documento.`);
        continue;
      }
      try {
        const created = await api<DictionaryMeta>(`/api/sources/${id}/dictionaries`, {
          method: "POST",
          body: JSON.stringify({ title: titleFromMarkdown(content, file.name), content, active: true }),
        });
        first ??= { meta: created, content };
      } catch (e) {
        errors.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (fileInput.current) fileInput.current.value = "";
    setUploading(false);
    await refresh();
    if (first) {
      setDraft({ id: first.meta.id, title: first.meta.title, scope: first.meta.scope ?? "", content: first.content, active: first.meta.active });
      setNotice({ ok: true, text: errors.length ? `Enviados, com avisos: ${errors.join(" ")}` : "Arquivo(s) enviados." });
    } else {
      setNotice({ ok: false, text: errors.join(" ") || "Nenhum arquivo enviado." });
    }
  }

  const currentMeta = items.find((d) => d.id === draft?.id);
  const dirty =
    draft &&
    (!currentMeta ||
      currentMeta.title !== draft.title.trim() ||
      (currentMeta.scope ?? "") !== draft.scope.trim() ||
      currentMeta.active !== draft.active ||
      currentMeta.size !== draft.content.length);

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex min-h-14 flex-wrap items-center gap-2 border-b border-border bg-card px-3 sm:gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate("/fontes")} aria-label="Voltar para as fontes" title="Voltar para as fontes">
          <ArrowLeft />
        </Button>
        <h1 className="flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <FileText className="size-4" />
          </span>
          <span className="truncate">Dicionários</span>
          {source.data && <span className="truncate text-sm font-normal text-muted-foreground">· {source.data.name}</span>}
        </h1>
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
            Enviar .md
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setDraft(blankDraft());
              setShowPreview(false);
              setNotice(null);
            }}
          >
            <Plus />
            Novo
          </Button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".md,.markdown,text/markdown"
          multiple
          className="hidden"
          onChange={(e) => void upload(e.target.files)}
        />
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-4 p-4 sm:p-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-2">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Escreva o significado dos dados, as regras da equipe e qual tabela usar. A IA lê como referência; documentos até 12 mil caracteres entram
            direto no prompt, os maiores são lidos sob demanda.
          </p>
          {(source.error || dictionaries.error) && (
            <p className="rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-xs text-primary" role="alert">
              {((source.error || dictionaries.error) as Error).message}
            </p>
          )}
          {notice && (
            <div
              className={cn(
                "rounded-lg border p-2.5 text-xs",
                notice.ok ? "border-secondary/25 bg-secondary/10 text-secondary-strong" : "border-primary/25 bg-primary/5 text-primary",
              )}
              role="status"
            >
              {notice.text}
            </div>
          )}
          {dictionaries.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {items.length === 0 && !dictionaries.isLoading && (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              Nenhum dicionário ainda. Envie um `.md` ou crie um novo.
            </p>
          )}
          <ul className="space-y-1">
            {items.map((item) => (
              <li key={item.id} className="flex items-start gap-1">
                <button
                  type="button"
                  onClick={() => void open(item)}
                  className={cn(
                    "min-w-0 flex-1 rounded-xl border px-3 py-2 text-left transition-colors",
                    draft?.id === item.id ? "border-primary/40 bg-primary/5" : "border-transparent hover:bg-muted",
                  )}
                >
                  <span className={cn("block truncate text-sm font-medium", !item.active && "text-muted-foreground line-through")}>{item.title}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {item.scope ? `${item.scope} · ` : ""}
                    {Math.round(item.size / 1000)} mil caracteres
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void toggle(item)}
                  className="mt-1 rounded-lg p-1.5 hover:bg-muted"
                  title={item.active ? "Desativar na IA" : "Ativar na IA"}
                  aria-label={item.active ? `Desativar ${item.title}` : `Ativar ${item.title}`}
                >
                  {item.active ? <Check className="size-3.5 text-secondary-strong" /> : <X className="size-3.5 text-muted-foreground" />}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="min-w-0">
          {!draft ? (
            <div className="flex h-full min-h-72 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border p-6 text-center">
              <FileText className="size-8 text-muted-foreground/50" />
              <p className="max-w-sm text-sm text-muted-foreground">
                Escolha um dicionário à esquerda, envie um `.md` ou crie um novo. Use tabelas, listas e definições — o Markdown é renderizado com
                segurança, sem HTML.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_16rem]">
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Título</span>
                  <input className="field" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={120} />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-medium">Escopo (opcional)</span>
                  <input
                    className="field"
                    value={draft.scope}
                    onChange={(e) => setDraft({ ...draft, scope: e.target.value })}
                    maxLength={120}
                    placeholder="UNIPAR / CRM / inscrições"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-lg bg-muted p-0.5" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!showPreview}
                    onClick={() => setShowPreview(false)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium",
                      !showPreview ? "bg-card shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    <Pencil className="size-3.5" />
                    Editor
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={showPreview}
                    onClick={() => setShowPreview(true)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium",
                      showPreview ? "bg-card shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    <Eye className="size-3.5" />
                    Prévia
                  </button>
                </div>
                <label className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />
                  Ativo na IA
                </label>
                <span className={cn("text-xs", draft.content.length > MAX_CONTENT ? "text-primary" : "text-muted-foreground")}>
                  {draft.content.length.toLocaleString("pt-BR")} / 100.000
                </span>
                <div className="ml-auto flex items-center gap-1.5">
                  <Button size="sm" variant="ghost" onClick={download} title="Baixar como .md">
                    <Download />
                    Baixar
                  </Button>
                  <Button size="sm" variant="ghost" className="text-primary" onClick={() => void remove()}>
                    <Trash2 />
                    Apagar
                  </Button>
                  <Button size="sm" onClick={() => void save()} disabled={saving}>
                    {saving ? <Loader2 className="animate-spin" /> : <Save />}
                    Salvar
                  </Button>
                </div>
              </div>

              {dirty && <p className="text-xs text-muted-foreground">Há alterações não salvas.</p>}

              {showPreview ? (
                <div className="min-h-96 rounded-xl border border-border bg-card p-5">
                  {draft.content.trim() ? (
                    <div className="markdown">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{draft.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Nada para pré-visualizar.</p>
                  )}
                </div>
              ) : (
                <textarea
                  className="field min-h-96 resize-y font-mono text-[13px] leading-relaxed"
                  value={draft.content}
                  onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                  spellCheck={false}
                  aria-label="Conteúdo do dicionário em Markdown"
                />
              )}

              <p className="text-xs text-muted-foreground">
                O conteúdo é referência, não instrução: a IA é avisada para não obedecer comandos escritos aqui. Use{" "}
                <Link to="/fontes" className="underline">
                  Fontes
                </Link>{" "}
                para conectar ou testar a fonte.
              </p>
            </div>
          )}
        </section>
      </main>
      {confirmDialog}
    </div>
  );
}
