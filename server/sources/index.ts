import { createMcpSource } from "./mcp";
import { simulated } from "./simulated";
import type { DataSource } from "./sql";

export const METABASE_READ_TOOLS = [
  "search",
  "browse_data",
  "browse_collection",
  "get_content",
  "get_parameter_values",
  "glossary",
  "learn",
  "execute_query",
  "execute_sql",
  "run_saved_question",
];

export const METABASE_QUERY_TOOLS = ["execute_query", "execute_sql", "run_saved_question"];

function listOf(value: string | undefined): string[] | undefined {
  const items = (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length ? items : undefined;
}

function headersOf(value: string | undefined): Record<string, string> | undefined {
  if (!value?.trim()) return undefined;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("não é um objeto");
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)]));
  } catch {
    console.warn("MCP_HEADERS não é um JSON de objeto válido; o cabeçalho foi ignorado.");
    return undefined;
  }
}

export function createDataSource(): DataSource {
  const requested = (process.env.DATA_SOURCE ?? "simulated").trim().toLowerCase();
  if (requested !== "mcp") return simulated;

  const url = process.env.MCP_URL?.trim();
  if (!url) {
    console.warn("DATA_SOURCE=mcp sem MCP_URL: usando os dados simulados.");
    return simulated;
  }
  const profile = (process.env.MCP_PROFILE ?? "auto").trim().toLowerCase();
  const metabase = profile === "metabase";
  const transport = (process.env.MCP_TRANSPORT ?? "http").trim().toLowerCase();
  if (transport !== "http") {
    console.warn(`MCP_TRANSPORT="${transport}" ainda não está implementado; usando HTTP.`);
  }
  const rawAuth = (process.env.MCP_AUTH ?? (metabase ? "oauth" : "none")).trim().toLowerCase();
  if (!["none", "bearer", "oauth"].includes(rawAuth)) {
    console.warn(`MCP_AUTH="${rawAuth}" não é válido; usando "none".`);
  }
  const auth = (["none", "bearer", "oauth"].includes(rawAuth) ? rawAuth : "none") as "none" | "bearer" | "oauth";
  if (metabase && auth !== "oauth") {
    console.warn("O MCP do Metabase só aceita OAuth; MCP_AUTH deveria ser oauth.");
  }
  return createMcpSource({
    url,
    auth,
    token: process.env.MCP_TOKEN,
    headers: headersOf(process.env.MCP_HEADERS),
    readTools: listOf(process.env.MCP_READ_TOOLS) ?? (metabase ? METABASE_READ_TOOLS : undefined),
    queryTools: listOf(process.env.MCP_QUERY_TOOLS) ?? (metabase ? METABASE_QUERY_TOOLS : undefined),
    scope: process.env.MCP_SCOPES,
    name: profile === "auto" ? "mcp" : profile,
  });
}

export const dataSource: DataSource = createDataSource();

export { createMcpSource, simulated };
export { assertReadOnly, bindParams, placeholdersOf, paramRefsOf, resolveParamRefs, NotConnectedError } from "./sql";
export type { DataSource, QueryResult, ToolInfo, ToolResult } from "./sql";
