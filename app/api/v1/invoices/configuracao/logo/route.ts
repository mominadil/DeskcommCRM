import { randomUUID } from "node:crypto";

import { type NextRequest } from "next/server";

import { ok, fail } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { farejarTipo } from "@/lib/branding/logo-arquivo";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { seInvoicesFechadas } from "@/lib/invoices/acesso";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The PDF library draws PNG and JPEG only; the type is decided by the bytes, never the name. */
const TETO_DO_LOGO = 400 * 1024;

/**
 * The logo printed on invoices. Separate from the organization's brand logo on
 * purpose: the invoice may be issued in a person's name, not the company's.
 */
export async function POST(req: NextRequest): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;

  const form = await req.formData().catch(() => null);
  const arquivo = form?.get("file");
  if (!(arquivo instanceof File)) return fail("validation_failed", "Choose a PNG or JPG file.", 422, { requestId });
  if (arquivo.size > TETO_DO_LOGO) return fail("validation_failed", "The logo must be 400 KB or smaller.", 422, { requestId });
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const tipo = farejarTipo(bytes);
  if (!tipo) {
    return fail("validation_failed", "Use a PNG or JPG. SVG and other formats can't be printed on the PDF.", 422, { requestId });
  }

  const { error } = await createAdminClient()
    .from("invoice_settings")
    .upsert(
      {
        organization_id: authz.org.orgId,
        logo: Buffer.from(bytes).toString("base64"),
        logo_tipo: tipo,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "organization_id" },
    );
  if (error) return fail("internal_error", "Could not save the logo.", 500, { requestId });

  void audit({
    action: "invoice_settings.logo_saved",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice_settings",
    resourceId: authz.org.orgId,
    metadata: { tipo, bytes: bytes.length },
  });
  return ok({ saved: true }, { requestId });
}

export async function DELETE(): Promise<Response> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "invoices" });
  if (!authz.ok) return authz.response;
  const fechadas = await seInvoicesFechadas(authz.org.orgId, requestId);
  if (fechadas) return fechadas;

  const { error } = await createAdminClient()
    .from("invoice_settings")
    .update({ logo: null, logo_tipo: null, updated_at: new Date().toISOString() })
    .eq("organization_id", authz.org.orgId);
  if (error) return fail("internal_error", "Could not remove the logo.", 500, { requestId });

  void audit({
    action: "invoice_settings.logo_removed",
    organizationId: authz.org.orgId,
    actorUserId: authz.user.id,
    requestId,
    resourceType: "invoice_settings",
    resourceId: authz.org.orgId,
    metadata: {},
  });
  return ok({ removed: true }, { requestId });
}
