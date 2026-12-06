// Contrato comum a todas as fontes e os utilitários de SQL somente leitura.

export type QueryResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  truncated: boolean;
};

export interface DataSource {
  /** Identificador curto guardado com a dashboard ("simulated", "mcp"). */
  name: string;
  kind: "simulated" | "mcp";
  /** Verdadeiro enquanto os números são fictícios. A tela mostra um aviso. */
  simulated: boolean;
  /** Texto para o prompt do modelo descrevendo o que pode ser consultado. */
  describe(): Promise<string>;
  /** Roda uma consulta de leitura. `params` preenche os marcadores {{nome}}. */
  query(sql: string, params: Record<string, unknown>, maxRows: number): Promise<QueryResult>;
}

/** Lançado quando a fonte exige uma conexão que ainda não existe. */
export class NotConnectedError extends Error {
  constructor() {
    super("Conecte a fonte de dados antes de consultar os números.");
    this.name = "NotConnectedError";
  }
}

const FORBIDDEN =
  /\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|call|do|execute|vacuum|analyze|set|reset|listen|notify|lock|comment|merge|refresh|reindex|cluster|pg_sleep|pg_read_file|pg_ls_dir|lo_import|lo_export|dblink)\b/i;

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

/** Aceita apenas um SELECT (ou WITH ... SELECT). A proteção real é um usuário de banco somente leitura. */
export function assertReadOnly(sql: string): string {
  const cleaned = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .trim()
    .replace(/;+\s*$/, "");
  if (!cleaned) throw new Error("A consulta está vazia.");
  if (cleaned.includes(";")) throw new Error("Use apenas uma consulta por vez (sem ponto e vírgula no meio).");
  if (!/^(select|with)\b/i.test(cleaned)) throw new Error("Só são aceitas consultas SELECT.");
  // Remove textos entre aspas antes de procurar palavras proibidas, para 'update' como valor não falhar.
  const withoutStrings = cleaned.replace(/'(?:[^']|'')*'/g, "''");
  const hit = withoutStrings.match(FORBIDDEN);
  if (hit) throw new Error(`A palavra "${hit[0]}" não é permitida: só consultas de leitura.`);
  return cleaned;
}

/** Marcadores {{nome}} presentes no SQL, sem repetição. */
export function placeholdersOf(sql: string): string[] {
  return [...new Set([...sql.matchAll(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g)].map((m) => m[1]))];
}
