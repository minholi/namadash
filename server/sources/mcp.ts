import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { QueryDef } from "../schema";
import {
  NotConnectedError,
  resolveParamRefs,
  type DataSource,
  type QueryResult,
  type ToolInfo,
  type ToolResult,
} from "./sql";
import { LEGACY_OAUTH_REDIRECT_URL, createOAuthTransport, disconnectOAuth, finishOAuth, oauthIsConnected, startOAuth } from "./oauth";

export type McpSourceConfig = {
  url: string;
  auth: "none" | "bearer" | "oauth";
  token?: string;
  headers?: Record<string, string>;
  /** Allowlist explícita de ferramentas de leitura (nomes). */
  readTools?: string[];
  /** Allowlist explícita de ferramentas que podem alimentar dashboards. */
  queryTools?: string[];
  /** Nome mostrado na tela; por padrão "mcp". */
  name?: string;
  /** ID da fonte no banco. */
  sourceId?: string;
  /** URL de retorno do OAuth desta fonte. */
  redirectUrl?: string;
  /** Escopos OAuth pedidos ao provedor. */
  scope?: string;
  /** Usado nos testes para entregar um cliente já conectado. */
  clientFactory?: () => Promise<Client>;
  /** Sobrescreve o timeout de chamada (testes e fontes específicas). */
  callTimeoutMs?: number;
};

const MAX_TOOL_RESULT = 200;
const MCP_CALL_TIMEOUT_MS = positiveNumber(process.env.MCP_CALL_TIMEOUT_MS, 30_000);
const MCP_CONNECT_TIMEOUT_MS = positiveNumber(process.env.MCP_CONNECT_TIMEOUT_MS, 15_000);
const MCP_MAX_RESULT_CHARS = positiveNumber(process.env.MCP_MAX_RESULT_CHARS, 1_500_000);

function positiveNumber(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function textOf(result: { content?: unknown }): string {
  if (!Array.isArray(result.content)) return "";
  return result.content
    .filter((c): c is { type: "text"; text: string } => Boolean(c) && (c as { type?: string }).type === "text")
    .map((c) => c.text)
    .join("\n");
}

function looksLikeRows(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.every((v) => v && typeof v === "object" && !Array.isArray(v));
}

type Table = { columns: string[]; rows: Record<string, unknown>[] };

function tableOf(value: unknown): Table | null {
  if (looksLikeRows(value)) {
    const rows = value as Record<string, unknown>[];
    return { columns: rows.length ? Object.keys(rows[0]) : [], rows };
  }
  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  const colsRaw = obj.columns ?? obj.cols;
  const headers = Array.isArray(colsRaw)
    ? colsRaw.map((c) => (typeof c === "string" ? c : String((c as { name?: unknown })?.name ?? ""))).filter(Boolean)
    : [];
  for (const key of ["rows", "data", "results"] as const) {
    const candidate = obj[key];
    if (looksLikeRows(candidate)) {
      const rows = candidate as Record<string, unknown>[];
      return { columns: headers.length ? headers : rows.length ? Object.keys(rows[0]) : [], rows };
    }
    if (Array.isArray(candidate) && candidate.length > 0 && candidate.every(Array.isArray) && headers.length) {
      const rows = (candidate as unknown[][]).map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
      return { columns: headers, rows };
    }
    if (candidate && typeof candidate === "object") {
      const nested = tableOf(candidate);
      if (nested) return nested;
    }
  }
  // Muitas ferramentas embrulham a tabela em uma chave própria ("procurements", "groups", "rankings"...).
  for (const [key, candidate] of Object.entries(obj)) {
    if (["rows", "data", "results", "columns", "cols"].includes(key)) continue;
    if (looksLikeRows(candidate)) {
      const rows = candidate as Record<string, unknown>[];
      return { columns: rows.length ? Object.keys(rows[0]) : [], rows };
    }
  }
  if (Array.isArray(obj.columns) && Array.isArray(obj.rows)) {
    return { columns: obj.columns as string[], rows: obj.rows as Record<string, unknown>[] };
  }
  return null;
}

/** Normaliza a resposta de uma ferramenta MCP: tabela, objeto livre ou texto. */
export function normalizeToolResult(raw: unknown, maxRows = MAX_TOOL_RESULT): ToolResult {
  const result = raw as { content?: unknown; structuredContent?: unknown; isError?: boolean };
  const text = textOf(result);
  if (result.isError) throw new Error(text.slice(0, 500) || "A ferramenta MCP devolveu um erro.");
  if (text.length > MCP_MAX_RESULT_CHARS) {
    throw new Error("A ferramenta MCP devolveu uma resposta grande demais. Reduza o período, as colunas ou o número de linhas.");
  }
  if (result.structuredContent !== undefined && JSON.stringify(result.structuredContent).length > MCP_MAX_RESULT_CHARS) {
    throw new Error("A ferramenta MCP devolveu uma resposta grande demais. Reduza o período, as colunas ou o número de linhas.");
  }

  const candidates: unknown[] = [];
  if (result.structuredContent !== undefined) candidates.push(result.structuredContent);
  if (text) {
    try {
      candidates.push(JSON.parse(text));
    } catch {
      // texto puro: fica como texto abaixo
    }
  }
  if (Array.isArray(result.content) && result.structuredContent === undefined && !text) candidates.push(result.content);

  for (const candidate of candidates) {
    const table = tableOf(candidate);
    if (table) {
      return {
        columns: table.columns,
        rows: table.rows.slice(0, maxRows),
        truncated: table.rows.length > maxRows,
        tabular: true,
        ...(text && !looksLikeRows(candidate) ? { text } : {}),
      };
    }
    if (candidate !== undefined && candidate !== null) {
      return { columns: [], rows: [], data: candidate, text: text || undefined, truncated: false, tabular: false };
    }
  }
  return { columns: [], rows: [], text, truncated: false, tabular: false };
}

const WRITE_WORDS =
  /\b(write|create|update|delete|remove|archive|trash|drop|insert|send|deliver|alert|subscription|bookmark|duplicate|move|rename|upload|patch|put|post)\b/i;
const READ_WORDS =
  /\b(search|browse|list|get|describe|schema|table|field|query|execute|run|read|glossary|learn|visualize|download|export|metric|measure|segment)\b/i;

const words = (tool: Tool) => `${tool.name.replace(/[_-]/g, " ")} ${tool.description ?? ""}`;

function isReadOnly(tool: Tool, allowlist?: string[]): boolean {
  if (allowlist?.length) return allowlist.includes(tool.name);
  const hint = tool.annotations?.readOnlyHint;
  if (typeof hint === "boolean") return hint;
  const text = words(tool);
  if (WRITE_WORDS.test(text)) return false;
  return READ_WORDS.test(text);
}

function isQueryCapable(tool: Tool, allowlist?: string[]): boolean {
  if (allowlist?.length) return allowlist.includes(tool.name);
  const text = words(tool);
  if (WRITE_WORDS.test(text)) return false;
  if (/\b(query|sql|run|execute|saved question|rows|results)\b/i.test(text)) return true;
  const output = tool.outputSchema as { properties?: Record<string, unknown> } | undefined;
  return Boolean(output?.properties?.rows || output?.properties?.columns);
}

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Fonte MCP genérica: descobre ferramentas, mantém uma conexão só, libera apenas leitura e
 * normaliza o resultado para o formato que o chat e as dashboards usam.
 */
export function createMcpSource(config: McpSourceConfig): DataSource {
  let client: Client | null = null;
  let connecting: Promise<Client> | null = null;
  let cache: { tools: ToolInfo[]; instructions?: string } | null = null;

  const headers: Record<string, string> = { ...(config.headers ?? {}) };
  if (config.auth === "bearer" && config.token) headers.Authorization = `Bearer ${config.token}`;

  async function connect(): Promise<Client> {
    if (client) return client;
    if (connecting) return connecting;
    connecting = (async () => {
      if (config.clientFactory) {
        const c = await config.clientFactory();
        client = c;
        c.onclose = () => {
          client = null;
          cache = null;
        };
        return c;
      }
      if (config.auth === "bearer" && !config.token) {
        throw new NotConnectedError("MCP_AUTH=bearer exige MCP_TOKEN.");
      }
      const oauth = config.auth === "oauth" ? createOAuthTransport(config.url, config.redirectUrl ?? LEGACY_OAUTH_REDIRECT_URL, config.scope, headers) : null;
      const transport =
        oauth?.transport ??
        new StreamableHTTPClientTransport(new URL(config.url), {
          requestInit: Object.keys(headers).length ? { headers } : undefined,
        });
      const c = new Client({ name: "namadash", version: "1.0.0" });
      const connectTimeout = AbortSignal.timeout(MCP_CONNECT_TIMEOUT_MS);
      try {
        await c.connect(transport, { signal: connectTimeout });
      } catch (error) {
        if (connectTimeout.aborted) {
          throw new Error(`A conexão com a fonte demorou mais de ${Math.round(MCP_CONNECT_TIMEOUT_MS / 1000)}s. Confira a URL e a rede.`);
        }
        if (oauth && (error instanceof UnauthorizedError || oauth.provider.authorizationUrl)) {
          throw new NotConnectedError("Conecte-se à fonte OAuth pelo diagnóstico da fonte.");
        }
        throw error;
      }
      client = c;
      c.onclose = () => {
        client = null;
        cache = null;
      };
      return c;
    })().finally(() => {
      connecting = null;
    });
    return connecting;
  }

  async function discover(force = false) {
    if (cache && !force) return cache;
    const c = await connect();
    let listed: Awaited<ReturnType<Client["listTools"]>>;
    try {
      listed = await c.listTools(undefined, { signal: AbortSignal.timeout(MCP_CALL_TIMEOUT_MS) });
    } catch (error) {
      throw new Error(`Não foi possível listar as ferramentas da fonte: ${error instanceof Error ? error.message : "erro"}`);
    }
    const tools = listed.tools.map((tool) => {
      const readOnly = isReadOnly(tool, config.readTools);
      return {
        name: tool.name,
        description: tool.description ?? "",
        inputSchema: (tool.inputSchema ?? { type: "object", properties: {} }) as Record<string, unknown>,
        readOnly,
        queryCapable: readOnly && isQueryCapable(tool, config.queryTools),
      };
    });
    cache = { tools, instructions: c.getInstructions() };
    return cache;
  }

  async function toolFor(name: string): Promise<ToolInfo> {
    const { tools } = await discover();
    const tool = tools.find((t) => t.name === name);
    if (!tool) throw new Error(`A ferramenta "${name}" não existe neste servidor MCP.`);
    if (!tool.readOnly) throw new Error(`A ferramenta "${name}" é de escrita e não está liberada.`);
    return tool;
  }

  const source: DataSource = {
    name: config.name ?? "mcp",
    sourceId: config.sourceId,
    kind: "mcp",
    auth: config.auth,
    scopes: config.scope ? config.scope.split(/\s+/).filter(Boolean) : undefined,
    simulated: false,
    sql: false,
    isConnected: config.auth === "oauth" ? () => oauthIsConnected(config.url) : async () => true,
    oauth:
      config.auth === "oauth"
        ? {
            start: () => startOAuth(config.url, config.redirectUrl ?? LEGACY_OAUTH_REDIRECT_URL, config.scope),
            finish: (code, state) => finishOAuth(config.url, config.redirectUrl ?? LEGACY_OAUTH_REDIRECT_URL, code, state, config.scope),
            disconnect: async () => {
              await source.close?.();
              await disconnectOAuth(config.url, config.redirectUrl ?? LEGACY_OAUTH_REDIRECT_URL);
            },
            connected: () => oauthIsConnected(config.url),
          }
        : undefined,
    async describe() {
      const { tools, instructions } = await discover();
      const read = tools.filter((t) => t.readOnly);
      const catalog = read
        .map((t) => `- ${t.name}${t.queryCapable ? " (alimenta dashboards)" : ""}: ${t.description.slice(0, 900)}`)
        .join("\n");
      return `FONTE: servidor MCP em ${hostOf(config.url)}. Somente ferramentas de leitura estão liberadas.

${instructions ? `INSTRUÇÕES DO SERVIDOR:\n${instructions}\n\n` : ""}FERRAMENTAS DE LEITURA DISPONÍVEIS:
${catalog || "(nenhuma)"}

Para publicar uma dashboard, use publish_dashboard com queries no formato {id, title, tool, args}, onde "tool" é uma das ferramentas marcadas como "alimenta dashboards". Dentro de args, use {"$param":"nome"} no lugar de um valor de filtro. Não escreva {{nome}} em args de ferramentas MCP.`;
    },
    async listTools() {
      return (await discover()).tools;
    },
    async callTool(name, args, maxRows = 100, signal?: AbortSignal): Promise<ToolResult> {
      await toolFor(name);
      const c = await connect();
      const timeoutMs = config.callTimeoutMs ?? MCP_CALL_TIMEOUT_MS;
      const timeout = AbortSignal.timeout(timeoutMs);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const raw = await c.callTool({ name, arguments: args }, undefined, { signal: requestSignal });
        return normalizeToolResult(raw, maxRows);
      } catch (error) {
        if (timeout.aborted && !signal?.aborted) {
          throw new Error(`A ferramenta "${name}" demorou mais de ${Math.max(1, Math.round(timeoutMs / 1000))}s e foi interrompida. Tente um recorte menor.`);
        }
        throw error;
      }
    },
    async runQuery(def: QueryDef, params): Promise<QueryResult> {
      const tool = await toolFor(def.tool);
      if (!tool.queryCapable) throw new Error(`A ferramenta "${def.tool}" não pode alimentar dashboards.`);
      const resolved = resolveParamRefs(def.args, params) as Record<string, unknown>;
      const result = await source.callTool(def.tool, resolved, 500);
      if (!result.tabular) throw new Error(`A ferramenta "${def.tool}" não devolveu linhas.`);
      return { columns: result.columns, rows: result.rows, truncated: result.truncated };
    },
    async probe() {
      const { tools, instructions } = await discover(true);
      return { ok: true, instructions, tools: tools.filter((t) => t.readOnly).length };
    },
    async close() {
      await client?.close().catch(() => undefined);
      client = null;
      cache = null;
    },
  };
  return source;
}
