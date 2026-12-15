import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { SERIE_CONTINUA, anoDaData, numeroDaFatura } from "@/lib/invoices/regras";
import { configuracaoDasFaturas, faturaDaOrganizacao, vendedorDaConfiguracao } from "@/lib/invoices/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

/**
 * Issues a draft: gives it the next number of the organization's single series
 * (AM009, AM010...: it does not restart each year) and freezes
 * the seller and payment details onto it, so later settings edits never change
 * an invoice that was already sent.
 */
export async function POST(_req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;
  const { id } = await ctx.params;

  const fatura = await faturaDaOrganizacao(id, authz.org.orgId);
  if (!fatura) return fail("not_found", "Not found.", 404, { requestId });
  if (fatura.status !== "draft") return fail("conflict", "This invoice is already issued.", 409, { requestId });
  if (fatura.itens.length === 0) return fail("validation_failed", "Add at least one line item first.", 422, { requestId });

  const config = await configuracaoDasFaturas(authz.org.orgId);
  const ano = anoDaData(fatura.data_emissao);
  const admin = createAdminClient();
  const { data: numero, error: erroDoNumero } = await admin.rpc("fn_invoices_aloca_numero", {
    p_org: authz.org.orgId,
    p_ano: SERIE_CONTINUA,
  });
  if (erroDoNumero || typeof numero !== "number") {
    return fail("internal_error", "Could not allocate an invoice number.", 500, { requestId });
  }
  const numeroTexto = numeroDaFatura(config.prefixo, numero);

  // Compare-and-set on `status = 'draft'`: two clicks issue once. The losing
  // click's number is skipped, never reused, like a voided invoice's.
  const { data: emitida, error } = await admin
    .from("invoices")
    .update({
      status: "issued",
      numero,
      ano,
      numero_texto: numeroTexto,
      vendedor: vendedorDaConfiguracao(config),
      emitida_em: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", fatura.id)
    .eq("organization_id", authz.org.orgId)
    .eq("status", "draft")
    .select("id")
    .maybeSingle();
  if (error) return fail("internal_error", "Could not issue the invoice.", 500, { requestId });
  if (!emitida) return fail("conflict", "This invoice is already issued.", 409, { requestId });

  void audit({
    action: "invoice.issued",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice",
    resourceId: fatura.id,
    metadata: { numero: numeroTexto, total_paise: fatura.total_paise },
  });
  return ok({ id: fatura.id, numero: numeroTexto }, { requestId });
}
