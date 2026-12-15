import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { acessoDasInvoices } from "@/lib/invoices/acesso";
import { hojeNaIndia, situacaoDaFatura } from "@/lib/invoices/regras";
import { faturaDaOrganizacao, pagamentosDaFatura, somaDosPagamentos } from "@/lib/invoices/servidor";

import { EditorDaFatura } from "./_editor";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return (await acessoDasInvoices()).ok ? { title: "Invoice" } : {};
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const acesso = await acessoDasInvoices();
  if (!acesso.ok) notFound();
  const { id } = await params;
  const fatura = await faturaDaOrganizacao(id, acesso.org.orgId);
  if (!fatura) notFound();
  const pagamentos = await pagamentosDaFatura(fatura.id, acesso.org.orgId);
  const pago = somaDosPagamentos(pagamentos);
  const hoje = hojeNaIndia();

  return (
    <main className="flex h-full flex-col gap-6 md:p-6">
      <EditorDaFatura
        // A new key after each save, so the form starts from what the server stored.
        key={fatura.updated_at + pagamentos.length}
        fatura={fatura}
        pagamentos={pagamentos}
        situacao={situacaoDaFatura({
          status: fatura.status,
          total_paise: fatura.total_paise,
          pago_paise: pago,
          vencimento: fatura.vencimento,
          hoje,
        })}
        hoje={hoje}
      />
    </main>
  );
}
