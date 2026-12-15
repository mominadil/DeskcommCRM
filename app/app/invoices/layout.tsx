import { notFound, redirect } from "next/navigation";

import { acessoDasInvoices } from "@/lib/invoices/acesso";

/**
 * Sales CRM fork (migration 8002): the invoice screens exist only for an admin
 * of an organization on the installation's allow-list, with the module installed.
 * Everyone else gets "not found", as if the screens did not exist.
 */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const acesso = await acessoDasInvoices();
  if (!acesso.ok) {
    if (acesso.motivo === "unauthenticated") redirect("/login");
    notFound();
  }
  return children;
}
