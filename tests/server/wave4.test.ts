import { describe, expect, it } from "vitest";
import { simulated } from "../../server/sources";

describe("fonte simulada com role somente leitura", () => {
  it("continua lendo as tabelas de demonstração", async () => {
    const result = await simulated.callTool("run_query", { sql: "select count(*)::int as n from demo.pedidos" });
    expect(result.rows[0]?.n).toBe(8000);
  });

  it("recusa sleep, leitura de arquivo e DML disfarçado", async () => {
    await expect(simulated.callTool("run_query", { sql: "select pg_sleep_for('1 second')" })).rejects.toThrow(/pg_sleep_for/);
    await expect(simulated.callTool("run_query", { sql: "select pg_read_binary_file('/etc/passwd')" })).rejects.toThrow(/pg_read_binary_file/);
    await expect(
      simulated.callTool("run_query", { sql: "select query_to_xml('select 1', true, false, '')" }),
    ).rejects.toThrow(/query_to_xml/);
    await expect(
      simulated.callTool("run_query", { sql: "select set_config('statement_timeout', '0', false)" }),
    ).rejects.toThrow(/set_config/);
    await expect(
      simulated.callTool("run_query", { sql: "select lo_from_bytea(0, repeat('x', 10)::bytea)" }),
    ).rejects.toThrow(/lo_from_bytea/);
  });
});
