/**
 * Who may use invoices. Two conditions, both checked on the server:
 *
 *  1. the `invoices` table module is installed (`/admin/modulos`), and
 *  2. the ACTIVE organization is on the installation's allow-list, the
 *     `platform_config` row `INVOICES_ORG_IDS` (comma-separated UUIDs).
 *
 * The allow-list is the installation's decision, never the organization's:
 * nothing an organization admin can write turns it on. Every page and route
 * calls this, and the menu door follows the same answer, so hiding the door is
 * not what keeps another organization out. Fails closed: a read error means no.
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { fail } from "@/lib/api/wrappers";
import { loadAuthUser, resolveActiveOrg } from "@/lib/auth/server";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

import { orgNaLista, orgsDaLista } from "./regras";

export const CHAVE_DA_LISTA = "INVOICES_ORG_IDS";

/** The organizations allowed to use invoices. Never throws: any failure is an empty list. */
export async function orgsComInvoices(db: SupabaseClient): Promise<string[]> {
  try {
    const { data, error } = await db.from("platform_config").select("valor").eq("chave", CHAVE_DA_LISTA).maybeSingle();
    if (error) {
      logger.warn("invoices: allow-list read refused, treating as empty", { detalhe: error.message });
      return [];
    }
    return orgsDaLista((data as { valor?: string | null } | null)?.valor);
  } catch (erro) {
    logger.warn("invoices: allow-list read failed, treating as empty", {
      detalhe: erro instanceof Error ? erro.message : String(erro),
    });
    return [];
  }
}

export async function invoicesLiberadas(orgId: string, db: SupabaseClient = createAdminClient()): Promise<boolean> {
  const [instalado, lista] = await Promise.all([moduloLigado(db, "invoices"), orgsComInvoices(db)]);
  return instalado && orgNaLista(orgId, lista);
}

/** 404 for every route while this organization may not use invoices, so the module looks absent. */
export async function seInvoicesFechadas(orgId: string, requestId: string): Promise<Response | null> {
  if (await invoicesLiberadas(orgId)) return null;
  return fail("not_found", "Not found.", 404, { requestId });
}

/**
 * The pages' check: signed in, an active organization on the allow-list, and
 * the admin role in it. Anything else is "not found" for the page.
 */
export async function acessoDasInvoices() {
  const user = await loadAuthUser();
  if (!user) return { ok: false as const, motivo: "unauthenticated" as const };
  const org = await resolveActiveOrg(user);
  if (!org || org.role !== "admin") return { ok: false as const, motivo: "not_found" as const };
  if (!(await invoicesLiberadas(org.orgId))) return { ok: false as const, motivo: "not_found" as const };
  return { ok: true as const, user, org };
}
