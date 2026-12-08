import { Scalar } from "@scalar/hono-api-reference";
import { OpenAPIHono } from "@hono/zod-openapi";
import { HTTPException } from "hono/http-exception";
import { getSessionUser, sessionToken, testUser } from "./auth";
import { clientIp, logAudit } from "./audit";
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
    c.header("x-request-id", requestId);

    let user = await getSessionUser(sessionToken(c));
    if (!user && process.env.NODE_ENV !== "production" && process.env.AUTH_TEST_BYPASS === "1") user = testUser();
    c.set("user", user);

    const path = c.req.path;
    const publicPath =
      path === "/api/health" ||
      path === "/api/config" ||
      path === "/api/openapi.json" ||
      path === "/api/docs" ||
      path === "/api/auth/me" ||
      path === "/api/auth/register" ||
      path === "/api/auth/login" ||
      path === "/api/auth/logout" ||
      /^\/api\/invites\/[^/]+$/.test(path) ||
      /^\/api\/invites\/[^/]+\/accept$/.test(path) ||
      /^\/api\/public\/dashboards\/[^/]+$/.test(path) ||
      path === "/api/source/callback" ||
      /^\/api\/sources\/[^/]+\/oauth\/callback$/.test(path);

    if (!user && !publicPath) {
      logger.info({ requestId, method: c.req.method, path, status: 401, durationMs: 0 }, "http");
      return c.json({ error: "Faça login para continuar." }, 401);
    }

    const method = c.req.method;
    const adminOnly =
      ((path === "/api/source" || path.startsWith("/api/source/")) && path !== "/api/source/callback") ||
      (method !== "GET" && /^\/api\/sources\/[^/]+\/(probe|connect|disconnect)$/.test(path)) ||
      (method !== "GET" && /^\/api\/sources\/[^/]+\/dictionaries/.test(path)) ||
      (method === "POST" && path === "/api/sources") ||
      (method !== "GET" && /^\/api\/sources\/[^/]+$/.test(path)) ||
      path === "/api/users" ||
      path.startsWith("/api/users/") ||
      path === "/api/admin/usage" ||
      path.startsWith("/api/admin/") ||
      path === "/api/audit" ||
      path.startsWith("/api/audit/") ||
      (method === "POST" && path === "/api/invites");
    if (adminOnly && user?.role !== "admin") {
      logger.info({ requestId, method, path, status: 403, durationMs: 0 }, "http");
      return c.json({ error: "Apenas administradores podem acessar esta área." }, 403);
    }

    const startedAt = performance.now();
    await next();

    if (user && method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && path !== "/api/auth/login") {
      await logAudit({
        actorId: user.id,
        actorEmail: user.email,
        action: `${method} ${path}`,
        method,
        path,
        status: c.res.status,
        ip: clientIp(c.req.raw.headers),
      });
    }

    logger.info(
      {
        requestId,
        method: c.req.method,
        path,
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
