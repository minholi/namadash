import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// Gera os tipos do front a partir do próprio contrato da API. O banco em memória evita
// abrir o PGlite local enquanto o app está rodando.
process.env.PGLITE_DIR = "memory://";

const { createApp } = await import("../server/app");
const { closeDb } = await import("../server/db");
const { default: openapiTS, astToString } = await import("openapi-typescript");

try {
  const app = createApp();
  const response = await app.request("/api/openapi.json");
  if (!response.ok) throw new Error(`OpenAPI respondeu ${response.status}.`);
  const schema = (await response.json()) as Record<string, unknown>;
  const ast = await openapiTS(schema as never);
  const output = [
    "/**",
    " * Gerado por `npm run api:types` a partir de /api/openapi.json.",
    " * Não edite à mão: rode o script depois de mudar as rotas ou os schemas.",
    " */",
    "",
    astToString(ast),
  ].join("\n");
  const target = resolve("src/lib/api-schema.d.ts");
  await writeFile(target, output, "utf8");
  console.log(`Tipos gerados em ${target}`);
} finally {
  await closeDb();
}
