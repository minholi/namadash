import { existsSync } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";

// Backup do PGlite em um tar.gz. Rode com o app parado (Ctrl+C) para o banco não estar aberto.

const dir = resolve(process.env.PGLITE_DIR || "./.data/pglite");
const isDefault = !process.env.PGLITE_DIR || dir === resolve("./.data/pglite");

async function appRunning() {
  try {
    const res = await fetch("http://127.0.0.1:8787/api/health", { signal: AbortSignal.timeout(800) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  if (!existsSync(dir)) {
    console.error(`Banco não encontrado em ${dir}.`);
    process.exit(1);
  }
  if (isDefault && (await appRunning())) {
    console.error("O app está rodando. Pare com Ctrl+C antes de fazer o backup, para o PGlite fechar direito.");
    process.exit(1);
  }

  const db = new PGlite(dir);
  await db.waitReady;
  const blob = await db.dumpDataDir("gzip");
  const bytes = Buffer.from(await blob.arrayBuffer());
  await db.close();

  const outDir = resolve("./.data/backups");
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = resolve(outDir, `namadash-${stamp}.tar.gz`);
  await writeFile(file, bytes);
  const size = (await stat(file)).size;
  console.log(`Backup salvo em ${file} (${(size / 1024 / 1024).toFixed(1)} MB).`);
  process.exit(0);
}

void main();
