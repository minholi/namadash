import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { currentUser } from "./auth";
import { healthState } from "./health";
import { APP_NAME, APP_VERSION } from "./meta";
import type { AppEnv } from "./types";

export const api = new OpenAPIHono<AppEnv>({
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

const HealthSchema = z
  .object({
    ok: z.boolean(),
    draining: z.boolean().optional(),
  })
  .openapi("Health");

const MeSchema = z
  .object({
    id: z.string(),
    name: z.string(),
  })
  .openapi("Me");

const ConfigSchema = z
  .object({
    name: z.string(),
    version: z.string(),
    demo: z.boolean(),
    database: z.enum(["pglite", "postgres"]),
    source: z.object({
      kind: z.enum(["simulated", "mcp"]),
      profile: z.string(),
      configured: z.boolean(),
      connected: z.boolean(),
    }),
  })
  .openapi("Config");

const sourceKind = (): "simulated" | "mcp" => {
  const value = (process.env.DATA_SOURCE ?? "simulated").trim().toLowerCase();
  return value === "mcp" ? "mcp" : "simulated";
};

const healthRoute = createRoute({
  method: "get",
  path: "/health",
  tags: ["Sistema"],
  summary: "Estado do processo",
  responses: {
    200: {
      description: "O processo está pronto para receber tráfego.",
      content: { "application/json": { schema: HealthSchema } },
    },
    503: {
      description: "O processo está sendo encerrado e não deve receber novas requisições.",
      content: { "application/json": { schema: HealthSchema } },
    },
  },
});

api.openapi(healthRoute, (c) => {
  if (healthState.draining) return c.json({ ok: false, draining: true }, 503);
  return c.json({ ok: true, draining: false }, 200);
});

const meRoute = createRoute({
  method: "get",
  path: "/me",
  tags: ["Sistema"],
  summary: "Pessoa que está usando o app",
  responses: {
    200: {
      description: "Usuário atual da aplicação.",
      content: { "application/json": { schema: MeSchema } },
    },
  },
});

api.openapi(meRoute, (c) => {
  const user = currentUser(c);
  return c.json(user, 200);
});

const configRoute = createRoute({
  method: "get",
  path: "/config",
  tags: ["Sistema"],
  summary: "Configuração visível para a tela",
  responses: {
    200: {
      description: "Configuração pública da aplicação.",
      content: { "application/json": { schema: ConfigSchema } },
    },
  },
});

api.openapi(configRoute, (c) => {
  const kind = sourceKind();
  return c.json(
    {
      name: APP_NAME,
      version: APP_VERSION,
      demo: !process.env.OPENAI_API_KEY,
      database: (process.env.DATABASE_URL ? "postgres" : "pglite") as "postgres" | "pglite",
      source: {
        kind,
        profile: (process.env.MCP_PROFILE ?? "auto").trim().toLowerCase(),
        configured: kind === "simulated" || Boolean(process.env.MCP_URL),
        connected: kind === "simulated" || Boolean(process.env.MCP_TOKEN),
      },
    },
    200,
  );
});
