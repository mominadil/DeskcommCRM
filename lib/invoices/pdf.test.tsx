// @vitest-environment node
import { describe, expect, it } from "vitest";

import { pdfDaFatura, type DadosDoPdf } from "./pdf";

const dados: DadosDoPdf = {
  status: "issued",
  numero_texto: "AM-2026-001",
  data_emissao: "2026-12-15",
  vencimento: "2026-12-30",
  cliente_nome: "Example Client LLP",
  cliente_endereco: "1 Example Road\nMumbai 400001",
  cliente_attn: "Accounts",
  itens: [
    { descricao: "Website build", quantidade: 1, preco_paise: 5000000 },
    { descricao: "Support hours", quantidade: 2.5, preco_paise: 150000 },
  ],
  notas: "Thank you for your business.",
  total_paise: 5375000,
  pago_paise: 2000000,
  vendedor: {
    nome: "Example Seller",
    endereco: "2 Seller Street\nMumbai",
    email: "seller@example.com",
    telefone: "+91 00000 00000",
    dados_bancarios: "Account: 000000000000\nIFSC: EXMP0000000",
    upi: "seller@upi",
  },
};

describe("invoice PDF", () => {
  it("renders an issued invoice with the house fonts embedded", async () => {
    const pdf = await pdfDaFatura(dados);
    const texto = Buffer.from(pdf).toString("latin1");
    expect(texto.startsWith("%PDF")).toBe(true);
    expect(texto).toMatch(/SpaceGrotesk/);
    expect(texto).toMatch(/PlayfairDisplay/);
  }, 30_000);

  it("renders a draft and a void invoice without seller details or payments", async () => {
    const vazio = { nome: null, endereco: null, email: null, telefone: null, dados_bancarios: null, upi: null };
    for (const status of ["draft", "void"] as const) {
      const pdf = await pdfDaFatura({ ...dados, status, numero_texto: status === "draft" ? null : "AM-2026-002", pago_paise: 0, vendedor: vazio, notas: null });
      expect(Buffer.from(pdf).toString("latin1").startsWith("%PDF")).toBe(true);
    }
  }, 30_000);
});
