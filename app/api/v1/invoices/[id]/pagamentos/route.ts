import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { formatarRupias } from "@/lib/invoices/regras";
import { faturaDaOrganizacao, pagamentosDaFatura, somaDosPagamentos } from "@/lib/invoices/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

const pagamentoSchema = z.strictObject({
  pago_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  valor_paise: z.number().int().positive().max(100_000_000_000),
  metodo: z.string().trim().max(60).nullish(),
  referencia: z.string().trim().max(200).nullish(),
});

/** Records a payment received. Paid and balance are worked out from the payments, never stored. */
export async function POST(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;
  const { id } = await ctx.params;

  const parsed = pagamentoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", "Enter the date and the amount received.", 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const fatura = await faturaDaOrganizacao(id, authz.org.orgId);
  if (!fatura) return fail("not_found", "Not found.", 404, { requestId });
  if (fatura.status !== "issued") {
    return fail("conflict", "Payments are recorded on issued invoices only.", 409, { requestId });
  }
  const saldo = fatura.total_paise - somaDosPagamentos(await pagamentosDaFatura(fatura.id, authz.org.orgId));
  if (parsed.data.valor_paise > saldo) {
    return fail("validation_failed", `The amount is more than the balance due (${formatarRupias(Math.max(saldo, 0))}).`, 422, {
      requestId,
    });
  }

  const { data, error } = await createAdminClient()
    .from("invoice_payments")
    .insert({
      organization_id: authz.org.orgId,
      invoice_id: fatura.id,
      pago_em: parsed.data.pago_em,
      valor_paise: parsed.data.valor_paise,
      metodo: parsed.data.metodo ?? null,
      referencia: parsed.data.referencia ?? null,
      created_by: authz.user.id,
    })
    .select("id")
    .single();
  if (error) return fail("internal_error", "Could not record the payment.", 500, { requestId });

  void audit({
    action: "invoice.payment_added",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice",
    resourceId: fatura.id,
    metadata: { pagamento_id: data.id, valor_paise: parsed.data.valor_paise, numero: fatura.numero_texto },
  });
  return ok({ id: data.id }, { requestId });
}
