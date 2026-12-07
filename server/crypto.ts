import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

// Criptografa o que não pode ficar em texto no banco (tokens OAuth do Metabase).
// Chave: MCP_TOKEN_KEY (32 bytes em base64). Em produção, é obrigatória e vem do ambiente.
// No desenvolvimento, uma chave é criada uma vez em .data/mcp-token.key (ignorado pelo git).

function loadKey(): Buffer {
  const fromEnv = process.env.MCP_TOKEN_KEY;
  if (fromEnv) {
    const key = Buffer.from(fromEnv, "base64");
    if (key.length !== 32) throw new Error("MCP_TOKEN_KEY precisa ter 32 bytes em base64 (openssl rand -base64 32).");
    return key;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("MCP_TOKEN_KEY não definida: sem ela o app não guarda os tokens OAuth.");
  }
  const file = ".data/mcp-token.key";
  if (existsSync(file)) return Buffer.from(readFileSync(file, "utf-8").trim(), "base64");
  mkdirSync(".data", { recursive: true });
  const key = randomBytes(32);
  writeFileSync(file, key.toString("base64"), { mode: 0o600 });
  return key;
}

let cached: Buffer | null = null;
const key = () => (cached ??= loadKey());

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf-8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function decrypt(payload: string): string {
  const raw = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf-8");
}
