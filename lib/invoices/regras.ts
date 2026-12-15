/**
 * The rules of an invoice that do not need the database: who is allowed, how
 * money is counted and shown, how the number reads, and what state it is in.
 * Pure, so the tests can hold them without a server.
 *
 * Money is integer paise end to end. Quantities may be fractional (2.5 hours),
 * so each line is rounded to the nearest paisa once, and the total is the sum
 * of the rounded lines: the PDF's lines always add up to its total.
 */
import { z } from "zod";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The organizations on the installation's allow-list. Anything that is not a UUID is ignored. */
export function orgsDaLista(valor: string | null | undefined): string[] {
  return (valor ?? "")
    .split(/[\s,;]+/)
    .map((v) => v.trim().toLowerCase())
    .filter((v) => UUID.test(v));
}

export function orgNaLista(orgId: string | null | undefined, lista: readonly string[]): boolean {
  return !!orgId && lista.includes(orgId.toLowerCase());
}

export const itemSchema = z.strictObject({
  descricao: z.string().trim().min(1).max(500),
  quantidade: z.number().positive().max(1_000_000),
  preco_paise: z.number().int().min(0).max(100_000_000_000),
});
export type ItemDaFatura = z.infer<typeof itemSchema>;
export const itensSchema = z.array(itemSchema).max(100);

/** One line in paise, rounded half away from zero. */
export function valorDaLinha(item: Pick<ItemDaFatura, "quantidade" | "preco_paise">): number {
  return Math.round(item.quantidade * item.preco_paise);
}

export function totalDaFatura(itens: readonly Pick<ItemDaFatura, "quantidade" | "preco_paise">[]): number {
  return itens.reduce((soma, item) => soma + valorDaLinha(item), 0);
}

/** "AM-" + 2026 + 1 → "AM-2026-001". Three digits at least, never cut above 999. */
export function numeroDaFatura(prefixo: string, ano: number, numero: number): string {
  return `${prefixo}${ano}-${String(numero).padStart(3, "0")}`;
}

/** The year of the number comes from the issue date the invoice shows, not from the server clock. */
export function anoDaData(dataIso: string): number {
  return Number(dataIso.slice(0, 4));
}

const INR = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 });

/** 12345678 paise → "₹1,23,456.78" (Indian digit grouping). */
export function formatarRupias(paise: number): string {
  return INR.format(paise / 100);
}

/** "1,23,456.78" or "1500" typed by a person → paise. Null when it is not an amount. */
export function rupiasParaPaise(texto: string): number | null {
  const limpo = texto.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return null;
  const [inteiro, fracao = ""] = limpo.split(".");
  return Number(inteiro) * 100 + Number(fracao.padEnd(2, "0"));
}

export type StatusDaFatura = "draft" | "issued" | "void";
export type SituacaoDaFatura = "draft" | "unpaid" | "partially_paid" | "paid" | "overdue" | "void";

/** What the list shows: paid and overdue are worked out, never stored. */
export function situacaoDaFatura(f: {
  status: StatusDaFatura;
  total_paise: number;
  pago_paise: number;
  vencimento: string | null;
  hoje: string;
}): SituacaoDaFatura {
  if (f.status === "void") return "void";
  if (f.status === "draft") return "draft";
  if (f.pago_paise >= f.total_paise) return "paid";
  if (f.vencimento && f.vencimento < f.hoje) return "overdue";
  return f.pago_paise > 0 ? "partially_paid" : "unpaid";
}

export const ROTULO_DA_SITUACAO: Record<SituacaoDaFatura, string> = {
  draft: "Draft",
  unpaid: "Unpaid",
  partially_paid: "Partly paid",
  paid: "Paid",
  overdue: "Overdue",
  void: "Void",
};

/** "2026-12-15" → "15 Dec 2026". */
export function formatarData(dataIso: string | null | undefined): string {
  if (!dataIso) return "";
  const [a, m, d] = dataIso.slice(0, 10).split("-").map(Number);
  if (!a || !m || !d) return dataIso;
  return new Date(Date.UTC(a, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Today in India, as YYYY-MM-DD: the invoices are Indian and the server runs in UTC. */
export function hojeNaIndia(agora: Date = new Date()): string {
  return agora.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** The seller and payment details frozen onto an invoice when it is issued. */
export type VendedorDaFatura = {
  nome: string | null;
  endereco: string | null;
  email: string | null;
  telefone: string | null;
  dados_bancarios: string | null;
  upi: string | null;
};
