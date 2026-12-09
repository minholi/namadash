import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { decrypt, encrypt } from "../crypto";
import { db } from "../db";
import { mcpClients, mcpConnections } from "../schema";

// OAuth do Metabase (e de qualquer MCP que use OAuth): descoberta, registro dinâmico, PKCE e
// consentimento no navegador. Os tokens ficam criptografados em mcp_connections, uma linha por URL.

const PUBLIC_URL = (process.env.PUBLIC_URL ?? "http://localhost:5173").replace(/\/$/, "");
export const LEGACY_OAUTH_REDIRECT_URL = `${PUBLIC_URL}/api/source/callback`;
export function oauthRedirectUrl(sourceId: string) {
  return `${PUBLIC_URL}/api/sources/${sourceId}/oauth/callback`;
}

/** Somente leitura: conteúdo, consultas e SQL nativo. Nada de escrita nem entregas. */
export const METABASE_SCOPES = process.env.MCP_SCOPES ?? "agent:content:read agent:query:run agent:sql:run";

type Saved = {
  tokens?: OAuthTokens;
  /** Versão da linha no banco (não é gravada no JSON). */
  generation?: number;
  /** Compatibilidade com o formato antigo de um único login pendente. */
  verifier?: string;
  state?: string;
  /** Logins pendentes por state; permite reconectar em outra aba sem invalidar a primeira. */
  pending?: Record<string, string>;
};

async function load(sourceUrl: string): Promise<Saved> {
  const [row] = await db.select().from(mcpConnections).where(eq(mcpConnections.sourceUrl, sourceUrl));
  if (!row || row.revokedAt) return {};
  try {
    const parsed = JSON.parse(decrypt(row.data)) as Saved;
    return { ...parsed, generation: row.generation };
  } catch {
    return {}; // chave trocada ou dado ilegível: trata como não conectado
  }
}

// Serializa o ciclo ler-alterar-gravar por fonte: dois callbacks do provedor não podem
// sobrescrever um ao outro com a mesma geração lida.
const saveQueues = new Map<string, Promise<void>>();

async function save(sourceUrl: string, change: Partial<Saved>) {
  const previous = saveQueues.get(sourceUrl) ?? Promise.resolve();
  const task = previous.catch(() => {}).then(async () => {
    const current = await load(sourceUrl);
    const generation = current.generation ?? 0;
    const { generation: _generation, ...rest } = current;
    const data = encrypt(JSON.stringify({ ...rest, ...change }));
    await db
      .insert(mcpConnections)
      .values({ sourceUrl, data, generation })
      .onConflictDoUpdate({
        target: mcpConnections.sourceUrl,
        set: { data, updatedAt: new Date(), generation: sql`${mcpConnections.generation} + 1` },
        setWhere: eq(mcpConnections.generation, generation),
      });
  });
  saveQueues.set(sourceUrl, task);
  try {
    await task;
  } finally {
    if (saveQueues.get(sourceUrl) === task) saveQueues.delete(sourceUrl);
  }
}

/** Inicia um novo consentimento: limpa o tombstone e incrementa a geração. */
async function beginOAuth(sourceUrl: string) {
  await db
    .insert(mcpConnections)
    .values({ sourceUrl, data: encrypt("{}"), generation: 1, revokedAt: null })
    .onConflictDoUpdate({
      target: mcpConnections.sourceUrl,
      set: { data: encrypt("{}"), generation: sql`${mcpConnections.generation} + 1`, revokedAt: null, updatedAt: new Date() },
    });
}

class SourceProvider implements OAuthClientProvider {
  authorizationUrl: URL | null = null;
  private lastState: string | null = null;
  private callbackState: string | null = null;
  private verifierOverride: string | null = null;

  constructor(
    private readonly sourceUrl: string,
    private readonly redirectUrlValue: string,
    private readonly scope: string,
  ) {}

  get redirectUrl() {
    return this.redirectUrlValue;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "namadash",
      redirect_uris: [this.redirectUrlValue],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      ...(this.scope ? { scope: this.scope } : {}),
    };
  }

  async state() {
    const state = randomBytes(24).toString("hex");
    this.lastState = state;
    const saved = await load(this.sourceUrl);
    const pending = { ...(saved.pending ?? {}), [state]: "" };
    const keys = Object.keys(pending);
    while (keys.length > 10) delete pending[keys.shift()!];
    await save(this.sourceUrl, { pending });
    return state;
  }

  /** O callback sabe qual state voltou; o verifier correspondente fica isolado por login. */
  useCallbackState(state: string, verifier: string) {
    this.callbackState = state;
    this.verifierOverride = verifier;
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    const [row] = await db.select().from(mcpClients).where(eq(mcpClients.redirectUrl, this.redirectUrlValue));
    if (!row) return undefined;
    try {
      return JSON.parse(decrypt(row.data)) as OAuthClientInformationMixed;
    } catch {
      return undefined;
    }
  }

  async saveClientInformation(info: OAuthClientInformationMixed) {
    const data = encrypt(JSON.stringify(info));
    await db
      .insert(mcpClients)
      .values({ redirectUrl: this.redirectUrlValue, data })
      .onConflictDoUpdate({ target: mcpClients.redirectUrl, set: { data } });
  }

  async tokens() {
    return (await load(this.sourceUrl)).tokens;
  }

  async saveTokens(tokens: OAuthTokens) {
    await save(this.sourceUrl, { tokens });
  }

  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }

  async saveCodeVerifier(verifier: string) {
    if (this.lastState) {
      const saved = await load(this.sourceUrl);
      const pending = { ...(saved.pending ?? {}), [this.lastState]: verifier };
      await save(this.sourceUrl, { pending });
    } else {
      await save(this.sourceUrl, { verifier });
    }
  }

  async codeVerifier() {
    if (this.verifierOverride) return this.verifierOverride;
    const saved = await load(this.sourceUrl);
    if (this.callbackState && saved.pending?.[this.callbackState]) return saved.pending[this.callbackState];
    if (saved.verifier) return saved.verifier;
    throw new Error("O login OAuth não foi iniciado.");
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "all" || scope === "tokens") await save(this.sourceUrl, { tokens: undefined });
    if (scope === "all" || scope === "verifier") await save(this.sourceUrl, { verifier: undefined, state: undefined, pending: undefined });
    if (scope === "all" || scope === "client") {
      await db.delete(mcpClients).where(eq(mcpClients.redirectUrl, this.redirectUrlValue));
    }
  }
}

/** Inicia o consentimento e devolve a URL para a qual o navegador deve ir. */
export async function startOAuth(sourceUrl: string, redirectUrl: string, scope = METABASE_SCOPES): Promise<string> {
  await beginOAuth(sourceUrl);
  const provider = new SourceProvider(sourceUrl, redirectUrl, scope);
  let result: Awaited<ReturnType<typeof auth>>;
  try {
    result = await auth(provider, { serverUrl: sourceUrl, scope });
  } catch (e) {
    // O SDK pode sinalizar "precisa de autorização" via exceção, mas já deixou a URL pronta.
    if (provider.authorizationUrl) return provider.authorizationUrl.toString();
    throw e;
  }
  if (result === "AUTHORIZED") throw new Error("A fonte já está conectada.");
  if (!provider.authorizationUrl) throw new Error("O servidor OAuth não devolveu a página de login.");
  return provider.authorizationUrl.toString();
}

/** Conclui o consentimento quando o navegador volta com code + state. */
export async function finishOAuth(sourceUrl: string, redirectUrl: string, code: string, state: string, scope = METABASE_SCOPES): Promise<void> {
  const saved = await load(sourceUrl);
  const verifier = saved.pending?.[state] ?? (saved.state === state ? saved.verifier : undefined);
  if (!verifier) throw new Error("Pedido de login inválido ou vencido. Tente conectar de novo.");
  const provider = new SourceProvider(sourceUrl, redirectUrl, scope);
  provider.useCallbackState(state, verifier);
  const result = await auth(provider, { serverUrl: sourceUrl, authorizationCode: code, scope });
  if (result !== "AUTHORIZED") throw new Error("O login OAuth não foi concluído.");
  const pending = { ...(saved.pending ?? {}) };
  delete pending[state];
  await save(sourceUrl, {
    pending: Object.keys(pending).length ? pending : undefined,
    state: undefined,
    verifier: undefined,
  });
}

/** Transporte HTTP já com o provedor OAuth que lê/renova os tokens guardados. */
export function createOAuthTransport(
  sourceUrl: string,
  redirectUrl: string,
  scope = METABASE_SCOPES,
  headers?: Record<string, string>,
) {
  const provider = new SourceProvider(sourceUrl, redirectUrl, scope);
  const requestInit = headers && Object.keys(headers).length ? { headers } : undefined;
  return {
    provider,
    transport: new StreamableHTTPClientTransport(new URL(sourceUrl), { authProvider: provider, ...(requestInit ? { requestInit } : {}) }),
  };
}

export async function oauthIsConnected(sourceUrl: string): Promise<boolean> {
  return Boolean((await load(sourceUrl)).tokens);
}

export async function disconnectOAuth(sourceUrl: string, redirectUrl?: string): Promise<void> {
  await db
    .update(mcpConnections)
    .set({ revokedAt: new Date(), generation: sql`${mcpConnections.generation} + 1`, data: encrypt("{}"), updatedAt: new Date() })
    .where(eq(mcpConnections.sourceUrl, sourceUrl));
  if (redirectUrl) await forgetOAuthClient(redirectUrl);
}

/** Esquece o registro dinâmico do cliente; o próximo login registra de novo. */
export async function forgetOAuthClient(redirectUrl: string): Promise<void> {
  await db.delete(mcpClients).where(eq(mcpClients.redirectUrl, redirectUrl));
}
