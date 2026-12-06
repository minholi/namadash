import { createMcpSource } from "./mcp";
import { simulated } from "./simulated";
import type { DataSource } from "./sql";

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
  const transport = (process.env.MCP_TRANSPORT ?? "http").trim().toLowerCase();
  if (transport !== "http") {
    console.warn(`MCP_TRANSPORT="${transport}" ainda não está implementado; usando HTTP.`);
  }
  const auth = (process.env.MCP_AUTH ?? "none").trim().toLowerCase();
  if (!["none", "bearer", "oauth"].includes(auth)) {
    console.warn(`MCP_AUTH="${auth}" não é válido; usando "none".`);
  }
  return createMcpSource({
    url,
    auth: (["none", "bearer", "oauth"].includes(auth) ? auth : "none") as "none" | "bearer" | "oauth",
    token: process.env.MCP_TOKEN,
    headers: headersOf(process.env.MCP_HEADERS),
    readTools: listOf(process.env.MCP_READ_TOOLS),
    queryTools: listOf(process.env.MCP_QUERY_TOOLS),
    name: profile === "auto" ? "mcp" : profile,
  });
}

export const dataSource: DataSource = createDataSource();

export { createMcpSource, simulated };
export { assertReadOnly, bindParams, placeholdersOf, paramRefsOf, resolveParamRefs, NotConnectedError } from "./sql";
export type { DataSource, QueryResult, ToolInfo, ToolResult } from "./sql";
