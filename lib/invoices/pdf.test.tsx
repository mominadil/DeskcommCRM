// @vitest-environment node
import { describe, expect, it } from "vitest";

import { pdfDaFatura, type DadosDoPdf } from "./pdf";

// A 1×1 transparent PNG, so the logo path is exercised without a real image.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const dados: DadosDoPdf = {
  formato: "classic",
  status: "issued",
  numero_texto: "AM009",
  data_emissao: "2026-12-15",
  vencimento: "2026-12-30",
  cliente_nome: "Example Client LLP",
  cliente_endereco: "1 Example Road\nMumbai 400001",
  cliente_attn: "Accounts",
  cliente_gstin: "24ABCDE1234F1Z5",
  itens: [
    { descricao: "Website build", quantidade: 1, preco_paise: 5000000 },
    { descricao: "Support hours", quantidade: 2.5, preco_paise: 150000 },
  ],
  notas: "Thank you for your business.",
  total_paise: 5375000,
  pago_paise: 2000000,
  vendedor: {
    nome: "Example Seller",
    pan: "ABCDE1234F",
    endereco: "2 Seller Street\nMumbai",
    email: "seller@example.com",
    telefone: "+91 00000 00000",
    dados_bancarios: "Account: 000000000000\nIFSC: EXMP0000000",
    upi: "seller@upi",
  },
};

describe("invoice PDF", () => {
  it("renders the classic format with the logo, the script and the body font", async () => {
    const pdf = await pdfDaFatura({ ...dados, logo: { dados: PNG_1X1, tipo: "image/png" } });
    const texto = Buffer.from(pdf).toString("latin1");
    expect(texto.startsWith("%PDF")).toBe(true);
    expect(texto).toMatch(/SpaceGrotesk/);
    expect(texto).toMatch(/GreatVibes/);
    expect(texto).toMatch(/\/Subtype\s*\/Image/);
  }, 30_000);

  it("renders the detailed format with the house fonts", async () => {
    const pdf = await pdfDaFatura({ ...dados, formato: "detailed", logo: { dados: PNG_1X1, tipo: "image/png" } });
    const texto = Buffer.from(pdf).toString("latin1");
    expect(texto.startsWith("%PDF")).toBe(true);
    expect(texto).toMatch(/SpaceGrotesk/);
    expect(texto).toMatch(/PlayfairDisplay/);
  }, 30_000);

  it("renders a draft and a void invoice without seller details or payments", async () => {
    const vazio = { nome: null, endereco: null, email: null, telefone: null, dados_bancarios: null, upi: null };
    for (const formato of ["classic", "detailed"] as const) {
      for (const status of ["draft", "void"] as const) {
        const pdf = await pdfDaFatura({
          ...dados,
          formato,
          status,
          numero_texto: status === "draft" ? null : "AM010",
          pago_paise: 0,
          vendedor: vazio,
          notas: null,
          cliente_gstin: null,
        });
        expect(Buffer.from(pdf).toString("latin1").startsWith("%PDF")).toBe(true);
      }
    }
  }, 30_000);
});
