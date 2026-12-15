/**
 * An invoice as a PDF, with the `@react-pdf/renderer` the proposals and briefs use.
 * Two formats, chosen per invoice (default in the settings):
 *
 *  - "classic": the owner's own layout, black and white: logo and a big "Invoice",
 *    Billed to (with the client's GSTIN), From (with PAN), one amount row per line,
 *    a black total bar, a handwritten "Thank you" and the payment details.
 *  - "detailed": Playfair Display and Space Grotesk in navy and gold, with a
 *    line-item table (qty, rate, amount).
 *
 * Space Grotesk and Playfair Display carry ₹ (checked with fontkit; @react-pdf has
 * no per-glyph fallback, so a missing ₹ would vanish). Great Vibes only writes
 * "Thank you". Files and OFL licences live in public/fonts/invoices.
 *
 * Titled "Invoice", never "Tax Invoice": there is no GST registration, so no tax
 * line and no seller GSTIN is ever printed. The CLIENT's GSTIN prints when given.
 */
import path from "node:path";

import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import React from "react";

import {
  formatarData,
  formatarRupias,
  valorDaLinha,
  type FormatoDaFatura,
  type ItemDaFatura,
  type StatusDaFatura,
  type VendedorDaFatura,
} from "./regras";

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
  Font.register({ family: "Great Vibes", fonts: [{ src: path.join(pasta, "GreatVibes-Regular.ttf") }] });
  Font.registerHyphenationCallback((palavra) => (palavra.length > 30 ? (palavra.match(/.{1,20}/g) ?? [palavra]) : [palavra]));
  fontesRegistradas = true;
}

export type LogoDoPdf = { dados: Buffer; tipo: "image/png" | "image/jpeg" };

export type DadosDoPdf = {
  formato: FormatoDaFatura;
  status: StatusDaFatura;
  numero_texto: string | null;
  data_emissao: string;
  vencimento: string | null;
  cliente_nome: string;
  cliente_endereco: string | null;
  cliente_attn: string | null;
  cliente_gstin: string | null;
  itens: ItemDaFatura[];
  notas: string | null;
  total_paise: number;
  pago_paise: number;
  vendedor: VendedorDaFatura;
  logo?: LogoDoPdf | null;
};

function linhasDe(texto: string | null | undefined): string[] {
  return texto ? texto.split(/\r?\n/).filter((l) => l.trim() !== "") : [];
}

function quantidade(q: number): string {
  return Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/0$/, "");
}

function srcDoLogo(logo: LogoDoPdf) {
  return { data: logo.dados, format: logo.tipo === "image/png" ? ("png" as const) : ("jpg" as const) };
}

// ─── classic: the owner's layout ────────────────────────────────────────────

const PRETO = "#111111";
const c = StyleSheet.create({
  pagina: { fontFamily: "Space Grotesk", fontSize: 10, paddingTop: 44, paddingBottom: 48, paddingHorizontal: 48, color: PRETO },
  topo: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 34, minHeight: 60 },
  logo: { height: 60, maxWidth: 170, objectFit: "contain" },
  titulo: { fontWeight: 700, fontSize: 40, letterSpacing: -1 },
  cabecalho: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  cliente: { maxWidth: 290 },
  forte: { fontWeight: 700, fontSize: 10.5, lineHeight: 1.4 },
  meta: { alignItems: "flex-end" },
  metaLinha: { fontWeight: 700, fontSize: 10, textTransform: "uppercase", marginTop: 5 },
  regua: { borderBottomWidth: 1.2, borderBottomColor: PRETO, marginTop: 18, marginBottom: 22 },
  corpo: { flexDirection: "row" },
  esquerda: { width: "56%", paddingRight: 14 },
  direita: { width: "44%", borderLeftWidth: 1.2, borderLeftColor: PRETO },
  de: { fontWeight: 700, fontSize: 10.5, textTransform: "uppercase", textAlign: "center", lineHeight: 1.45 },
  linhaItem: { flexDirection: "row", minHeight: 30, alignItems: "center" },
  itemDescricao: { width: "56%", paddingRight: 14, fontWeight: 700, textTransform: "uppercase", textAlign: "center", fontSize: 10.5 },
  itemValor: { width: "44%", borderLeftWidth: 1.2, borderLeftColor: PRETO, height: "100%", justifyContent: "center", alignItems: "center" },
  itemValorTexto: { fontWeight: 700, fontSize: 11 },
  barra: { marginLeft: "56%", backgroundColor: PRETO, paddingVertical: 12, alignItems: "center" },
  barraTexto: { color: "#ffffff", fontWeight: 700, fontSize: 11.5 },
  saldo: { marginLeft: "56%", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, paddingTop: 6, fontSize: 9.5 },
  obrigado: { fontFamily: "Great Vibes", fontSize: 44, marginTop: 34, marginBottom: 14 },
  notas: { fontSize: 9, color: "#444444", marginBottom: 14, lineHeight: 1.4 },
  pagamentoTitulo: { fontWeight: 700, fontSize: 11, marginBottom: 8 },
  grade: { flexDirection: "row", flexWrap: "wrap" },
  celula: { width: "33.3%", paddingRight: 10, marginBottom: 8 },
  celulaTexto: { fontWeight: 700, fontSize: 9.5, textTransform: "uppercase", lineHeight: 1.35 },
  selo: { fontWeight: 700, fontSize: 12, color: "#9B2C2C", textAlign: "right" },
});

function FormatoClassico({ d }: { d: DadosDoPdf }) {
  const v = d.vendedor;
  const saldo = Math.max(d.total_paise - d.pago_paise, 0);
  const deLinhas = [
    v.nome ? `From: ${v.nome}` : null,
    ...linhasDe(v.endereco).map((l, i) => (i === 0 ? `Address: ${l}` : l)),
    [v.email, v.telefone].filter(Boolean).join(" · ") || null,
  ].filter((l): l is string => !!l);
  const pagamento = [...linhasDe(v.dados_bancarios), v.upi ? `UPI: ${v.upi}` : null].filter((l): l is string => !!l);
  return (
    <Page size="A4" style={c.pagina} wrap>
      <View style={c.topo}>
        {d.logo ? <Image src={srcDoLogo(d.logo)} style={c.logo} /> : <View />}
        <View>
          <Text style={c.titulo}>Invoice</Text>
          {d.status === "void" ? <Text style={c.selo}>VOID</Text> : null}
          {d.status === "draft" ? <Text style={c.selo}>DRAFT</Text> : null}
        </View>
      </View>

      <View style={c.cabecalho}>
        <View style={c.cliente}>
          <Text style={c.forte}>Billed to: {d.cliente_nome}</Text>
          {d.cliente_attn ? <Text style={c.forte}>Attn: {d.cliente_attn}</Text> : null}
          {linhasDe(d.cliente_endereco).map((l, i) => (
            <Text key={i} style={c.forte}>
              {l}
            </Text>
          ))}
          {d.cliente_gstin ? <Text style={c.forte}>GSTIN/UIN: {d.cliente_gstin}</Text> : null}
        </View>
        <View style={c.meta}>
          <Text style={c.metaLinha}>Date of invoice: {formatarData(d.data_emissao)}</Text>
          <Text style={c.metaLinha}>Invoice number: {d.numero_texto ?? "Not issued"}</Text>
          {d.vencimento ? <Text style={c.metaLinha}>Due date: {formatarData(d.vencimento)}</Text> : null}
        </View>
      </View>
      <View style={c.regua} />

      <View style={c.corpo}>
        <View style={c.esquerda}>
          {deLinhas.map((l, i) => (
            <Text key={i} style={c.de}>
              {l}
            </Text>
          ))}
          {v.pan ? (
            <>
              <Text style={[c.de, { marginTop: 12 }]}>PAN card no.</Text>
              <Text style={c.de}>{v.pan}</Text>
            </>
          ) : null}
        </View>
        <View style={[c.direita, { minHeight: 24 }]} />
      </View>
      {d.itens.map((item, i) => (
        <View key={i} style={c.linhaItem} wrap={false}>
          <Text style={c.itemDescricao}>
            {item.descricao}
            {item.quantidade !== 1 ? ` (${quantidade(item.quantidade)} × ${formatarRupias(item.preco_paise)})` : ""}
          </Text>
          <View style={c.itemValor}>
            <Text style={c.itemValorTexto}>{formatarRupias(valorDaLinha(item))}</Text>
          </View>
        </View>
      ))}
      <View style={[c.corpo, { minHeight: 26 }]}>
        <View style={c.esquerda} />
        <View style={c.direita} />
      </View>
      <View style={c.barra} wrap={false}>
        <Text style={c.barraTexto}>Total: {formatarRupias(d.total_paise)}</Text>
      </View>
      {d.pago_paise > 0 ? (
        <>
          <View style={c.saldo}>
            <Text>Amount paid</Text>
            <Text>- {formatarRupias(d.pago_paise)}</Text>
          </View>
          <View style={[c.saldo, { fontWeight: 700 }]}>
            <Text>Balance due</Text>
            <Text>{formatarRupias(saldo)}</Text>
          </View>
        </>
      ) : null}

      <View wrap={false}>
        <Text style={c.obrigado}>Thank you</Text>
        {d.notas ? <Text style={c.notas}>{d.notas}</Text> : null}
        {pagamento.length ? (
          <>
            <Text style={c.pagamentoTitulo}>Payment Information</Text>
            <View style={c.grade}>
              {pagamento.map((l, i) => (
                <View key={i} style={c.celula}>
                  <Text style={c.celulaTexto}>{l}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </View>
    </Page>
  );
}

// ─── detailed: navy and gold, line-item table ───────────────────────────────

const NAVY = "#1F2A44";
const GOLD = "#B8862B";
const GREY = "#5A5A5A";
const LINHA = "#D0D4DC";
const TINTA = "#F3EEE3";

const e = StyleSheet.create({
  pagina: { fontFamily: "Space Grotesk", fontSize: 9.5, paddingTop: 44, paddingBottom: 56, paddingHorizontal: 48, color: "#1f1f1f" },
  topo: { flexDirection: "row", justifyContent: "space-between", marginBottom: 14 },
  logo: { height: 44, maxWidth: 150, objectFit: "contain", marginBottom: 8 },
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

function FormatoDetalhado({ d }: { d: DadosDoPdf }) {
  const v = d.vendedor;
  const saldo = Math.max(d.total_paise - d.pago_paise, 0);
  const contato = [v.email, v.telefone].filter(Boolean).join(" · ");
  return (
    <Page size="A4" style={e.pagina} wrap>
      <View style={e.topo}>
        <View style={{ maxWidth: 260 }}>
          {d.logo ? <Image src={srcDoLogo(d.logo)} style={e.logo} /> : null}
          {v.nome ? <Text style={e.vendedorNome}>{v.nome}</Text> : null}
          {linhasDe(v.endereco).map((l, i) => (
            <Text key={i} style={e.pequeno}>
              {l}
            </Text>
          ))}
          {contato ? <Text style={e.pequeno}>{contato}</Text> : null}
          {v.pan ? <Text style={e.pequeno}>PAN: {v.pan}</Text> : null}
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
      {linhasDe(d.cliente_endereco).map((l, i) => (
        <Text key={i} style={e.corpo}>
          {l}
        </Text>
      ))}
      {d.cliente_gstin ? <Text style={e.corpo}>GSTIN/UIN: {d.cliente_gstin}</Text> : null}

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
          {linhasDe(v.dados_bancarios).map((l, i) => (
            <Text key={i} style={e.corpo}>
              {l}
            </Text>
          ))}
          {v.upi ? <Text style={e.corpo}>UPI: {v.upi}</Text> : null}
        </View>
      ) : null}

      {d.notas ? (
        <View style={e.secao} wrap={false}>
          <Text style={e.rotuloDeBloco}>NOTES</Text>
          {linhasDe(d.notas).map((l, i) => (
            <Text key={i} style={e.corpo}>
              {l}
            </Text>
          ))}
        </View>
      ) : null}

      <Text
        style={e.rodape}
        fixed
        render={({ pageNumber, totalPages }) => `${d.numero_texto ?? "Draft invoice"} · Page ${pageNumber} of ${totalPages}`}
      />
    </Page>
  );
}

function DocumentoDaFatura({ d }: { d: DadosDoPdf }) {
  const titulo = d.numero_texto ? `Invoice ${d.numero_texto}` : "Invoice (draft)";
  return (
    <Document title={titulo} author={d.vendedor.nome ?? undefined}>
      {d.formato === "detailed" ? <FormatoDetalhado d={d} /> : <FormatoClassico d={d} />}
    </Document>
  );
}

export async function pdfDaFatura(d: DadosDoPdf): Promise<Uint8Array> {
  registrarFontes();
  return new Uint8Array(await renderToBuffer(<DocumentoDaFatura d={d} />));
}
