/**
 * The installation's invoices allow-list: the `platform_config` row
 * `INVOICES_ORG_IDS` (comma-separated organization UUIDs). Only the
 * installation writes it; nothing an organization admin saves turns it on.
 *
 * Lives apart from `acesso.ts` (which is server-only and resolves the session)
 * so `lib/organizacao/capacidades.ts` can ask the same question without
 * pulling the session helpers in. Never throws: any failure is an empty list.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";

import { orgsDaLista } from "./regras";

export const CHAVE_DA_LISTA = "INVOICES_ORG_IDS";

export async function orgsComInvoices(db: SupabaseClient): Promise<string[]> {
  try {
    const { data, error } = await db.from("platform_config").select("valor").eq("chave", CHAVE_DA_LISTA).maybeSingle();
    if (error) {
      // 42501: a session client (products routes pass one) may not read installation
      // config at all. That is an expected "no", not something to log on every request.
      if (error.code !== "42501") {
        logger.warn("invoices: allow-list read refused, treating as empty", { detalhe: error.message });
      }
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
