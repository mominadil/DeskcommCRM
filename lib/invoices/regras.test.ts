import { describe, expect, it } from "vitest";

import {
  anoDaData,
  formatarData,
  formatarRupias,
  GSTIN,
  gstinDoCliente,
  hojeNaIndia,
  numeroDaFatura,
  orgNaLista,
  orgsDaLista,
  PAN,
  rupiasParaPaise,
  situacaoDaFatura,
  totalDaFatura,
  valorDaLinha,
} from "./regras";

const A = "538747c6-9f68-490a-a6f6-2fefb1057dc0";
const B = "8dfeb6d2-f2e9-4761-b1d0-6abd6a438304";

describe("allow-list", () => {
  it("reads comma, space or newline separated UUIDs and drops anything else", () => {
    expect(orgsDaLista(` ${A.toUpperCase()}, not-a-uuid;\n${B} `)).toEqual([A, B]);
    expect(orgsDaLista(null)).toEqual([]);
    expect(orgsDaLista("")).toEqual([]);
  });

  it("an organization missing from the list is refused, and so is a missing id", () => {
    expect(orgNaLista(A, [A])).toBe(true);
    expect(orgNaLista(B, [A])).toBe(false);
    expect(orgNaLista(A, [])).toBe(false);
    expect(orgNaLista(null, [A])).toBe(false);
    expect(orgNaLista(A.toUpperCase(), [A])).toBe(true);
  });
});

describe("money", () => {
  it("rounds each line once, so the lines always add up to the total", () => {
    // 2.5 hours at ₹1,333.33 = ₹3,333.325 → ₹3,333.33 (half away from zero)
    expect(valorDaLinha({ quantidade: 2.5, preco_paise: 133333 })).toBe(333333);
    const itens = [
      { quantidade: 2.5, preco_paise: 133333 },
      { quantidade: 1, preco_paise: 1500000 },
    ];
    expect(totalDaFatura(itens)).toBe(333333 + 1500000);
    expect(totalDaFatura([])).toBe(0);
  });

  it("shows rupees with Indian digit grouping", () => {
    expect(formatarRupias(12345678)).toBe("₹1,23,456.78");
    expect(formatarRupias(0)).toBe("₹0.00");
  });

  it("reads what a person types into paise, and refuses what is not an amount", () => {
    expect(rupiasParaPaise("15000")).toBe(1500000);
    expect(rupiasParaPaise("₹1,50,000.5")).toBe(15000050);
    expect(rupiasParaPaise("0.05")).toBe(5);
    expect(rupiasParaPaise("12.345")).toBeNull();
    expect(rupiasParaPaise("abc")).toBeNull();
    expect(rupiasParaPaise("")).toBeNull();
  });
});

describe("numbering", () => {
  it("continues one series: prefix and three digits, never cut above 999", () => {
    expect(numeroDaFatura("AM", 9)).toBe("AM009");
    expect(numeroDaFatura("AM", 1234)).toBe("AM1234");
    expect(numeroDaFatura("INV-", 12)).toBe("INV-012");
  });

  it("leaves an absent GSTIN absent, so a partial edit doesn't wipe it", () => {
    expect(gstinDoCliente.parse(undefined)).toBeUndefined();
    expect(gstinDoCliente.parse("")).toBeNull();
    expect(gstinDoCliente.parse(null)).toBeNull();
    expect(gstinDoCliente.parse(" 24abcde1234f1z5 ")).toBe("24ABCDE1234F1Z5");
    expect(gstinDoCliente.safeParse("24ABC").success).toBe(false);
  });

  it("reads PAN and the client's GSTIN in their official shapes", () => {
    expect(PAN.test("ABCDE1234F")).toBe(true);
    expect(PAN.test("ABCDE1234")).toBe(false);
    expect(GSTIN.test("24ABCDE1234F1Z5")).toBe(true);
    expect(GSTIN.test("24ABCDE1234F1X5")).toBe(false);
  });

  it("takes the year from the invoice's own date", () => {
    expect(anoDaData("2026-12-31")).toBe(2026);
    expect(anoDaData("2027-01-01")).toBe(2027);
  });

  it("today is India's date, not the server's UTC date", () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in India.
    expect(hojeNaIndia(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
    expect(hojeNaIndia(new Date("2026-12-31T10:00:00Z"))).toBe("2026-12-31");
  });

  it("formats dates the Indian/British way", () => {
    expect(formatarData("2026-12-15")).toBe("15 Dec 2026");
    expect(formatarData(null)).toBe("");
  });
});

describe("status", () => {
  const base = { total_paise: 10000, pago_paise: 0, vencimento: "2026-12-20", hoje: "2026-12-15" };
  it("works out paid, partly paid, unpaid and overdue from the payments and the due date", () => {
    expect(situacaoDaFatura({ ...base, status: "issued" })).toBe("unpaid");
    expect(situacaoDaFatura({ ...base, status: "issued", pago_paise: 4000 })).toBe("partially_paid");
    expect(situacaoDaFatura({ ...base, status: "issued", pago_paise: 10000 })).toBe("paid");
    expect(situacaoDaFatura({ ...base, status: "issued", hoje: "2026-12-21" })).toBe("overdue");
    expect(situacaoDaFatura({ ...base, status: "issued", pago_paise: 10000, hoje: "2026-12-21" })).toBe("paid");
  });

  it("draft and void win over everything else", () => {
    expect(situacaoDaFatura({ ...base, status: "draft", hoje: "2027-01-01" })).toBe("draft");
    expect(situacaoDaFatura({ ...base, status: "void", pago_paise: 10000 })).toBe("void");
  });
});
