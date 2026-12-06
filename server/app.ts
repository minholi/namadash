import { Scalar } from "@scalar/hono-api-reference";
import { OpenAPIHono } from "@hono/zod-openapi";
import { HTTPException } from "hono/http-exception";
import { currentUser } from "./auth";
import { logger } from "./logger";
import { APP_NAME, APP_VERSION } from "./meta";
import { api } from "./routes";
import type { AppEnv } from "./types";

export function createApp() {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (result.success) return;
      return c.json(
        {
          error: "Dados inválidos.",
          issues: result.error.issues.map((issue) => ({
            campo: issue.path.join(".") || "(raiz)",
            mensagem: issue.message,
          })),
        },
        422,
      );
    },
  });

  app.use("/api/*", async (c, next) => {
    const requestId = c.req.header("x-request-id")?.slice(0, 120) || crypto.randomUUID();
    c.set("requestId", requestId);
    c.set("user", currentUser(c));
    c.header("x-request-id", requestId);

    const startedAt = performance.now();
    await next();
    logger.info(
      {
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "http",
    );
  });

  app.route("/api", api);

  app.doc("/api/openapi.json", {
    openapi: "3.1.0",
    info: {
      title: "namadash API",
      version: APP_VERSION,
      description: "API do namadash: conversas, dashboards e fontes de dados MCP.",
    },
    servers: [{ url: "/" }],
  });

  app.get(
    "/api/docs",
    Scalar({
      url: "/api/openapi.json",
      pageTitle: `${APP_NAME} — API`,
      theme: "saturn",
    }),
  );

  app.notFound((c) => c.json({ error: "Não encontrado." }, 404));

  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    logger.error(
      {
        requestId: c.get("requestId") ?? "desconhecido",
        message: error.message,
        stack: error.stack,
      },
      "erro não tratado",
    );
    return c.json({ error: "Erro interno." }, 500);
  });

  return app;
}
