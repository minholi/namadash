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
      source: { kind: string; connected: boolean };
    };
    expect(body.name).toBe("namadash");
    expect(typeof body.demo).toBe("boolean");
    expect(body.database).toBe("pglite");
    expect(body.source.kind).toBe("simulated");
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
    const body = (await res.json()) as { kind: string; connected: boolean; tools: { name: string; readOnly: boolean }[] };
    expect(body.kind).toBe("simulated");
    expect(body.connected).toBe(true);
    expect(body.tools.map((t) => t.name)).toContain("run_query");
    expect(body.tools.every((t) => t.readOnly)).toBe(true);
  });

  it("testa a conexão da fonte", async () => {
    const res = await app.request("/api/source/probe", { method: "POST" });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, tools: 2 });
  });
});
