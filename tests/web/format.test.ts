import { describe, expect, it } from "vitest";
import { formatValue, headline, tick, toNumber } from "../../src/a2ui/shared";

// Como os números aparecem nas dashboards (pt-BR). O espaço não separável depois de "R$" é normalizado aqui.
const plain = (s: string) => s.replace(/[\u00A0\u202F]/g, " ");

describe("toNumber", () => {
  it("aceita números e números vindos como texto do banco", () => {
    expect(toNumber(12)).toBe(12);
    expect(toNumber("327605.13")).toBe(327605.13);
    expect(toNumber("-4")).toBe(-4);
  });

  it("devolve nulo para o que não é número", () => {
    expect(toNumber("abc")).toBeNull();
    expect(toNumber("1.234,5")).toBeNull();
    expect(toNumber(Number.NaN)).toBeNull();
    expect(toNumber(null)).toBeNull();
  });
});

describe("formatValue", () => {
  it("mostra travessão para valor vazio", () => {
    expect(formatValue(null, "number")).toBe("—");
    expect(formatValue("", "currency")).toBe("—");
  });

  it("formata moeda, número, porcentagem e razão no padrão brasileiro", () => {
    expect(plain(formatValue(1234567.8, "currency"))).toBe("R$ 1.234.568");
    expect(formatValue(1234.567, "number")).toBe("1.234,57");
    expect(formatValue(18.63, "percent")).toBe("18,6%");
    expect(formatValue(0.186, "ratio")).toBe("18,6%");
    expect(formatValue(3, "decimal")).toBe("3,0");
  });

  it("formata datas do banco como dia/mês/ano", () => {
    expect(formatValue("2025-03-07", "date")).toBe("07/03/2025");
    expect(formatValue("2025-03-07T14:30:00Z", "date")).toBe("07/03/2025 14:30");
    expect(formatValue("2025-03-07 00:00", "date")).toBe("07/03/2025");
  });

  it("não transforma texto em número sem formato definido", () => {
    expect(formatValue("Varejo", undefined)).toBe("Varejo");
    expect(formatValue("00123", undefined)).toBe("00123");
  });
});

describe("headline (número grande dos indicadores)", () => {
  it("encurta dinheiro a partir de 100 mil e números a partir de 1 milhão", () => {
    expect(plain(headline(327605, "currency"))).toBe("R$ 328 mil");
    expect(plain(headline(4_520_000, "currency"))).toBe("R$ 4,5 mi");
    expect(headline(999_999, "number")).toBe("999.999");
    expect(plain(headline(2_300_000, "number"))).toBe("2,3 mi");
  });

  it("não encurta porcentagens", () => {
    expect(headline(18.6, "percent")).toBe("18,6%");
  });
});

describe("tick (rótulos dos eixos)", () => {
  it("usa formas curtas", () => {
    expect(plain(tick(1_500_000, "currency"))).toBe("R$ 1,5 mi");
    expect(tick(0.25, "ratio")).toBe("25%");
    expect(tick(45, "percent")).toBe("45%");
  });
});
