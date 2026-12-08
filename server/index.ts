import "./env";
import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app";
import { closeDb, migrateDb } from "./db";
import { healthState } from "./health";
import { logger } from "./logger";
import { bootstrapSources, closeAllSources } from "./sources";

const production = process.env.NODE_ENV === "production";
// Publicado: a plataforma define PORT (8080). Local: a API usa 8787, para onde o Vite encaminha /api.
const port = production ? Number(process.env.PORT ?? 8080) : Number(process.env.API_PORT ?? 8787);

const app = createApp();

if (production) {
  app.use(
    "/*",
    serveStatic({
      root: "./dist",
      onFound: (filePath, c) => {
        if (filePath.endsWith("sw.js") || filePath.endsWith("manifest.webmanifest")) {
          c.header("Cache-Control", "no-cache");
        }
      },
    }),
  );
  const indexHtml = readFileSync("./dist/index.html", "utf-8");
  app.get("*", (c) => c.html(indexHtml));
}

await migrateDb();
await bootstrapSources();
const server = serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () => {
  logger.info({ port }, "servidor ouvindo");
});

// Encerramento gracioso: primeiro fica "não saudável", continua atendendo por alguns segundos
// e só então fecha, para o proxy trocar o tráfego sem derrubar requisições em andamento.
const DRAIN_MS = production ? 18_000 : 0;

function shutdown(signal: string) {
  logger.info({ signal }, "encerrando");
  healthState.draining = true;
  setTimeout(() => {
    server.close(async () => {
      await Promise.allSettled([closeAllSources(), closeDb()]);
      process.exit(0);
    });
    // Rede de segurança se alguma conexão ficar presa; o fechamento normal do banco já aconteceu acima.
    setTimeout(() => process.exit(0), 15_000).unref();
  }, DRAIN_MS);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
