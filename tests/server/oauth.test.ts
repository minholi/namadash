import { beforeAll, describe, expect, it } from "vitest";
import { decrypt, encrypt } from "../../server/crypto";
import { migrateDb } from "../../server/db";
import { OAUTH_REDIRECT_URL, disconnectOAuth, finishOAuth, oauthIsConnected } from "../../server/sources/oauth";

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
  it("usa o callback do app", () => {
    expect(OAUTH_REDIRECT_URL).toBe("http://localhost:5173/api/source/callback");
  });

  it("começa desconectado e aceita desconectar sem erro", async () => {
    const url = "https://metabase.example.com/api/metabase-mcp";
    expect(await oauthIsConnected(url)).toBe(false);
    await expect(disconnectOAuth(url)).resolves.toBeUndefined();
  });

  it("recusa callback com state inválido antes de falar com o provedor", async () => {
    await expect(finishOAuth("https://metabase.example.com/api/metabase-mcp", "code", "state-errado")).rejects.toThrow(/inválido/);
  });
});
