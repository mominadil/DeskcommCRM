import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { FORMATOS, PAN } from "@/lib/invoices/regras";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const configuracaoSchema = z.strictObject({
  prefixo: z.string().trim().regex(/^[A-Za-z0-9/_-]{0,12}$/, "Letters, digits, - / _ only, up to 12."),
  formato_padrao: z.enum(FORMATOS),
  vendedor_nome: texto(200),
  vendedor_pan: z
    .string()
    .trim()
    .toUpperCase()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || PAN.test(v), "That doesn't look like a PAN (10 characters, like ABCDE1234F)."),
  vendedor_endereco: texto(1000),
  vendedor_email: texto(200),
  vendedor_telefone: texto(60),
  dados_bancarios: texto(1000),
  upi: texto(100),
  notas_padrao: texto(2000),
});

/**
 * The seller and payment details printed on new invoices, and the number
 * prefix. Issued invoices keep the details they were issued with.
 */
export async function PUT(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;

  const parsed = configuracaoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", "Check the invoice settings.", 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const { error } = await createAdminClient()
    .from("invoice_settings")
    .upsert(
      { organization_id: authz.org.orgId, ...parsed.data, updated_at: new Date().toISOString() },
      { onConflict: "organization_id" },
    );
  if (error) return fail("internal_error", "Could not save the settings.", 500, { requestId });

  void audit({
    action: "invoice_settings.saved",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice_settings",
    resourceId: authz.org.orgId,
    metadata: { campos: Object.keys(parsed.data).filter((k) => parsed.data[k as keyof typeof parsed.data] !== null) },
  });
  return ok({ saved: true }, { requestId });
}
