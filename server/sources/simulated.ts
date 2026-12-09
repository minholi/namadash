import { PGlite } from "@electric-sql/pglite";
import { SIMULATED_SOURCE_ID, type QueryDef } from "../schema";
import {
  assertReadOnly,
  bindParams,
  type DataSource,
  type QueryResult,
  type ToolInfo,
  type ToolResult,
} from "./sql";

// Dados fictícios, gerados do mesmo jeito a cada start, para o app inteiro rodar sem nenhum servidor externo.
// O schema se chama "demo" de propósito: nada aqui é dado real.

const DESCRIPTION = `
FONTE: dados SIMULADOS (fictícios). Banco PostgreSQL, schema "demo". Sempre escreva demo.<tabela>.

demo.pedidos  (uma linha por pedido, de 2024-01-01 até hoje)
  id integer, data_pedido date, canal text, regiao text, produto text, categoria text,
  status text ('concluido','cancelado','pendente'), valor numeric, quantidade integer
  canal: 'Orgânico' | 'Mídia paga' | 'Parcerias' | 'Indicação'
  regiao: 'Norte' | 'Sul' | 'Centro' | 'Digital'
  categoria: 'Assinatura' | 'Curso' | 'Serviço' | 'Licença'

demo.leads  (uma linha por lead)
  id integer, data_lead date, canal text, convertido boolean, custo numeric

demo.metas  (uma linha por mês e região)
  mes date (sempre dia 1), regiao text, meta numeric, realizado numeric

Dica: para séries por mês use date_trunc('month', data_pedido)::date.
`.trim();

const SEED = `
create schema if not exists demo;

create table demo.pedidos as
select
  g as id,
  (date '2024-01-01' + (abs(hashtext('p' || g)) % (current_date - date '2024-01-01' + 1))::int) as data_pedido,
  (array['Orgânico','Mídia paga','Parcerias','Indicação'])[1 + abs(hashtext('c' || g)) % 4] as canal,
  (array['Norte','Sul','Centro','Digital'])[1 + abs(hashtext('r' || g)) % 4] as regiao,
  (array['Plano Essencial','Plano Pro','Plano Enterprise','Consultoria','Implantação','Treinamento'])[1 + abs(hashtext('pr' || g)) % 6] as produto,
  (array['Assinatura','Curso','Serviço','Licença'])[1 + abs(hashtext('cat' || g)) % 4] as categoria,
  (array['concluido','concluido','concluido','concluido','cancelado','pendente'])[1 + abs(hashtext('s' || g)) % 6] as status,
  (80 + abs(hashtext('v' || g)) % 4200)::numeric as valor,
  (1 + abs(hashtext('q' || g)) % 12)::int as quantidade
from generate_series(1, 8000) g;

create table demo.leads as
select
  g as id,
  (date '2024-01-01' + (abs(hashtext('ld' || g)) % (current_date - date '2024-01-01' + 1))::int) as data_lead,
  (array['Orgânico','Mídia paga','Parcerias','Indicação'])[1 + abs(hashtext('lc' || g)) % 4] as canal,
  (abs(hashtext('lv' || g)) % 100) < 24 as convertido,
  (8 + abs(hashtext('lcst' || g)) % 120)::numeric as custo
from generate_series(1, 20000) g;

create table demo.metas as
select
  m::date as mes,
  r as regiao,
  round((180000 + abs(hashtext(m::text || r)) % 260000)::numeric, 2) as meta,
  round((150000 + abs(hashtext('real' || m::text || r)) % 320000)::numeric, 2) as realizado
from generate_series(date '2024-01-01', date_trunc('month', current_date)::date, interval '1 month') m,
     unnest(array['Norte','Sul','Centro','Digital']) r;

create role demo_reader;
grant usage on schema demo to demo_reader;
grant select on all tables in schema demo to demo_reader;
`;

const TOOLS: ToolInfo[] = [
  {
    name: "describe_data",
    description: "Devolve as tabelas e colunas disponíveis na fonte simulada.",
    inputSchema: { type: "object", properties: {} },
    readOnly: true,
    queryCapable: false,
  },
  {
    name: "run_query",
    description: "Roda uma consulta SELECT de leitura. Use {{nome}} para parâmetros e passe os valores em params.",
    inputSchema: {
      type: "object",
      properties: {
        sql: { type: "string" },
        params: { type: "object", additionalProperties: true },
      },
      required: ["sql"],
    },
    readOnly: true,
    queryCapable: true,
  },
];

let ready: Promise<PGlite> | null = null;

function open(): Promise<PGlite> {
  ready ??= (async () => {
    const lite = new PGlite();
    await lite.exec(SEED);
    // A partir daqui a conexão só enxerga SELECT nas tabelas de demonstração.
    await lite.exec(
      "set session authorization demo_reader; set role demo_reader; set standard_conforming_strings = on; set default_transaction_read_only = on; set statement_timeout = '5000'",
    );
    return lite;
  })();
  return ready;
}

function plain(value: unknown): unknown {
  if (typeof value === "bigint") return Number(value);
  if (value instanceof Date) {
    const iso = value.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  return value;
}

const NUMERIC_TYPES = new Set([1700, 700, 701]); // numeric, float4, float8

async function run(sql: string, params: Record<string, unknown>, maxRows: number): Promise<QueryResult> {
  const clean = assertReadOnly(sql);
  const { text, values } = bindParams(clean, params);
  const lite = await open();
  // Reaplica o papel e o modo somente leitura: o SQL do usuário não pode desligá-los.
  await lite.exec(
    "set session authorization demo_reader; set role demo_reader; set standard_conforming_strings = on; set default_transaction_read_only = on; set statement_timeout = '5000'",
  );
  const result = await lite.query<Record<string, unknown>>(`select * from (${text}) as q limit ${maxRows + 1}`, values);
  const numeric = new Set(result.fields.filter((f) => NUMERIC_TYPES.has(f.dataTypeID)).map((f) => f.name));
  const rows = result.rows.slice(0, maxRows).map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key, numeric.has(key) && value !== null ? Number(value) : plain(value)]),
    ),
  );
  return { columns: result.fields.map((f) => f.name), rows, truncated: result.rows.length > maxRows };
}

export const simulated: DataSource = {
  name: "simulated",
  sourceId: SIMULATED_SOURCE_ID,
  kind: "simulated",
  auth: "none",
  simulated: true,
  sql: true,
  async isConnected() {
    return true;
  },
  async describe() {
    return DESCRIPTION;
  },
  async listTools() {
    return TOOLS;
  },
  async callTool(name, args): Promise<ToolResult> {
    if (name === "describe_data") return { columns: [], rows: [], text: DESCRIPTION, truncated: false, tabular: false };
    if (name === "run_query") {
      const params = (args.params && typeof args.params === "object" ? args.params : {}) as Record<string, unknown>;
      const result = await run(String(args.sql ?? ""), params, 100);
      return { ...result, data: result, tabular: true };
    }
    throw new Error(`Ferramenta "${name}" não existe na fonte simulada.`);
  },
  async runQuery(def: QueryDef, params) {
    if (def.tool !== "sql") throw new Error(`Ferramenta "${def.tool}" não é suportada pela fonte simulada.`);
    const args = def.args as { sql?: unknown } | null;
    if (!args || typeof args.sql !== "string") throw new Error(`Consulta "${def.id}" está sem SQL.`);
    return run(args.sql, params, 500);
  },
  async probe() {
    return { ok: true, tools: TOOLS.length };
  },
};
