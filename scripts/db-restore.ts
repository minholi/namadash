import { existsSync } from "node:fs";
import { readFile, rename, rm } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";

// Restaura um tar.gz gerado por db:backup. Rode com o app parado.

const dir = resolve(process.env.PGLITE_DIR || "./.data/pglite");
const isDefault = !process.env.PGLITE_DIR || dir === resolve("./.data/pglite");
const file = process.argv[2] ? resolve(process.argv[2]) : null;

async function appRunning() {
  try {
    const res = await fetch("http://127.0.0.1:8787/api/health", { signal: AbortSignal.timeout(800) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  if (!file || !existsSync(file)) {
    console.error("Uso: npm run db:restore -- .data/backups/namadash-AAAA-MM-DDTHH-MM-SS.tar.gz");
    process.exit(1);
  }
  if (isDefault && (await appRunning())) {
    console.error("O app está rodando. Pare com Ctrl+C antes de restaurar.");
    process.exit(1);
  }

  const temp = `${dir}.restore-${Date.now()}`;
  if (existsSync(temp)) await rm(temp, { recursive: true, force: true });
  try {
    const bytes = await readFile(file);
    const blob = new Blob([bytes], { type: "application/gzip" });
    const db = new PGlite({ dataDir: temp, loadDataDir: blob });
    await db.waitReady;
    const check = await db.query<{ n: number }>("select count(*)::int as n from conversations");
    await db.close();
    console.log(`Backup ${basename(file)} lido: ${check.rows[0]?.n ?? "?"} conversa(s).`);
  } catch (e) {
    await rm(temp, { recursive: true, force: true });
    console.error("Não foi possível ler o backup:", e instanceof Error ? e.message : e);
    process.exit(1);
  }

  if (existsSync(dir)) {
    const old = `${dir}.before-restore-${Date.now()}`;
    await rename(dir, old);
    console.log(`Banco anterior movido para ${old}.`);
  }
  await rename(temp, dir);
  console.log(`Banco restaurado em ${dir}. Suba o app de novo com npm run dev.`);
  process.exit(0);
}

void main();
