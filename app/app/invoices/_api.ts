import type { SituacaoDaFatura } from "@/lib/invoices/regras";

/** Calls an invoice route and returns the server's own message when it refuses. */
export async function chamar<T = unknown>(
  metodo: "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  corpo?: unknown,
): Promise<{ ok: true; data: T } | { ok: false; mensagem: string }> {
  try {
    const r = await fetch(url, {
      method: metodo,
      headers: corpo === undefined ? undefined : { "content-type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    if (r.status === 204) return { ok: true, data: undefined as T };
    const json = (await r.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
    if (!r.ok) return { ok: false, mensagem: json?.error?.message ?? "Something went wrong. Try again." };
    return { ok: true, data: json?.data as T };
  } catch {
    return { ok: false, mensagem: "Could not reach the server. Check the connection and try again." };
  }
}

export const VARIANTE_DA_SITUACAO: Record<SituacaoDaFatura, "neutral" | "info" | "success" | "warning" | "error"> = {
  draft: "neutral",
  unpaid: "info",
  partially_paid: "warning",
  paid: "success",
  overdue: "error",
  void: "neutral",
};
