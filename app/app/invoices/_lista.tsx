"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  FORMATOS,
  ROTULO_DA_SITUACAO,
  ROTULO_DO_FORMATO,
  formatarData,
  formatarRupias,
  type FormatoDaFatura,
  type SituacaoDaFatura,
} from "@/lib/invoices/regras";
import type { ConfiguracaoDasFaturas } from "@/lib/invoices/servidor";

import { VARIANTE_DA_SITUACAO, chamar } from "./_api";

export type FaturaNaLista = {
  id: string;
  numero: string | null;
  cliente: string;
  dataEmissao: string;
  vencimento: string | null;
  total: number;
  pago: number;
  situacao: SituacaoDaFatura;
};

export function ListaDeFaturas(props: { faturas: FaturaNaLista[]; configuracao: ConfiguracaoDasFaturas }) {
  const router = useRouter();
  const [cliente, setCliente] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [mostrarConfiguracao, setMostrarConfiguracao] = useState(!props.configuracao.vendedor_nome);

  const emAberto = props.faturas.filter((f) => ["unpaid", "partially_paid", "overdue"].includes(f.situacao));
  const saldoEmAberto = emAberto.reduce((s, f) => s + (f.total - f.pago), 0);
  const vencidas = props.faturas.filter((f) => f.situacao === "overdue").length;

  async function criar() {
    if (!cliente.trim()) return;
    setOcupado(true);
    const r = await chamar<{ id: string }>("POST", "/api/v1/invoices", { cliente_nome: cliente.trim() });
    setOcupado(false);
    if (!r.ok) return void toast.error(r.mensagem);
    router.push(`/app/invoices/${r.data.id}`);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="font-medium">New invoice</h2>
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              void criar();
            }}
          >
            <Input
              value={cliente}
              onChange={(e) => setCliente(e.target.value)}
              placeholder="Client or company name"
              aria-label="Client or company name"
              maxLength={200}
            />
            <Button type="submit" disabled={ocupado || !cliente.trim()}>
              Create draft
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">
            A draft has no number yet. It gets the next number when you issue it.
          </p>
        </Card>
        <Card className="flex flex-col justify-center gap-1 p-4">
          <span className="text-xs text-muted-foreground">Outstanding</span>
          <span className="text-2xl font-semibold tabular-nums">{formatarRupias(saldoEmAberto)}</span>
          <span className="text-xs text-muted-foreground">
            {emAberto.length} open invoice{emAberto.length === 1 ? "" : "s"}
            {vencidas ? `, ${vencidas} overdue` : ""}
          </span>
        </Card>
      </div>

      <Card className="p-0">
        {props.faturas.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No invoices yet. Create a draft above to start.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {props.faturas.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="font-medium">
                    <Link href={`/app/invoices/${f.id}`} className="hover:underline">
                      {f.numero ?? "Draft"}
                    </Link>
                  </TableCell>
                  <TableCell>{f.cliente}</TableCell>
                  <TableCell>{formatarData(f.dataEmissao)}</TableCell>
                  <TableCell>{formatarData(f.vencimento)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatarRupias(f.total)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {f.situacao === "void" || f.situacao === "draft" ? "" : formatarRupias(Math.max(f.total - f.pago, 0))}
                  </TableCell>
                  <TableCell>
                    <Badge variant={VARIANTE_DA_SITUACAO[f.situacao]}>{ROTULO_DA_SITUACAO[f.situacao]}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <Card className="p-4">
        <button
          type="button"
          className="flex w-full items-center justify-between text-left"
          onClick={() => setMostrarConfiguracao((v) => !v)}
          aria-expanded={mostrarConfiguracao}
        >
          <span>
            <span className="font-medium">Invoice settings</span>
            <span className="block text-xs text-muted-foreground">
              Number prefix, your details and how clients pay you. Printed on new invoices.
            </span>
          </span>
          <span className="text-sm text-muted-foreground">{mostrarConfiguracao ? "Hide" : "Edit"}</span>
        </button>
        {mostrarConfiguracao ? <FormularioDeConfiguracao inicial={props.configuracao} /> : null}
      </Card>
    </div>
  );
}

function FormularioDeConfiguracao({ inicial }: { inicial: ConfiguracaoDasFaturas }) {
  const router = useRouter();
  const [c, setC] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [enviandoLogo, setEnviandoLogo] = useState(false);
  const campo = (k: Exclude<keyof ConfiguracaoDasFaturas, "tem_logo" | "formato_padrao">) => ({
    value: c[k] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setC({ ...c, [k]: e.target.value }),
  });

  async function salvar() {
    setOcupado(true);
    const { tem_logo: _semLogo, ...corpo } = c;
    void _semLogo;
    const r = await chamar("PUT", "/api/v1/invoices/configuracao", corpo);
    setOcupado(false);
    if (!r.ok) return void toast.error(r.mensagem);
    toast.success("Invoice settings saved.");
    router.refresh();
  }

  async function enviarLogo(arquivo: File) {
    setEnviandoLogo(true);
    const form = new FormData();
    form.set("file", arquivo);
    const r = await fetch("/api/v1/invoices/configuracao/logo", { method: "POST", body: form }).catch(() => null);
    setEnviandoLogo(false);
    if (!r?.ok) {
      const json = (await r?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return void toast.error(json?.error?.message ?? "Could not upload the logo.");
    }
    toast.success("Logo uploaded.");
    router.refresh();
  }

  async function removerLogo() {
    const r = await chamar("DELETE", "/api/v1/invoices/configuracao/logo");
    if (!r.ok) return void toast.error(r.mensagem);
    toast.success("Logo removed.");
    router.refresh();
  }

  return (
    <form
      className="mt-4 grid gap-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void salvar();
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="inv-prefixo">Number prefix</Label>
        <Input id="inv-prefixo" {...campo("prefixo")} maxLength={12} />
        <span className="text-xs text-muted-foreground">
          {`Numbers continue one series, like ${c.prefixo || ""}009, ${c.prefixo || ""}010. They don't restart each year.`}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="inv-formato">Default PDF format</Label>
        <select
          id="inv-formato"
          className="h-9 rounded-md border bg-background px-3 text-sm"
          value={c.formato_padrao}
          onChange={(e) => setC({ ...c, formato_padrao: e.target.value as FormatoDaFatura })}
        >
          {FORMATOS.map((f) => (
            <option key={f} value={f}>
              {ROTULO_DO_FORMATO[f]}
            </option>
          ))}
        </select>
        <span className="text-xs text-muted-foreground">New invoices start with this one. Each invoice can switch.</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="inv-logo">Invoice logo</Label>
        <Input
          id="inv-logo"
          type="file"
          accept="image/png,image/jpeg"
          disabled={enviandoLogo}
          onChange={(e) => {
            const arquivo = e.target.files?.[0];
            if (arquivo) void enviarLogo(arquivo);
            e.target.value = "";
          }}
        />
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          {c.tem_logo ? "A logo is uploaded. Uploading another replaces it." : "PNG or JPG, up to 400 KB. Printed on every invoice."}
          {c.tem_logo ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => void removerLogo()}>
              Remove
            </Button>
          ) : null}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="inv-nome">Your name or business name</Label>
        <Input id="inv-nome" {...campo("vendedor_nome")} maxLength={200} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="inv-pan">PAN</Label>
        <Input id="inv-pan" {...campo("vendedor_pan")} maxLength={10} placeholder="ABCDE1234F" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="inv-endereco">Address</Label>
        <Textarea id="inv-endereco" rows={3} {...campo("vendedor_endereco")} maxLength={1000} />
      </div>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="inv-email">Email</Label>
          <Input id="inv-email" type="email" {...campo("vendedor_email")} maxLength={200} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="inv-telefone">Phone</Label>
          <Input id="inv-telefone" {...campo("vendedor_telefone")} maxLength={60} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="inv-banco">Bank details</Label>
        <Textarea
          id="inv-banco"
          rows={4}
          {...campo("dados_bancarios")}
          maxLength={1000}
          placeholder={"Account name\nAccount number\nIFSC\nBank and branch"}
        />
      </div>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="inv-upi">UPI ID</Label>
          <Input id="inv-upi" {...campo("upi")} maxLength={100} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="inv-notas">Default notes on new invoices</Label>
          <Textarea id="inv-notas" rows={3} {...campo("notas_padrao")} maxLength={2000} />
        </div>
      </div>
      <div className="md:col-span-2">
        <Button type="submit" disabled={ocupado}>
          Save settings
        </Button>
      </div>
    </form>
  );
}
