import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";

import { fail } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { disposicaoDoDownload } from "@/lib/briefs/nome-do-download";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { pdfDaFatura } from "@/lib/invoices/pdf";
import {
  configuracaoDasFaturas,
  faturaDaOrganizacao,
  logoDasFaturas,
  pagamentosDaFatura,
  somaDosPagamentos,
  vendedorDaConfiguracao,
} from "@/lib/invoices/servidor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

/**
 * The invoice as a PDF download. An issued invoice prints the seller and payment
 * details frozen at issue; a draft previews the current settings.
 */
export async function GET(_req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;
  const { id } = await ctx.params;
  const fatura = await faturaDaOrganizacao(id, authz.org.orgId);
  if (!fatura) return fail("not_found", "Not found.", 404, { requestId });

  const [pagamentos, vendedor, logo] = await Promise.all([
    pagamentosDaFatura(fatura.id, authz.org.orgId),
    fatura.vendedor ? Promise.resolve(fatura.vendedor) : configuracaoDasFaturas(authz.org.orgId).then(vendedorDaConfiguracao),
    logoDasFaturas(authz.org.orgId),
  ]);

  let corpo: Uint8Array;
  try {
    corpo = await pdfDaFatura({ ...fatura, pago_paise: somaDosPagamentos(pagamentos), vendedor, logo });
  } catch {
    return fail("internal_error", "Could not create the PDF.", 500, { requestId });
  }
  return new Response(new Uint8Array(corpo), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": disposicaoDoDownload(fatura.numero_texto ?? "Invoice draft", fatura.cliente_nome, "invoice.pdf"),
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
    },
  });
}
