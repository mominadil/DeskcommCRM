import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";
import { z } from "zod";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { FORMATOS, GSTIN, hojeNaIndia, itensSchema, totalDaFatura } from "@/lib/invoices/regras";
import { configuracaoDasFaturas } from "@/lib/invoices/servidor";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const DATA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const GSTIN_DO_CLIENTE = z
  .string()
  .trim()
  .toUpperCase()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || GSTIN.test(v), "That doesn't look like a GSTIN (15 characters, like 24ABCDE1234F1Z5).");

const criarSchema = z.strictObject({
  cliente_nome: z.string().trim().min(1).max(200),
  cliente_endereco: z.string().trim().max(1000).nullish(),
  cliente_attn: z.string().trim().max(200).nullish(),
  cliente_gstin: GSTIN_DO_CLIENTE,
  formato: z.enum(FORMATOS).optional(),
  data_emissao: DATA.optional(),
  vencimento: DATA.nullish(),
  itens: itensSchema.optional(),
  notas: z.string().trim().max(4000).nullish(),
});

/** Creates a draft. It has no number until it is issued. */
export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;

  const parsed = criarSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail("validation_failed", "Add the client's name.", 422, {
      requestId,
      details: parsed.error.flatten().fieldErrors as Record<string, unknown>,
    });
  }
  const d = parsed.data;
  const itens = d.itens ?? [];
  const config = await configuracaoDasFaturas(authz.org.orgId);
  const { data, error } = await createAdminClient()
    .from("invoices")
    .insert({
      organization_id: authz.org.orgId,
      cliente_nome: d.cliente_nome,
      cliente_endereco: d.cliente_endereco ?? null,
      cliente_attn: d.cliente_attn ?? null,
      cliente_gstin: d.cliente_gstin ?? null,
      // The organization's default format, chosen once; each invoice can switch later.
      formato: d.formato ?? config.formato_padrao,
      data_emissao: d.data_emissao ?? hojeNaIndia(),
      vencimento: d.vencimento ?? null,
      itens,
      total_paise: totalDaFatura(itens),
      notas: d.notas ?? config.notas_padrao ?? null,
      created_by: authz.user.id,
    })
    .select("id")
    .single();
  if (error) return fail("internal_error", "Could not create the invoice.", 500, { requestId });

  void audit({
    action: "invoice.created",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice",
    resourceId: data.id,
    metadata: { itens: itens.length },
  });
  return ok({ id: data.id }, { requestId });
}
