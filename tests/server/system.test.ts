import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { migrateDb } from "../../server/db";
import { healthState } from "../../server/health";

const app = createApp();

beforeAll(async () => {
  await migrateDb();
});

describe("rotas de sistema", () => {
  it("responde o health com ok e request id", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    await expect(res.json()).resolves.toMatchObject({ ok: true });
  });

  it("ecoa um request id válido e substitui um inválido", async () => {
    const valid = await app.request("/api/health", { headers: { "x-request-id": "abc-123.DEF:4" } });
    expect(valid.headers.get("x-request-id")).toBe("abc-123.DEF:4");
    const long = "a".repeat(121);
    const invalid = await app.request("/api/health", { headers: { "x-request-id": long } });
    expect(invalid.headers.get("x-request-id")).not.toBe(long);
    expect(invalid.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
    const spaced = await app.request("/api/health", { headers: { "x-request-id": "bad id" } });
    expect(spaced.headers.get("x-request-id")).not.toBe("bad id");
  });

  it("responde 503 durante o encerramento", async () => {
    healthState.draining = true;
    const res = await app.request("/api/health");
    healthState.draining = false;
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ ok: false, draining: true });
  });

  it("devolve o usuário local", async () => {
    const res = await app.request("/api/me");
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ id: "local" });
  });

  it("devolve a configuração pública", async () => {
    const res = await app.request("/api/config");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      name: string;
      demo: boolean;
      database: string;
      source: { kind: string; auth: string; connected: boolean };
    };
    expect(body.name).toBe("namadash");
    expect(typeof body.demo).toBe("boolean");
    expect(body.database).toBe("pglite");
    expect(body.source.kind).toBe("simulated");
    expect(body.source.auth).toBe("none");
    expect(body.source.connected).toBe(true);
  });

  it("publica o OpenAPI e a documentação", async () => {
    const spec = await app.request("/api/openapi.json");
    expect(spec.status).toBe(200);
    const body = (await spec.json()) as { paths: Record<string, unknown> };
    expect(body.paths).toHaveProperty("/api/health");
    expect(body.paths).toHaveProperty("/api/me");
    expect(body.paths).toHaveProperty("/api/config");

    const docs = await app.request("/api/docs");
    expect(docs.status).toBe(200);
    expect(docs.headers.get("content-type")).toContain("text/html");
  });

  it("responde 404 em rota desconhecida da API", async () => {
    const res = await app.request("/api/nao-existe");
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: "Não encontrado." });
  });

  it("mostra a fonte simulada e as ferramentas descobertas", async () => {
    const res = await app.request("/api/source");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { kind: string; auth: string; connected: boolean; tools: { name: string; readOnly: boolean }[] };
    expect(body.kind).toBe("simulated");
    expect(body.auth).toBe("none");
    expect(body.connected).toBe(true);
    expect(body.tools.map((t) => t.name)).toContain("run_query");
    expect(body.tools.every((t) => t.readOnly)).toBe(true);
  });

  it("testa a conexão da fonte", async () => {
    const res = await app.request("/api/source/probe", { method: "POST" });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, tools: 2 });
  });

  it("não oferece OAuth para a fonte simulada", async () => {
    expect((await app.request("/api/source/connect", { method: "POST" })).status).toBe(400);
    expect((await app.request("/api/source/disconnect", { method: "POST" })).status).toBe(400);
  });

  it("volta ao app quando o callback OAuth não tem o que concluir", async () => {
    const res = await app.request("/api/source/callback");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/?fonte=erro&motivo=");
  });
});
