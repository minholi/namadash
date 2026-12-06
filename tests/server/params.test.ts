import { describe, expect, it } from "vitest";
import { refreshMinutesSchema, resolveParams } from "../../server/dashboards";
import type { ParamDef } from "../../server/schema";

// Filtros vêm da tela (qualquer pessoa digita qualquer coisa) e são conferidos antes de chegar ao banco.

const defs: ParamDef[] = [
  { name: "inicio", label: "Início", type: "date", default: "2025-01-01" },
  { name: "limite", label: "Limite", type: "number", default: 10 },
  { name: "canal", label: "Canal", type: "select", default: "", options: ["Orgânico", "Parcerias"] },
  { name: "busca", label: "Busca", type: "text" },
];

describe("resolveParams", () => {
  it("usa os valores padrão quando nada é informado", () => {
    expect(resolveParams(defs)).toEqual({ inicio: "2025-01-01", limite: 10, canal: "", busca: "" });
  });

  it("converte números digitados como texto e descarta campos que não existem", () => {
    const r = resolveParams(defs, { limite: "25", invasor: "drop table" });
    expect(r.limite).toBe(25);
    expect(r).not.toHaveProperty("invasor");
  });

  it("deixa número e data vazios como nulos", () => {
    const r = resolveParams(defs, { limite: "", inicio: "" });
    expect(r.limite).toBeNull();
    expect(r.inicio).toBeNull();
  });

  it("recusa número inválido", () => {
    expect(() => resolveParams(defs, { limite: "dez" })).toThrow(/Limite/);
  });

  it.each(["2025-02-30", "01/02/2025", "2025-13-01", "amanhã"])("recusa data inválida: %s", (d) => {
    expect(() => resolveParams(defs, { inicio: d })).toThrow(/Início/);
  });

  it("recusa opção que não está na lista, mas aceita vazio (todos)", () => {
    expect(() => resolveParams(defs, { canal: "Outro" })).toThrow(/Canal/);
    expect(resolveParams(defs, { canal: "" }).canal).toBe("");
    expect(resolveParams(defs, { canal: "Parcerias" }).canal).toBe("Parcerias");
  });
});

describe("refreshMinutesSchema (intervalo de atualização)", () => {
  it.each([5, 15, 30, 60, 360, 1440, null])("aceita %s", (v) => {
    expect(refreshMinutesSchema.safeParse(v).success).toBe(true);
  });

  it.each([0, 1, 7, 2.5, -5, "15"])("recusa %s", (v) => {
    expect(refreshMinutesSchema.safeParse(v).success).toBe(false);
  });
});
