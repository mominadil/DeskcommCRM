/**
 * Reads shared by the invoice routes and pages. All of them use the admin
 * client and filter by `organization_id` themselves: the caller has already
 * checked the admin role and the allow-list (`lib/invoices/acesso.ts`).
 */
import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { itensSchema, type ItemDaFatura, type StatusDaFatura, type VendedorDaFatura } from "./regras";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Fatura = {
  id: string;
  organization_id: string;
  status: StatusDaFatura;
  numero: number | null;
  ano: number | null;
  numero_texto: string | null;
  data_emissao: string;
  vencimento: string | null;
  cliente_nome: string;
  cliente_endereco: string | null;
  cliente_attn: string | null;
  itens: ItemDaFatura[];
  notas: string | null;
  vendedor: VendedorDaFatura | null;
  total_paise: number;
  emitida_em: string | null;
  anulada_em: string | null;
  updated_at: string;
};

export type Pagamento = {
  id: string;
  pago_em: string;
  valor_paise: number;
  metodo: string | null;
  referencia: string | null;
};

export type ConfiguracaoDasFaturas = {
  prefixo: string;
  vendedor_nome: string | null;
  vendedor_endereco: string | null;
  vendedor_email: string | null;
  vendedor_telefone: string | null;
  dados_bancarios: string | null;
  upi: string | null;
  notas_padrao: string | null;
};

export const CONFIGURACAO_PADRAO: ConfiguracaoDasFaturas = {
  prefixo: "INV-",
  vendedor_nome: null,
  vendedor_endereco: null,
  vendedor_email: null,
  vendedor_telefone: null,
  dados_bancarios: null,
  upi: null,
  notas_padrao: null,
};

const COLUNAS =
  "id, organization_id, status, numero, ano, numero_texto, data_emissao, vencimento, cliente_nome, cliente_endereco, cliente_attn, itens, notas, vendedor, total_paise, emitida_em, anulada_em, updated_at";

export function ehUuid(valor: string | null | undefined): valor is string {
  return !!valor && UUID.test(valor);
}

function normalizar(linha: Record<string, unknown>): Fatura {
  const itens = itensSchema.safeParse(linha.itens);
  return {
    ...(linha as unknown as Fatura),
    itens: itens.success ? itens.data : [],
    total_paise: Number(linha.total_paise ?? 0),
  };
}

export async function faturaDaOrganizacao(id: string, orgId: string): Promise<Fatura | null> {
  if (!ehUuid(id)) return null;
  const { data, error } = await createAdminClient()
    .from("invoices")
    .select(COLUNAS)
    .eq("id", id)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error || !data) return null;
  return normalizar(data);
}

export async function pagamentosDaFatura(id: string, orgId: string): Promise<Pagamento[]> {
  const { data } = await createAdminClient()
    .from("invoice_payments")
    .select("id, pago_em, valor_paise, metodo, referencia")
    .eq("invoice_id", id)
    .eq("organization_id", orgId)
    .order("pago_em")
    .order("created_at");
  return ((data ?? []) as Pagamento[]).map((p) => ({ ...p, valor_paise: Number(p.valor_paise) }));
}

export function somaDosPagamentos(pagamentos: readonly Pick<Pagamento, "valor_paise">[]): number {
  return pagamentos.reduce((s, p) => s + p.valor_paise, 0);
}

export async function configuracaoDasFaturas(orgId: string): Promise<ConfiguracaoDasFaturas> {
  const { data } = await createAdminClient()
    .from("invoice_settings")
    .select("prefixo, vendedor_nome, vendedor_endereco, vendedor_email, vendedor_telefone, dados_bancarios, upi, notas_padrao")
    .eq("organization_id", orgId)
    .maybeSingle();
  return (data as ConfiguracaoDasFaturas | null) ?? CONFIGURACAO_PADRAO;
}

export function vendedorDaConfiguracao(c: ConfiguracaoDasFaturas): VendedorDaFatura {
  return {
    nome: c.vendedor_nome,
    endereco: c.vendedor_endereco,
    email: c.vendedor_email,
    telefone: c.vendedor_telefone,
    dados_bancarios: c.dados_bancarios,
    upi: c.upi,
  };
}
