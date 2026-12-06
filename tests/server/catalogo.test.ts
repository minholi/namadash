import { describe, expect, it } from "vitest";
import { checkComponents } from "../../server/catalogo";

// O que a IA desenha é conferido antes de ser salvo: só componentes conhecidos, ligações e dados válidos.

const queries = new Set(["totais", "por_mes"]);

const valid = [
  { id: "root", component: "Column", children: ["titulo", "k1", "g1"] },
  { id: "titulo", component: "Text", text: "## Título" },
  { id: "k1", component: "Stat", label: "Pedidos", value: { "@path": "/data/totais/0/pedidos" }, format: "number" },
  { id: "g1", component: "LineChart", data: { "@path": "/data/por_mes" }, xKey: "mes", series: [{ key: "pedidos" }] },
];

const errorsOf = (components: unknown) => {
  const r = checkComponents(components, queries);
  return r.ok ? [] : r.errors;
};

describe("checkComponents", () => {
  it("aceita uma dashboard correta", () => {
    expect(checkComponents(valid, queries)).toEqual({ ok: true });
  });

  it("recusa lista vazia ou que não é lista", () => {
    expect(errorsOf([]).length).toBeGreaterThan(0);
    expect(errorsOf({ id: "root" }).length).toBeGreaterThan(0);
  });

  it("exige o componente root", () => {
    expect(errorsOf(valid.slice(1)).join(" ")).toMatch(/root/);
  });

  it("recusa componente que não está no catálogo", () => {
    expect(errorsOf([...valid, { id: "x", component: "Iframe" }]).join(" ")).toMatch(/Iframe/);
  });

  it("recusa id repetido e ligação para id inexistente", () => {
    const errors = errorsOf([
      { id: "root", component: "Column", children: ["a", "fantasma"] },
      { id: "a", component: "Text", text: "oi" },
      { id: "a", component: "Text", text: "de novo" },
    ]).join(" ");
    expect(errors).toMatch(/repetido/);
    expect(errors).toMatch(/fantasma/);
  });

  it("recusa ligação para uma consulta que não existe", () => {
    const errors = errorsOf([
      { id: "root", component: "Column", children: ["k"] },
      { id: "k", component: "Stat", label: "X", value: { "@path": "/data/nao_existe/0/x" } },
    ]).join(" ");
    expect(errors).toMatch(/nao_existe/);
  });

  it("exige evento no botão", () => {
    const errors = errorsOf([
      { id: "root", component: "Column", children: ["b"] },
      { id: "b", component: "Button", child: "root" },
    ]).join(" ");
    expect(errors).toMatch(/action\.event\.name/);
  });

  it("devolve todos os problemas de uma vez, sem repetir", () => {
    const errors = errorsOf([
      { id: "root", component: "Column", children: ["x", "x"] },
      { id: "y", component: "Nope" },
    ]);
    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(new Set(errors).size).toBe(errors.length);
  });
});
