import { beforeAll, describe, expect, it } from "vitest";
import { decrypt, encrypt } from "../../server/crypto";
import { db, migrateDb } from "../../server/db";
import { mcpClients, mcpConnections } from "../../server/schema";
import { eq } from "drizzle-orm";
import { LEGACY_OAUTH_REDIRECT_URL, disconnectOAuth, finishOAuth, oauthIsConnected, oauthRedirectUrl } from "../../server/sources/oauth";

beforeAll(async () => {
  await migrateDb();
});

describe("criptografia dos tokens", () => {
  it("ida e volta sem guardar o texto original", () => {
    const secret = JSON.stringify({ access_token: "abc", refresh_token: "def" });
    const payload = encrypt(secret);
    expect(payload).not.toContain("abc");
    expect(decrypt(payload)).toBe(secret);
  });
});

describe("OAuth", () => {
  it("usa o callback antigo para a fonte semeada e um callback por fonte nova", () => {
    expect(LEGACY_OAUTH_REDIRECT_URL).toBe("http://localhost:5173/api/source/callback");
    expect(oauthRedirectUrl("00000000-0000-4000-8000-000000000002")).toBe(
      "http://localhost:5173/api/sources/00000000-0000-4000-8000-000000000002/oauth/callback",
    );
  });

  it("começa desconectado e aceita desconectar sem erro", async () => {
    const url = "https://metabase.example.com/api/metabase-mcp";
    expect(await oauthIsConnected(url)).toBe(false);
    await expect(disconnectOAuth(url)).resolves.toBeUndefined();
  });

  it("esquece o registro do cliente ao desconectar, para reconectar do zero", async () => {
    const url = "https://reconnect.example.com/mcp";
    const redirect = oauthRedirectUrl("00000000-0000-4000-8000-000000000009");
    await db.insert(mcpClients).values({ redirectUrl: redirect, data: encrypt(JSON.stringify({ client_id: "cliente-antigo" })) });
    await disconnectOAuth(url, redirect);
    const rows = await db.select().from(mcpClients).where(eq(mcpClients.redirectUrl, redirect));
    expect(rows).toHaveLength(0);
  });

  it("revoga a conexão e ignora os tokens antigos", async () => {
    const url = "https://revoked.example.com/mcp";
    await db.insert(mcpConnections).values({
      sourceUrl: url,
      data: encrypt(JSON.stringify({ tokens: { access_token: "antigo", token_type: "Bearer" } })),
    });
    expect(await oauthIsConnected(url)).toBe(true);
    await disconnectOAuth(url);
    expect(await oauthIsConnected(url)).toBe(false);
    const [row] = await db.select().from(mcpConnections).where(eq(mcpConnections.sourceUrl, url));
    expect(row?.revokedAt).not.toBeNull();
  });

  it("recusa callback com state inválido antes de falar com o provedor", async () => {
    await expect(
      finishOAuth("https://metabase.example.com/api/metabase-mcp", LEGACY_OAUTH_REDIRECT_URL, "code", "state-errado"),
    ).rejects.toThrow(/inválido/);
  });
});
