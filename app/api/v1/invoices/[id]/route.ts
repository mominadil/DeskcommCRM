import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail, noContent } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { FORMATOS, GSTIN, itensSchema, totalDaFatura } from "@/lib/invoices/regras";
import { faturaDaOrganizacao, pagamentosDaFatura, somaDosPagamentos } from "@/lib/invoices/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

interface RouteCtx {
  params: Promise<{ id: string }>;
}

const DATA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const GSTIN_DO_CLIENTE = z
  .string()
  .trim()
  .toUpperCase()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || GSTIN.test(v), "That doesn't look like a GSTIN (15 characters, like 24ABCDE1234F1Z5).");

const salvarSchema = z.strictObject({
  cliente_nome: z.string().trim().min(1).max(200).optional(),
  cliente_endereco: z.string().trim().max(1000).nullish(),
  cliente_attn: z.string().trim().max(200).nullish(),
  cliente_gstin: GSTIN_DO_CLIENTE,
  formato: z.enum(FORMATOS).optional(),
  data_emissao: DATA.optional(),
  vencimento: DATA.nullish(),
  itens: itensSchema.optional(),
  notas: z.string().trim().max(4000).nullish(),
});

/**
 * Edits an invoice, issued ones included (the owner's decision: no GST, so a
 * sent invoice can be corrected; the number never changes and every edit is in
 * the audit log). A voided invoice is final.
 */
export async function PATCH(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;
  const { id } = await ctx.params;

  const parsed = salvarSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", "Check the invoice fields.", 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const fatura = await faturaDaOrganizacao(id, authz.org.orgId);
  if (!fatura) return fail("not_found", "Not found.", 404, { requestId });
  if (fatura.status === "void") return fail("conflict", "A voided invoice can't be edited.", 409, { requestId });

  const mudanca: Record<string, unknown> = { ...parsed.data, updated_at: new Date().toISOString() };
  if (parsed.data.itens) {
    const total = totalDaFatura(parsed.data.itens);
    // A total below what was already received would make the invoice say it is
    // overpaid. Remove the payment first if the amount really went down.
    if (fatura.status === "issued") {
      const pago = somaDosPagamentos(await pagamentosDaFatura(fatura.id, authz.org.orgId));
      if (total < pago) {
        return fail("conflict", "The new total is less than the payments already recorded.", 409, { requestId });
      }
    }
    mudanca.total_paise = total;
  }

  const { error } = await createAdminClient()
    .from("invoices")
    .update(mudanca)
    .eq("id", fatura.id)
    .eq("organization_id", authz.org.orgId)
    .neq("status", "void");
  if (error) return fail("internal_error", "Could not save the invoice.", 500, { requestId });

  void audit({
    action: "invoice.updated",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice",
    resourceId: fatura.id,
    metadata: { campos: Object.keys(parsed.data), status: fatura.status, numero: fatura.numero_texto },
  });
  return ok({ id: fatura.id }, { requestId });
}

/** Only a draft can be deleted: an issued invoice has a number and is voided instead. */
export async function DELETE(_req: NextRequest, ctx: RouteCtx): Promise<Response> {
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
  if (fatura.status !== "draft") {
    return fail("conflict", "An issued invoice can't be deleted. Void it instead.", 409, { requestId });
  }

  const { error } = await createAdminClient()
    .from("invoices")
    .delete()
    .eq("id", fatura.id)
    .eq("organization_id", authz.org.orgId)
    .eq("status", "draft");
  if (error) return fail("internal_error", "Could not delete the draft.", 500, { requestId });

  void audit({
    action: "invoice.deleted",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice",
    resourceId: fatura.id,
    metadata: {},
  });
  return noContent(requestId);
}
