import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";
import { clearAccountCache, reconcileAuthIdentity, resetAuthIdentityForTest } from "../../src/lib/queryCache";

function clientWithAccountData() {
  const client = new QueryClient();
  client.setQueryData(["auth"], { user: { id: "a" }, hasUsers: true });
  client.setQueryData(["config"], { name: "namadash" });
  client.setQueryData(["conversations"], [{ id: "conv-a" }]);
  client.setQueryData(["users"], [{ email: "a@example.com" }]);
  client.setQueryData(["audit", 100], [{ action: "auth.login" }]);
  return client;
}

beforeEach(resetAuthIdentityForTest);

describe("cache por identidade", () => {
  it("remove os dados da conta e preserva auth/config", () => {
    const client = clientWithAccountData();
    clearAccountCache(client);
    expect(client.getQueryData(["auth"])).toBeTruthy();
    expect(client.getQueryData(["config"])).toBeTruthy();
    expect(client.getQueryData(["conversations"])).toBeUndefined();
    expect(client.getQueryData(["users"])).toBeUndefined();
    expect(client.getQueryData(["audit", 100])).toBeUndefined();
  });

  it("não limpa na primeira identidade, mas limpa na troca", () => {
    const client = clientWithAccountData();
    reconcileAuthIdentity(client, "a");
    expect(client.getQueryData(["users"])).toBeTruthy();
    client.setQueryData(["users"], [{ email: "a@example.com" }]);
    reconcileAuthIdentity(client, "b");
    expect(client.getQueryData(["users"])).toBeUndefined();
    expect(client.getQueryData(["conversations"])).toBeUndefined();
  });

  it("trata a perda de sessão (null) como troca de identidade", () => {
    const client = clientWithAccountData();
    reconcileAuthIdentity(client, "a");
    client.setQueryData(["conversations"], [{ id: "conv-a" }]);
    reconcileAuthIdentity(client, null);
    expect(client.getQueryData(["conversations"])).toBeUndefined();
  });
});
