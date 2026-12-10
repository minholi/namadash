import type { QueryDef } from "../schema";

// Contrato comum a todas as fontes e os utilitários de SQL somente leitura.

export type QueryResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
};

/** O que uma ferramenta MCP devolve, já normalizado. `data` guarda objetos que não são tabelas. */
export type ToolResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  text?: string;
  data?: unknown;
  truncated: boolean;
  /** True quando a ferramenta devolveu uma tabela (mesmo que vazia). */
  tabular: boolean;
};

export type ToolInfo = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  queryCapable: boolean;
};

export type OAuthHandlers = {
  /** Devolve a URL de consentimento do provedor. */
  start(): Promise<string>;
  finish(code: string, state: string): Promise<void>;
  disconnect(): Promise<void>;
  connected(): Promise<boolean>;
};

export interface DataSource {
  /** Identificador da fonte no banco; usado para dicionários e OAuth. */
  sourceId?: string;
  /** Identificador curto guardado com a dashboard ("simulated", "mcp"). */
  name: string;
  kind: "simulated" | "mcp";
  /** Como a fonte se autentica; a tela usa para mostrar "Conectar". */
  auth: "none" | "bearer" | "oauth";
  /** Verdadeiro enquanto os números são fictícios. A tela mostra um aviso. */
  simulated: boolean;
  /** True quando a fonte aceita QueryDef com tool "sql" (a fonte simulada aceita). */
  sql: boolean;
  /** Se a fonte está pronta para consultar (OAuth conectado, por exemplo). */
  isConnected?(): Promise<boolean>;
  /** Ações de OAuth quando auth === "oauth". */
  oauth?: OAuthHandlers;
  /** Escopos OAuth pedidos (para o diagnóstico). */
  scopes?: string[];
  /** Texto para o prompt do modelo descrevendo o que pode ser consultado. */
  describe(): Promise<string>;
  /** Ferramentas descobertas, com classificação de leitura e de consulta. */
  listTools(): Promise<ToolInfo[]>;
  /** Executa uma ferramenta de leitura. `maxRows` limita a tabela; `signal` permite cancelar. */
  callTool(name: string, args: Record<string, unknown>, maxRows?: number, signal?: AbortSignal): Promise<ToolResult>;
  /** Reexecuta a definição de uma consulta de dashboard. */
  runQuery(def: QueryDef, params: Record<string, unknown>): Promise<QueryResult>;
  /** Testa a conexão e devolve as instruções do servidor, quando existirem. */
  probe?(): Promise<{ ok: true; instructions?: string; tools: number }>;
  close?(): Promise<void>;
}

/** Lançado quando a fonte exige uma conexão que ainda não existe. */
export class NotConnectedError extends Error {
  constructor(message = "Conecte a fonte de dados antes de consultar os números.") {
    super(message);
    this.name = "NotConnectedError";
  }
}

const FORBIDDEN =
  /\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|call|do|execute|vacuum|analyze|set|reset|listen|notify|lock|comment|merge|refresh|reindex|cluster|into|set_config|pg_notify|pg_logical_emit_message|pg_terminate_backend|pg_cancel_backend|pg_sleep|pg_sleep_for|pg_sleep_until|pg_advisory_lock|pg_advisory_lock_shared|pg_advisory_xact_lock|pg_advisory_xact_lock_shared|pg_advisory_unlock|pg_advisory_unlock_shared|pg_try_advisory_lock|pg_try_advisory_lock_shared|query_to_xml|query_to_xmlschema|pg_read_file|pg_read_binary_file|pg_stat_file|pg_ls_dir|lo_import|lo_export|lo_[a-z0-9_]+|lowrite|loread|dblink)\b/i;

/** Troca `{{nome}}` por $1, $2... e devolve os valores na ordem. */
export function bindParams(sql: string, params: Record<string, unknown>): { text: string; values: unknown[] } {
  const values: unknown[] = [];
  const index = new Map<string, number>();
  const text = sql.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_m, name: string) => {
    if (!(name in params)) throw new Error(`Parâmetro "${name}" não foi informado.`);
    let n = index.get(name);
    if (!n) {
      values.push(params[name]);
      n = values.length;
      index.set(name, n);
    }
    return `$${n}`;
  });
  return { text, values };
}

/** Remove literais e comentários para a checagem, preservando o SQL original para execução. */
function stripSqlLiterals(sql: string): string {
  let out = "";
  for (let i = 0; i < sql.length; ) {
    const ch = sql[i];
    if (ch === "'") {
      // standard_conforming_strings=on: só E'...' usa barra como escape.
      const escapeString =
        i > 0 &&
        (sql[i - 1] === "E" || sql[i - 1] === "e") &&
        (i < 2 || !/[A-Za-z0-9_$]/.test(sql[i - 2]));
      i++;
      while (i < sql.length) {
        if (escapeString && sql[i] === "\\") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      out += "''";
      continue;
    }
    if (ch === "$") {
      // Fora de aspas/identificadores, só aceita o marcador $1 gerado pelo bind.
      // Dollar-quoted strings são recusadas: o scanner não consegue separá-las de
      // um cifrão dentro de identificador não citado (a$q$).
      if (/^\$[0-9]+/.test(sql.slice(i))) {
        out += ch;
        i++;
        continue;
      }
      throw new Error("Uso de $ não permitido na consulta.");
    }
    if (ch === '"') {
      // Identificador entre aspas: mantém o conteúdo para palavras proibidas não escaparem.
      out += ch;
      i++;
      while (i < sql.length) {
        out += sql[i];
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            out += sql[i + 1];
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      i += 2;
      // PostgreSQL encerra comentário de linha em LF ou CR.
      while (i < sql.length && sql[i] !== "\n" && sql[i] !== "\r") i++;
      out += " ";
      continue;
    }
    if (ch === "/" && sql[i + 1] === "*") {
      // PostgreSQL aceita comentários de bloco aninhados.
      i += 2;
      let depth = 1;
      while (i < sql.length && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth += 1;
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      out += " ";
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Aceita apenas um SELECT (ou WITH ... SELECT). A proteção real é um usuário de banco somente leitura. */
export function assertReadOnly(sql: string): string {
  const cleaned = sql.trim().replace(/;+\s*$/, "");
  if (!cleaned) throw new Error("A consulta está vazia.");
  if (/U&["']/i.test(cleaned)) throw new Error("Identificadores U& não são permitidos.");
  // A checagem roda sobre uma cópia sem literais/comentários, mas o SQL executado é o original.
  const withoutStrings = stripSqlLiterals(cleaned);
  if (!withoutStrings.trim()) throw new Error("A consulta está vazia.");
  if (withoutStrings.includes(";")) throw new Error("Use apenas uma consulta por vez (sem ponto e vírgula no meio).");
  if (!/^\s*(select|with)\b/i.test(withoutStrings)) throw new Error("Só são aceitas consultas SELECT.");
  const hit = withoutStrings.match(FORBIDDEN);
  if (hit) throw new Error(`A palavra "${hit[0]}" não é permitida: só consultas de leitura.`);
  return cleaned;
}

/** Marcadores {{nome}} presentes no SQL, sem repetição. */
export function placeholdersOf(sql: string): string[] {
  return [...new Set([...sql.matchAll(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g)].map((m) => m[1]))];
}

/** Nomes de parâmetros referenciados por `{ "$param": "nome" }` dentro dos argumentos. */
export function paramRefsOf(value: unknown): string[] {
  const refs = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    if (!v || typeof v !== "object") return;
    const obj = v as Record<string, unknown>;
    if (typeof obj.$param === "string") refs.add(obj.$param);
    Object.values(obj).forEach(walk);
  };
  walk(value);
  return [...refs];
}

/** Troca `{ "$param": "nome" }` pelo valor do filtro, sem concatenar texto em SQL. */
export function resolveParamRefs(value: unknown, params: Record<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map((v) => resolveParamRefs(v, params));
  if (!value || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  if (typeof obj.$param === "string") {
    if (!(obj.$param in params)) throw new Error(`Parâmetro "${obj.$param}" não foi informado.`);
    return params[obj.$param];
  }
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, resolveParamRefs(v, params)]));
}
