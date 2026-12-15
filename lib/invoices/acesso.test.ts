import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { capacidadesLigadas } from "@/lib/organizacao/capacidades";

import { CHAVE_DA_LISTA, orgsComInvoices } from "./acesso";

const A = "538747c6-9f68-490a-a6f6-2fefb1057dc0";

function banco(resposta: () => Promise<{ data: unknown; error: unknown }>) {
  const consultas: string[] = [];
  const db = {
    from(tabela: string) {
      consultas.push(tabela);
      const cadeia = {
        select: () => cadeia,
        eq: (_c: string, v: string) => {
          consultas.push(v);
          return cadeia;
        },
        maybeSingle: resposta,
      };
      return cadeia;
    },
  };
  return { db: db as unknown as SupabaseClient, consultas };
}

describe("the invoices allow-list fails closed", () => {
  it("reads the installation key, never the organization's settings", async () => {
    const { db, consultas } = banco(async () => ({ data: { valor: A }, error: null }));
    expect(await orgsComInvoices(db)).toEqual([A]);
    expect(consultas).toEqual(["platform_config", CHAVE_DA_LISTA]);
  });

  it("a missing row, a refused read or a thrown error all mean nobody", async () => {
    expect(await orgsComInvoices(banco(async () => ({ data: null, error: null })).db)).toEqual([]);
    expect(await orgsComInvoices(banco(async () => ({ data: null, error: { message: "denied" } })).db)).toEqual([]);
    expect(
      await orgsComInvoices(
        banco(async () => {
          throw new Error("network");
        }).db,
      ),
    ).toEqual([]);
  });
});

describe("the invoices capability (menu door)", () => {
  it("needs both the installed module and the installation's allow-list", () => {
    expect(capacidadesLigadas({}, ["invoices"], false, true)).toContain("invoices");
    expect(capacidadesLigadas({}, ["invoices"], false, false)).not.toContain("invoices");
    expect(capacidadesLigadas({}, [], false, true)).not.toContain("invoices");
  });

  it("nothing an organization admin writes in settings turns it on", () => {
    const settings = { invoices: { enabled: true }, capacidades: ["invoices"] };
    expect(capacidadesLigadas(settings, ["invoices"])).not.toContain("invoices");
  });
});
