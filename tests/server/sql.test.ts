import { describe, expect, it } from "vitest";
import { assertReadOnly, bindParams, placeholdersOf } from "../../server/sources";

// O SQL que a IA escreve é conferido antes de rodar. Estas são as travas que mantêm a leitura somente leitura.

describe("assertReadOnly", () => {
  it("aceita SELECT e WITH ... SELECT", () => {
    expect(assertReadOnly("select 1")).toBe("select 1");
    expect(assertReadOnly("WITH t AS (select 1 as x) SELECT x FROM t")).toMatch(/^WITH/);
  });

  it("aceita um ponto e vírgula no fim e ignora comentários", () => {
    expect(assertReadOnly("select 1;")).toBe("select 1");
    expect(assertReadOnly("-- comentário\nselect 1 /* outro */")).toMatch(/select 1/);
  });

  it.each([
    "insert into demo.pedidos values (1)",
    "update demo.pedidos set valor = 0",
    "delete from demo.pedidos",
    "drop table demo.pedidos",
    "truncate demo.pedidos",
  ])("recusa comandos que alteram dados: %s", (sql) => {
    expect(() => assertReadOnly(sql)).toThrow();
  });

  it("recusa duas consultas de uma vez", () => {
    expect(() => assertReadOnly("select 1; drop table demo.pedidos")).toThrow(/uma consulta por vez/);
  });

  it("recusa palavras proibidas escondidas dentro de um SELECT", () => {
    expect(() => assertReadOnly("with x as (delete from demo.pedidos returning *) select * from x")).toThrow(/delete/);
    expect(() => assertReadOnly("select pg_sleep(10)")).toThrow(/pg_sleep/);
    expect(() => assertReadOnly("select pg_sleep_for('1 hour')")).toThrow(/pg_sleep_for/);
    expect(() => assertReadOnly("select query_to_xml('select 1', true, false, '')")).toThrow(/query_to_xml/);
    expect(() => assertReadOnly("select pg_read_binary_file('/etc/passwd')")).toThrow(/pg_read_binary_file/);
    expect(() => assertReadOnly("select pg_stat_file('/etc/passwd')")).toThrow(/pg_stat_file/);
    expect(() => assertReadOnly("select 1 into nova_tabela")).toThrow(/into/);
    expect(() => assertReadOnly("select set_config('statement_timeout', '0', false)")).toThrow(/set_config/);
    expect(() => assertReadOnly("select pg_terminate_backend(123)")).toThrow(/pg_terminate_backend/);
    expect(() => assertReadOnly("select pg_advisory_lock_shared(1)")).toThrow(/pg_advisory_lock_shared/);
    expect(() => assertReadOnly("select lo_from_bytea(0, 'x'::bytea)")).toThrow(/lo_from_bytea/);
    expect(() => assertReadOnly("select lo_creat(0)")).toThrow(/lo_creat/);
    expect(() => assertReadOnly("select lowrite(0, 'x'::bytea)")).toThrow(/lowrite/);
  });

  it("não se confunde com palavras proibidas dentro de textos entre aspas", () => {
    expect(() => assertReadOnly("select * from demo.pedidos where status = 'update'")).not.toThrow();
    expect(() => assertReadOnly("select $q$update$q$ as x")).toThrow(/\$/);
    expect(() => assertReadOnly("select '-- não é comentário' as x")).not.toThrow();
  });

  it("não se deixa enganar por dollar-quoted strings nem por identificadores U&", () => {
    expect(() => assertReadOnly("select $q$'$q$, lo_from_bytea(0, 'x'::bytea)")).toThrow(/\$/);
    expect(() => assertReadOnly("select $q$'$q$, set_config('role','postgres',false)")).toThrow(/\$/);
    expect(() => assertReadOnly("select 1 as a$q$, lo_from_bytea(0, 'x'::bytea) as b$q$")).toThrow(/\$/);
    expect(() => assertReadOnly('select U&"lo\\005fcreat"(0)')).toThrow(/U&/);
    expect(() => assertReadOnly("select 'a\\', lo_from_bytea(0, 'x'::bytea)")).toThrow(/lo_from_bytea/);
    expect(() => assertReadOnly("select 1 /* /* */ ' */ , lo_from_bytea(0, 'x'::bytea)")).toThrow(/lo_from_bytea/);
    expect(() => assertReadOnly("select 1 -- x\r, set_config('statement_timeout','0',false)")).toThrow(/set_config/);
    expect(() => assertReadOnly("select pg_notify('canal', 'x')")).toThrow(/pg_notify/);
    expect(() => assertReadOnly("select pg_logical_emit_message(true, 'p', 'x')")).toThrow(/pg_logical_emit_message/);
    expect(() => assertReadOnly("select query_to_xml_and_xmlschema('select 1', true, false, '')")).toThrow(/query_to_xml/);
    expect(() => assertReadOnly("select ts_stat('select to_tsvector(x)')")).toThrow(/ts_stat/);
    expect(() => assertReadOnly("select ts_rewrite(to_tsquery('a'), 'select 1')")).toThrow(/ts_rewrite/);
  });

  it("recusa consulta vazia", () => {
    expect(() => assertReadOnly("   -- nada  ")).toThrow(/vazia/);
  });
});

describe("bindParams", () => {
  it("troca {{nome}} por $1, $2 e reaproveita o número quando o mesmo parâmetro se repete", () => {
    const r = bindParams("select {{a}}, {{ b }}, {{a}}", { a: 1, b: "x" });
    expect(r.text).toBe("select $1, $2, $1");
    expect(r.values).toEqual([1, "x"]);
  });

  it("avisa quando falta um parâmetro", () => {
    expect(() => bindParams("select {{faltando}}", {})).toThrow(/faltando/);
  });
});

describe("placeholdersOf", () => {
  it("lista cada parâmetro uma vez só", () => {
    expect(placeholdersOf("where a = {{inicio}} and b = {{ canal }} or c = {{inicio}}")).toEqual(["inicio", "canal"]);
  });
});
