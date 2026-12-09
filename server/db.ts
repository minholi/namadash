import { mkdirSync } from "node:fs";
import { logger } from "./logger";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzleLite } from "drizzle-orm/pglite";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { migrate as migratePg } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema";

// Publicado: PostgreSQL de verdade (DATABASE_URL definida pelo ambiente).
// Local: PGlite, um PostgreSQL dentro do processo, com dados em ./.data.
const url = process.env.DATABASE_URL;
const migrationsFolder = "./drizzle";

/** Fecha o cliente do banco no encerramento; sem isso o PGlite pode ser morto no meio de uma escrita. */
let closeFn: (() => Promise<void>) | null = null;

function warnIfPlaintextDatabase(connection: string) {
  try {
    const parsed = new URL(connection);
    const local = ["localhost", "127.0.0.1", "::1", "db"].includes(parsed.hostname);
    if (!local && !parsed.searchParams.has("sslmode") && process.env.DATABASE_SSL !== "require") {
      logger.warn(
        { host: parsed.hostname },
        "DATABASE_URL remota sem sslmode; configure sslmode=require ou verify-full para criptografar a conexão",
      );
    }
  } catch {
    // URL inválida: o postgres.js devolve o erro de conexão.
  }
}

function connect() {
  if (url) {
    warnIfPlaintextDatabase(url);
    const client = postgres(url, { max: 5, idle_timeout: 120 });
    closeFn = () => client.end({ timeout: 5 });
    return drizzlePg(client, { schema });
  }
  if (process.env.NODE_ENV === "production") {
    console.warn("DATABASE_URL não definida: usando banco local temporário (os dados somem ao reiniciar).");
  }
  const dir = process.env.PGLITE_DIR || "./.data/pglite";
  if (!dir.startsWith("memory://")) mkdirSync("./.data", { recursive: true });
  const lite = new PGlite(dir);
  closeFn = () => lite.close();
  return drizzleLite(lite, { schema }) as unknown as ReturnType<typeof drizzlePg<typeof schema>>;
}

export const db = connect();

export async function migrateDb() {
  if (url) await migratePg(db, { migrationsFolder });
  else await migrateLite(db as never, { migrationsFolder });
}

export async function closeDb() {
  const close = closeFn;
  closeFn = null;
  if (close) await close();
}
