import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { faturaDaOrganizacao } from "@/lib/invoices/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

/** Voids an issued invoice. It keeps its number, so the sequence has no gaps to explain. Final. */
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
  if (fatura.status !== "issued") {
    return fail("conflict", "Only an issued invoice can be voided. Delete a draft instead.", 409, { requestId });
  }

  const { data, error } = await createAdminClient()
    .from("invoices")
    .update({ status: "void", anulada_em: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", fatura.id)
    .eq("organization_id", authz.org.orgId)
    .eq("status", "issued")
    .select("id")
    .maybeSingle();
  if (error) return fail("internal_error", "Could not void the invoice.", 500, { requestId });
  if (!data) return fail("conflict", "This invoice is no longer issued.", 409, { requestId });

  void audit({
    action: "invoice.voided",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice",
    resourceId: fatura.id,
    metadata: { numero: fatura.numero_texto },
  });
  return ok({ id: fatura.id }, { requestId });
}
