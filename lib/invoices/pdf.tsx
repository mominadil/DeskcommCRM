/**
 * An invoice as a PDF, with the `@react-pdf/renderer` the proposals and briefs use.
 * House style: Playfair Display headings, Space Grotesk text, navy and gold. Both
 * fonts carry ₹ (checked with fontkit; @react-pdf has no per-glyph fallback, so a
 * missing ₹ would simply vanish). Files and OFL licences in public/fonts/invoices.
 *
 * Titled "Invoice", never "Tax Invoice": there is no GST registration, so no tax
 * line and no GSTIN is ever printed.
 */
import path from "node:path";

import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import React from "react";

import {
  formatarData,
  formatarRupias,
  valorDaLinha,
  type ItemDaFatura,
  type StatusDaFatura,
  type VendedorDaFatura,
} from "./regras";

const NAVY = "#1F2A44";
const GOLD = "#B8862B";
const GREY = "#5A5A5A";
const LINHA = "#D0D4DC";
const TINTA = "#F3EEE3";

let fontesRegistradas = false;
function registrarFontes() {
  if (fontesRegistradas) return;
  const pasta = path.join(process.cwd(), "public", "fonts", "invoices");
  Font.register({
    family: "Space Grotesk",
    fonts: [
      { src: path.join(pasta, "SpaceGrotesk-Regular.ttf") },
      { src: path.join(pasta, "SpaceGrotesk-Bold.ttf"), fontWeight: 700 },
    ],
  });
  Font.register({ family: "Playfair Display", fonts: [{ src: path.join(pasta, "PlayfairDisplay-Bold.ttf"), fontWeight: 700 }] });
  Font.registerHyphenationCallback((palavra) => (palavra.length > 30 ? (palavra.match(/.{1,20}/g) ?? [palavra]) : [palavra]));
  fontesRegistradas = true;
}

const e = StyleSheet.create({
  pagina: { fontFamily: "Space Grotesk", fontSize: 9.5, paddingTop: 44, paddingBottom: 56, paddingHorizontal: 48, color: "#1f1f1f" },
  topo: { flexDirection: "row", justifyContent: "space-between", marginBottom: 14 },
  vendedorNome: { fontFamily: "Playfair Display", fontWeight: 700, fontSize: 15, color: NAVY, marginBottom: 3 },
  pequeno: { fontSize: 8.5, color: GREY, lineHeight: 1.35 },
  titulo: { fontFamily: "Playfair Display", fontWeight: 700, fontSize: 24, color: NAVY, textAlign: "right" },
  selo: { fontSize: 10, fontWeight: 700, color: "#9B2C2C", textAlign: "right", marginTop: 2 },
  meta: { flexDirection: "row", justifyContent: "flex-end", marginTop: 3 },
  metaRotulo: { fontSize: 8.5, color: GREY, width: 62, textAlign: "right", marginRight: 8 },
  metaValor: { fontSize: 9, fontWeight: 700, color: NAVY, minWidth: 80, textAlign: "right" },
  regua: { borderBottomWidth: 1, borderBottomColor: GOLD, marginBottom: 14 },
  rotuloDeBloco: { fontSize: 8, fontWeight: 700, color: GOLD, letterSpacing: 1, marginBottom: 3 },
  clienteNome: { fontSize: 11, fontWeight: 700, color: NAVY, marginBottom: 2 },
  tabela: { marginTop: 16, borderWidth: 0.5, borderColor: LINHA },
  linhaCabecalho: { flexDirection: "row", backgroundColor: NAVY },
  celulaCabecalho: { color: "#ffffff", fontWeight: 700, fontSize: 9, paddingVertical: 5, paddingHorizontal: 6 },
  linha: { flexDirection: "row", borderTopWidth: 0.5, borderTopColor: LINHA },
  celula: { fontSize: 9, paddingVertical: 5, paddingHorizontal: 6 },
  colDescricao: { flex: 1 },
  colQtd: { width: 48, textAlign: "right" },
  colPreco: { width: 88, textAlign: "right" },
  colValor: { width: 96, textAlign: "right" },
  totais: { marginTop: 10, marginLeft: "auto", width: 240 },
  totalLinha: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, paddingHorizontal: 6 },
  totalForte: { backgroundColor: TINTA, fontWeight: 700, color: NAVY },
  secao: { marginTop: 22 },
  corpo: { fontSize: 9, lineHeight: 1.4 },
  rodape: { position: "absolute", bottom: 24, left: 48, right: 48, fontSize: 7.5, color: GREY, textAlign: "center" },
});

export type DadosDoPdf = {
  status: StatusDaFatura;
  numero_texto: string | null;
  data_emissao: string;
  vencimento: string | null;
  cliente_nome: string;
  cliente_endereco: string | null;
  cliente_attn: string | null;
  itens: ItemDaFatura[];
  notas: string | null;
  total_paise: number;
  pago_paise: number;
  vendedor: VendedorDaFatura;
};

function quantidade(q: number): string {
  return Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0$/, "");
}

function Linhas({ texto, estilo }: { texto: string | null; estilo: (typeof e)[keyof typeof e] }) {
  if (!texto) return null;
  return (
    <>
      {texto.split(/\r?\n/).map((l, i) => (
        <Text key={i} style={estilo}>
          {l}
        </Text>
      ))}
    </>
  );
}

function DocumentoDaFatura({ d }: { d: DadosDoPdf }) {
  const v = d.vendedor;
  const saldo = Math.max(d.total_paise - d.pago_paise, 0);
  const titulo = d.numero_texto ? `Invoice ${d.numero_texto}` : "Invoice (draft)";
  const contato = [v.email, v.telefone].filter(Boolean).join(" · ");
  return (
    <Document title={titulo} author={v.nome ?? undefined}>
      <Page size="A4" style={e.pagina} wrap>
        <View style={e.topo}>
          <View style={{ maxWidth: 260 }}>
            {v.nome ? <Text style={e.vendedorNome}>{v.nome}</Text> : null}
            <Linhas texto={v.endereco} estilo={e.pequeno} />
            {contato ? <Text style={e.pequeno}>{contato}</Text> : null}
          </View>
          <View>
            <Text style={e.titulo}>Invoice</Text>
            {d.status === "void" ? <Text style={e.selo}>VOID</Text> : null}
            {d.status === "draft" ? <Text style={e.selo}>DRAFT</Text> : null}
            <View style={e.meta}>
              <Text style={e.metaRotulo}>Invoice no.</Text>
              <Text style={e.metaValor}>{d.numero_texto ?? "Not issued"}</Text>
            </View>
            <View style={e.meta}>
              <Text style={e.metaRotulo}>Date</Text>
              <Text style={e.metaValor}>{formatarData(d.data_emissao)}</Text>
            </View>
            {d.vencimento ? (
              <View style={e.meta}>
                <Text style={e.metaRotulo}>Due date</Text>
                <Text style={e.metaValor}>{formatarData(d.vencimento)}</Text>
              </View>
            ) : null}
          </View>
        </View>
        <View style={e.regua} />

        <Text style={e.rotuloDeBloco}>BILL TO</Text>
        <Text style={e.clienteNome}>{d.cliente_nome}</Text>
        {d.cliente_attn ? <Text style={e.corpo}>Attn: {d.cliente_attn}</Text> : null}
        <Linhas texto={d.cliente_endereco} estilo={e.corpo} />

        <View style={e.tabela}>
          <View style={e.linhaCabecalho} fixed>
            <Text style={[e.celulaCabecalho, e.colDescricao]}>Description</Text>
            <Text style={[e.celulaCabecalho, e.colQtd]}>Qty</Text>
            <Text style={[e.celulaCabecalho, e.colPreco]}>Rate</Text>
            <Text style={[e.celulaCabecalho, e.colValor]}>Amount</Text>
          </View>
          {d.itens.map((item, i) => (
            <View key={i} style={e.linha} wrap={false}>
              <Text style={[e.celula, e.colDescricao]}>{item.descricao}</Text>
              <Text style={[e.celula, e.colQtd]}>{quantidade(item.quantidade)}</Text>
              <Text style={[e.celula, e.colPreco]}>{formatarRupias(item.preco_paise)}</Text>
              <Text style={[e.celula, e.colValor]}>{formatarRupias(valorDaLinha(item))}</Text>
            </View>
          ))}
        </View>

        <View style={e.totais} wrap={false}>
          <View style={e.totalLinha}>
            <Text>Total</Text>
            <Text>{formatarRupias(d.total_paise)}</Text>
          </View>
          {d.pago_paise > 0 ? (
            <View style={e.totalLinha}>
              <Text>Amount paid</Text>
              <Text>- {formatarRupias(d.pago_paise)}</Text>
            </View>
          ) : null}
          <View style={[e.totalLinha, e.totalForte]}>
            <Text>Balance due</Text>
            <Text>{formatarRupias(saldo)}</Text>
          </View>
        </View>

        {v.dados_bancarios || v.upi ? (
          <View style={e.secao} wrap={false}>
            <Text style={e.rotuloDeBloco}>PAYMENT DETAILS</Text>
            <Linhas texto={v.dados_bancarios} estilo={e.corpo} />
            {v.upi ? <Text style={e.corpo}>UPI: {v.upi}</Text> : null}
          </View>
        ) : null}

        {d.notas ? (
          <View style={e.secao} wrap={false}>
            <Text style={e.rotuloDeBloco}>NOTES</Text>
            <Linhas texto={d.notas} estilo={e.corpo} />
          </View>
        ) : null}

        <Text
          style={e.rodape}
          fixed
          render={({ pageNumber, totalPages }) => `${d.numero_texto ?? "Draft invoice"} · Page ${pageNumber} of ${totalPages}`}
        />
      </Page>
    </Document>
  );
}

export async function pdfDaFatura(d: DadosDoPdf): Promise<Uint8Array> {
  registrarFontes();
  return new Uint8Array(await renderToBuffer(<DocumentoDaFatura d={d} />));
}
