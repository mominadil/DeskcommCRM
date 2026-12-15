import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";

import { fail, noContent } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { ehUuid, faturaDaOrganizacao } from "@/lib/invoices/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string; pagamentoId: string }>;
}

/** Removes a payment recorded by mistake. The audit log keeps that it existed. */
export async function DELETE(_req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;
  const { id, pagamentoId } = await ctx.params;
  if (!ehUuid(pagamentoId)) return fail("not_found", "Not found.", 404, { requestId });

  const fatura = await faturaDaOrganizacao(id, authz.org.orgId);
  if (!fatura) return fail("not_found", "Not found.", 404, { requestId });
  if (fatura.status === "void") return fail("conflict", "A voided invoice can't be changed.", 409, { requestId });

  const { data, error } = await createAdminClient()
    .from("invoice_payments")
    .delete()
    .eq("id", pagamentoId)
    .eq("invoice_id", fatura.id)
    .eq("organization_id", authz.org.orgId)
    .select("valor_paise")
    .maybeSingle();
  if (error) return fail("internal_error", "Could not remove the payment.", 500, { requestId });
  if (!data) return fail("not_found", "Not found.", 404, { requestId });

  void audit({
    action: "invoice.payment_deleted",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice",
    resourceId: fatura.id,
    metadata: { pagamento_id: pagamentoId, valor_paise: Number(data.valor_paise), numero: fatura.numero_texto },
  });
  return noContent(requestId);
}
