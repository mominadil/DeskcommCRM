import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { acessoDasInvoices } from "@/lib/invoices/acesso";
import { hojeNaIndia, situacaoDaFatura } from "@/lib/invoices/regras";
import { configuracaoDasFaturas } from "@/lib/invoices/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

import { ListaDeFaturas, type FaturaNaLista } from "./_lista";

export const dynamic = "force-dynamic";
/** The tab title only says "Invoices" to someone allowed in: everyone else gets a plain 404. */
export async function generateMetadata(): Promise<Metadata> {
  return (await acessoDasInvoices()).ok ? { title: "Invoices" } : {};
}

export default async function InvoicesPage() {
  const acesso = await acessoDasInvoices();
  if (!acesso.ok) notFound();
  const org = acesso.org.orgId;
  const admin = createAdminClient();

  const [{ data: faturas }, { data: pagamentos }, configuracao] = await Promise.all([
    admin
      .from("invoices")
      .select("id, status, numero_texto, data_emissao, vencimento, cliente_nome, total_paise, created_at")
      .eq("organization_id", org)
      .order("created_at", { ascending: false })
      .limit(500),
    admin.from("invoice_payments").select("invoice_id, valor_paise").eq("organization_id", org),
    configuracaoDasFaturas(org),
  ]);

  const pagoPorFatura = new Map<string, number>();
  for (const p of pagamentos ?? []) {
    pagoPorFatura.set(p.invoice_id, (pagoPorFatura.get(p.invoice_id) ?? 0) + Number(p.valor_paise));
  }
  const hoje = hojeNaIndia();
  const lista: FaturaNaLista[] = (faturas ?? []).map((f) => {
    const total = Number(f.total_paise);
    const pago = pagoPorFatura.get(f.id) ?? 0;
    return {
      id: f.id,
      numero: f.numero_texto,
      cliente: f.cliente_nome,
      dataEmissao: f.data_emissao,
      vencimento: f.vencimento,
      total,
      pago,
      situacao: situacaoDaFatura({ status: f.status, total_paise: total, pago_paise: pago, vencimento: f.vencimento, hoje }),
    };
  });

  return (
    <main className="flex h-full flex-col gap-6 md:p-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
        <p className="text-sm text-muted-foreground">
          Bill your clients, record what they paid and download each invoice as a PDF. Visible to admins only.
        </p>
      </header>
      <ListaDeFaturas faturas={lista} configuracao={configuracao} />
    </main>
  );
}
