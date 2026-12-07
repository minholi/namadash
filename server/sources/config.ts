import { decrypt, encrypt } from "../crypto";
import { dataSources, type SourceAuth } from "../schema";
import { createMcpSource } from "./mcp";
import { LEGACY_OAUTH_REDIRECT_URL, METABASE_SCOPES, oauthRedirectUrl } from "./oauth";
import { simulated } from "./simulated";
import type { DataSource } from "./sql";

export type SourceRow = typeof dataSources.$inferSelect;
export type NewSource = typeof dataSources.$inferInsert;
export type SourceSecret = { token?: string; headers?: Record<string, string> };

export const METABASE_READ = [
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
export const METABASE_QUERY = ["execute_query", "execute_sql", "run_saved_question"];

export function decodeSecret(secret: string | null | undefined): SourceSecret {
  if (!secret) return {};
  try {
    return JSON.parse(decrypt(secret)) as SourceSecret;
  } catch {
    console.warn("Segredo de fonte ilegível; tratando como vazio.");
    return {};
  }
}

export function encodeSecret(secret: SourceSecret): string | null {
  const token = secret.token?.trim();
  const headers = secret.headers && Object.keys(secret.headers).length ? secret.headers : undefined;
  if (!token && !headers) return null;
  return encrypt(JSON.stringify({ ...(token ? { token } : {}), ...(headers ? { headers } : {}) }));
}

export function defaultsFor(profile: string): { readTools?: string[]; queryTools?: string[]; scopes?: string } {
  if (profile === "metabase") return { readTools: METABASE_READ, queryTools: METABASE_QUERY, scopes: METABASE_SCOPES };
  return {};
}

/** O primeiro OAuth da fonte semeada usa o callback antigo, para preservar a conexão existente. */
export function redirectUrlFor(row: Pick<SourceRow, "id" | "origin">): string {
  return row.origin === "env" ? LEGACY_OAUTH_REDIRECT_URL : oauthRedirectUrl(row.id);
}

export function sourceFromRow(row: SourceRow): DataSource {
  if (row.kind === "simulated") return { ...simulated, name: row.name, sourceId: row.id };
  if (!row.url) throw new Error(`A fonte "${row.name}" está sem URL.`);
  const secret = decodeSecret(row.secret);
  if (row.auth === "bearer" && !secret.token) throw new Error(`A fonte "${row.name}" está sem token Bearer. Edite a fonte e informe o token.`);
  const defaults = defaultsFor(row.profile);
  return createMcpSource({
    url: row.url,
    auth: row.auth as SourceAuth,
    token: secret.token,
    headers: secret.headers,
    readTools: row.readTools ?? defaults.readTools,
    queryTools: row.queryTools ?? defaults.queryTools,
    scope: row.scopes ?? defaults.scopes,
    name: row.name,
    sourceId: row.id,
    redirectUrl: redirectUrlFor(row),
  });
}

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

/** Configuração inicial vinda do ambiente; usada uma vez para semear a primeira fonte. */
export function sourceFromEnv(): NewSource | null {
  const requested = (process.env.DATA_SOURCE ?? "simulated").trim().toLowerCase();
  const url = process.env.MCP_URL?.trim();
  if (requested !== "mcp" || !url) return null;

  const profile = (process.env.MCP_PROFILE ?? "auto").trim().toLowerCase();
  const metabase = profile === "metabase";
  const rawAuth = (process.env.MCP_AUTH ?? (metabase ? "oauth" : "none")).trim().toLowerCase();
  const auth = (["none", "bearer", "oauth"].includes(rawAuth) ? rawAuth : "none") as SourceAuth;
  const defaults = defaultsFor(profile);
  let name = profile === "auto" || profile === "mcp" ? "MCP" : profile;
  if (metabase) name = "Metabase";
  else if (name === "MCP") {
    try {
      name = new URL(url).host;
    } catch {
      // mantém "MCP"
    }
  }
  return {
    name,
    kind: "mcp",
    profile,
    url,
    auth,
    secret: encodeSecret({ token: process.env.MCP_TOKEN, headers: headersOf(process.env.MCP_HEADERS) }),
    readTools: listOf(process.env.MCP_READ_TOOLS) ?? defaults.readTools ?? null,
    queryTools: listOf(process.env.MCP_QUERY_TOOLS) ?? defaults.queryTools ?? null,
    scopes: process.env.MCP_SCOPES ?? defaults.scopes ?? null,
    enabled: true,
    origin: "env",
  };
}
