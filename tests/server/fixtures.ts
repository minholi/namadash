import { createApp } from "../../server/app";
import { db, migrateDb } from "../../server/db";
import { conversations } from "../../server/schema";

// Helpers dos testes que usam banco. Cada arquivo roda com um banco vazio em memória (ver vitest.config.ts).

export const USER = "local";

let migrated: Promise<void> | null = null;
export const setupDb = () => (migrated ??= migrateDb());

/** A API do app, chamada como o navegador faria (v1 não tem autenticação). */
export const app = createApp();
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as Record<string, any> | null;
  return { status: res.status, body: json ?? {}, headers: res.headers };
}

export async function newConversation() {
  const [conv] = await db.insert(conversations).values({ ownerId: USER }).returning();
  return conv.id;
}

/** Uma dashboard pequena e completa sobre os dados simulados, com um filtro. */
export const SAMPLE = {
  title: "Pedidos (teste)",
  params: [{ name: "canal", label: "Canal", type: "select", default: "", options: ["Orgânico", "Parcerias"] }],
  queries: [
    {
      id: "totais",
      title: "Totais",
      sql: "select count(*) as pedidos from demo.pedidos where ({{canal}}::text = '' or canal = {{canal}}::text)",
    },
  ],
  components: [
    { id: "root", component: "Column", children: ["k1"] },
    { id: "k1", component: "Stat", label: "Pedidos", value: { "@path": "/data/totais/0/pedidos" }, format: "number" },
  ],
};
