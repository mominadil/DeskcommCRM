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
import { Textarea } from "@/components/ui/textarea";
import {
  FORMATOS,
  ROTULO_DA_SITUACAO,
  ROTULO_DO_FORMATO,
  formatarData,
  formatarRupias,
  rupiasParaPaise,
  totalDaFatura,
  valorDaLinha,
  type FormatoDaFatura,
  type SituacaoDaFatura,
} from "@/lib/invoices/regras";
import type { Fatura, Pagamento } from "@/lib/invoices/servidor";

import { VARIANTE_DA_SITUACAO, chamar } from "../_api";

type LinhaEditavel = { descricao: string; quantidade: string; preco: string };

function paraTexto(paise: number): string {
  return (paise / 100).toFixed(2).replace(/\.00$/, "");
}

/** The editable lines, read back into numbers. Null with a message when a line can't be read. */
function lerLinhas(linhas: LinhaEditavel[]) {
  const itens = [];
  for (const [i, l] of linhas.entries()) {
    if (!l.descricao.trim() && !l.quantidade.trim() && !l.preco.trim()) continue;
    const quantidade = Number(l.quantidade.replace(",", "."));
    const preco = rupiasParaPaise(l.preco);
    if (!l.descricao.trim()) return { erro: `Line ${i + 1} needs a description.` };
    if (!Number.isFinite(quantidade) || quantidade <= 0) return { erro: `Line ${i + 1}: the quantity must be more than 0.` };
    if (preco === null) return { erro: `Line ${i + 1}: enter the rate as an amount, like 15000 or 15000.50.` };
    itens.push({ descricao: l.descricao.trim(), quantidade, preco_paise: preco });
  }
  return { itens };
}

export function EditorDaFatura(props: { fatura: Fatura; pagamentos: Pagamento[]; situacao: SituacaoDaFatura; hoje: string }) {
  const router = useRouter();
  const f = props.fatura;
  const anulada = f.status === "void";
  const [cliente, setCliente] = useState(f.cliente_nome);
  const [attn, setAttn] = useState(f.cliente_attn ?? "");
  const [endereco, setEndereco] = useState(f.cliente_endereco ?? "");
  const [gstin, setGstin] = useState(f.cliente_gstin ?? "");
  const [formato, setFormato] = useState<FormatoDaFatura>(f.formato);
  const [emissao, setEmissao] = useState(f.data_emissao);
  const [vencimento, setVencimento] = useState(f.vencimento ?? "");
  const [notas, setNotas] = useState(f.notas ?? "");
  const [linhas, setLinhas] = useState<LinhaEditavel[]>(
    f.itens.length
      ? f.itens.map((i) => ({ descricao: i.descricao, quantidade: String(i.quantidade), preco: paraTexto(i.preco_paise) }))
      : [{ descricao: "", quantidade: "1", preco: "" }],
  );
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState<null | "emitir" | "anular" | "apagar">(null);

  const lidas = lerLinhas(linhas);
  const totalNaTela = "itens" in lidas && lidas.itens ? totalDaFatura(lidas.itens) : null;
  const pago = props.pagamentos.reduce((s, p) => s + p.valor_paise, 0);

  function mudarLinha(i: number, k: keyof LinhaEditavel, v: string) {
    setLinhas(linhas.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  }

  async function salvar(): Promise<boolean> {
    if (!cliente.trim()) {
      toast.error("Add the client's name.");
      return false;
    }
    if (!("itens" in lidas) || !lidas.itens) {
      toast.error("erro" in lidas ? lidas.erro : "Check the line items.");
      return false;
    }
    setOcupado(true);
    const r = await chamar("PATCH", `/api/v1/invoices/${f.id}`, {
      cliente_nome: cliente.trim(),
      cliente_attn: attn.trim() || null,
      cliente_endereco: endereco.trim() || null,
      cliente_gstin: gstin.trim() || null,
      formato,
      data_emissao: emissao,
      vencimento: vencimento || null,
      notas: notas.trim() || null,
      itens: lidas.itens,
    });
    setOcupado(false);
    if (!r.ok) {
      toast.error(r.mensagem);
      return false;
    }
    return true;
  }

  async function salvarETerminar() {
    if (!(await salvar())) return;
    toast.success("Invoice saved.");
    router.refresh();
  }

  async function acao(tipo: "emitir" | "anular" | "apagar") {
    setConfirmando(null);
    if (tipo === "emitir" && !(await salvar())) return;
    setOcupado(true);
    const r =
      tipo === "apagar"
        ? await chamar("DELETE", `/api/v1/invoices/${f.id}`)
        : await chamar<{ numero?: string }>("POST", `/api/v1/invoices/${f.id}/${tipo}`);
    setOcupado(false);
    if (!r.ok) return void toast.error(r.mensagem);
    if (tipo === "apagar") {
      toast.success("Draft deleted.");
      return router.push("/app/invoices");
    }
    toast.success(tipo === "emitir" ? `Issued as ${(r.data as { numero?: string })?.numero ?? "a new invoice"}.` : "Invoice voided.");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/app/invoices" className="text-sm text-muted-foreground hover:underline">
            ← Invoices
          </Link>
          <h1 className="mt-1 flex items-center gap-3 text-2xl font-semibold tracking-tight">
            {f.numero_texto ?? "Draft invoice"}
            <Badge variant={VARIANTE_DA_SITUACAO[props.situacao]}>{ROTULO_DA_SITUACAO[props.situacao]}</Badge>
          </h1>
          {f.status === "issued" ? (
            <p className="text-sm text-muted-foreground">
              Issued invoices can still be edited. The number stays the same and every change is kept in the audit log.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <a href={`/api/v1/invoices/${f.id}/pdf`}>Download PDF</a>
          </Button>
          {!anulada ? (
            <Button onClick={() => void salvarETerminar()} disabled={ocupado}>
              Save
            </Button>
          ) : null}
          {f.status === "draft" ? (
            confirmando === "emitir" ? (
              <Button onClick={() => void acao("emitir")} disabled={ocupado}>
                Confirm: issue with the next number
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setConfirmando("emitir")} disabled={ocupado}>
                Issue invoice
              </Button>
            )
          ) : null}
          {f.status === "issued" ? (
            confirmando === "anular" ? (
              <Button variant="destructive" onClick={() => void acao("anular")} disabled={ocupado}>
                Confirm void (can't be undone)
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setConfirmando("anular")} disabled={ocupado}>
                Void
              </Button>
            )
          ) : null}
          {f.status === "draft" ? (
            confirmando === "apagar" ? (
              <Button variant="destructive" onClick={() => void acao("apagar")} disabled={ocupado}>
                Confirm delete
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setConfirmando("apagar")} disabled={ocupado}>
                Delete draft
              </Button>
            )
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="font-medium">Bill to</h2>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cliente">Client or company</Label>
            <Input id="cliente" value={cliente} onChange={(e) => setCliente(e.target.value)} maxLength={200} disabled={anulada} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="attn">Attention (optional)</Label>
            <Input id="attn" value={attn} onChange={(e) => setAttn(e.target.value)} maxLength={200} disabled={anulada} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="endereco">Address</Label>
            <Textarea id="endereco" rows={4} value={endereco} onChange={(e) => setEndereco(e.target.value)} maxLength={1000} disabled={anulada} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gstin">Client GSTIN (optional)</Label>
            <Input
              id="gstin"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              maxLength={15}
              placeholder="24ABCDE1234F1Z5"
              disabled={anulada}
            />
          </div>
        </Card>
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="font-medium">Details</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="emissao">Invoice date</Label>
              <Input id="emissao" type="date" value={emissao} onChange={(e) => setEmissao(e.target.value)} disabled={anulada} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="vencimento">Due date (optional)</Label>
              <Input id="vencimento" type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} disabled={anulada} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="formato">PDF format</Label>
            <select
              id="formato"
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={formato}
              onChange={(e) => setFormato(e.target.value as FormatoDaFatura)}
              disabled={anulada}
            >
              {FORMATOS.map((x) => (
                <option key={x} value={x}>
                  {ROTULO_DO_FORMATO[x]}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">Save, then download the PDF to see it.</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="notas">Notes</Label>
            <Textarea id="notas" rows={4} value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={4000} disabled={anulada} />
          </div>
        </Card>
      </div>

      <Card className="flex flex-col gap-3 p-4">
        <h2 className="font-medium">Line items</h2>
        <div className="hidden grid-cols-[1fr_5rem_8rem_8rem_2rem] gap-2 text-xs text-muted-foreground md:grid">
          <span>Description</span>
          <span className="text-right">Qty</span>
          <span className="text-right">Rate (₹)</span>
          <span className="text-right">Amount</span>
          <span />
        </div>
        {linhas.map((l, i) => {
          const q = Number(l.quantidade.replace(",", "."));
          const p = rupiasParaPaise(l.preco);
          const valor = Number.isFinite(q) && q > 0 && p !== null ? valorDaLinha({ quantidade: q, preco_paise: p }) : null;
          return (
            <div key={i} className="grid grid-cols-[1fr_5rem_8rem_8rem_2rem] items-center gap-2">
              <Input
                value={l.descricao}
                onChange={(e) => mudarLinha(i, "descricao", e.target.value)}
                placeholder="What you did or supplied"
                aria-label={`Line ${i + 1} description`}
                maxLength={500}
                disabled={anulada}
              />
              <Input
                value={l.quantidade}
                onChange={(e) => mudarLinha(i, "quantidade", e.target.value)}
                inputMode="decimal"
                className="text-right"
                aria-label={`Line ${i + 1} quantity`}
                disabled={anulada}
              />
              <Input
                value={l.preco}
                onChange={(e) => mudarLinha(i, "preco", e.target.value)}
                inputMode="decimal"
                className="text-right"
                placeholder="0"
                aria-label={`Line ${i + 1} rate in rupees`}
                disabled={anulada}
              />
              <span className="text-right text-sm tabular-nums">{valor === null ? "" : formatarRupias(valor)}</span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove line ${i + 1}`}
                onClick={() => setLinhas(linhas.length > 1 ? linhas.filter((_, j) => j !== i) : [{ descricao: "", quantidade: "1", preco: "" }])}
                disabled={anulada}
              >
                ×
              </Button>
            </div>
          );
        })}
        {!anulada ? (
          <div>
            <Button variant="outline" size="sm" onClick={() => setLinhas([...linhas, { descricao: "", quantidade: "1", preco: "" }])}>
              Add line
            </Button>
          </div>
        ) : null}
        <div className="ml-auto flex w-full max-w-xs flex-col gap-1 text-sm">
          <div className="flex justify-between">
            <span>Total</span>
            <span className="tabular-nums">{totalNaTela === null ? "Check the lines" : formatarRupias(totalNaTela)}</span>
          </div>
          {f.status !== "draft" ? (
            <>
              <div className="flex justify-between text-muted-foreground">
                <span>Paid</span>
                <span className="tabular-nums">{formatarRupias(pago)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Balance due</span>
                <span className="tabular-nums">{formatarRupias(Math.max(f.total_paise - pago, 0))}</span>
              </div>
            </>
          ) : null}
        </div>
      </Card>

      {f.status !== "draft" ? <Pagamentos fatura={f} pagamentos={props.pagamentos} hoje={props.hoje} saldo={f.total_paise - pago} /> : null}
    </div>
  );
}

function Pagamentos(props: { fatura: Fatura; pagamentos: Pagamento[]; hoje: string; saldo: number }) {
  const router = useRouter();
  const [data, setData] = useState(props.hoje);
  const [valor, setValor] = useState(props.saldo > 0 ? paraTexto(props.saldo) : "");
  const [metodo, setMetodo] = useState("");
  const [referencia, setReferencia] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const podeRegistrar = props.fatura.status === "issued" && props.saldo > 0;

  async function registrar() {
    const paise = rupiasParaPaise(valor);
    if (!paise) return void toast.error("Enter the amount received, like 15000 or 15000.50.");
    setOcupado(true);
    const r = await chamar("POST", `/api/v1/invoices/${props.fatura.id}/pagamentos`, {
      pago_em: data,
      valor_paise: paise,
      metodo: metodo.trim() || null,
      referencia: referencia.trim() || null,
    });
    setOcupado(false);
    if (!r.ok) return void toast.error(r.mensagem);
    toast.success("Payment recorded.");
    router.refresh();
  }

  async function remover(id: string) {
    setOcupado(true);
    const r = await chamar("DELETE", `/api/v1/invoices/${props.fatura.id}/pagamentos/${id}`);
    setOcupado(false);
    if (!r.ok) return void toast.error(r.mensagem);
    toast.success("Payment removed.");
    router.refresh();
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      <h2 className="font-medium">Payments received</h2>
      {props.pagamentos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing received yet.</p>
      ) : (
        <ul className="flex flex-col divide-y text-sm">
          {props.pagamentos.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                {formatarData(p.pago_em)}
                {p.metodo ? ` · ${p.metodo}` : ""}
                {p.referencia ? ` · ${p.referencia}` : ""}
              </span>
              <span className="flex items-center gap-2">
                <span className="tabular-nums">{formatarRupias(p.valor_paise)}</span>
                {props.fatura.status !== "void" ? (
                  <Button variant="ghost" size="sm" onClick={() => void remover(p.id)} disabled={ocupado} aria-label="Remove this payment">
                    Remove
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {podeRegistrar ? (
        <form
          className="grid gap-2 md:grid-cols-[10rem_10rem_1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            void registrar();
          }}
        >
          <Input type="date" value={data} onChange={(e) => setData(e.target.value)} aria-label="Date received" />
          <Input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" aria-label="Amount received in rupees" placeholder="Amount" />
          <Input value={metodo} onChange={(e) => setMetodo(e.target.value)} list="metodos-de-pagamento" placeholder="Method (UPI, bank transfer…)" aria-label="Payment method" maxLength={60} />
          <Input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Reference (optional)" aria-label="Payment reference" maxLength={200} />
          <Button type="submit" disabled={ocupado}>
            Record payment
          </Button>
          <datalist id="metodos-de-pagamento">
            <option value="UPI" />
            <option value="Bank transfer" />
            <option value="Cash" />
            <option value="Cheque" />
          </datalist>
        </form>
      ) : null}
    </Card>
  );
}
