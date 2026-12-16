import path from "node:path";
import { Document, Font, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { date, money, qty } from "../format";
import type { BizDoc, Business, DocItem } from "../types";
const dir = path.join(process.cwd(), "src/assets");
Font.register({
  family: "Jakarta",
  fonts: [
    { src: path.join(dir, "PlusJakartaSans-Regular.ttf") },
    { src: path.join(dir, "PlusJakartaSans-Bold.ttf"), fontWeight: 700 },
  ],
});
Font.registerHyphenationCallback((w) => [w]);
const NAVY = "#12284c",
  MUTED = "#52607a",
  LINE = "#dce2ea";
const s = StyleSheet.create({
  page: {
    fontFamily: "Jakarta",
    fontSize: 10,
    lineHeight: 1.45,
    color: "#16213a",
    paddingTop: 42,
    paddingBottom: 58,
    paddingHorizontal: 44,
  },
  row: { flexDirection: "row" },
  between: { flexDirection: "row", justifyContent: "space-between" },
  b: { fontWeight: 700 },
  muted: { color: MUTED },
  h: { fontWeight: 700, color: NAVY, marginBottom: 3 },
  th: { color: "#fff", fontWeight: 700, paddingVertical: 7, paddingHorizontal: 8 },
  td: { paddingVertical: 7, paddingHorizontal: 8 },
  sum: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 },
  foot: {
    position: "absolute",
    bottom: 26,
    left: 44,
    right: 44,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 8.5,
    color: MUTED,
  },
});
export type PdfInput = {
  kind: "quotation" | "invoice";
  doc: BizDoc & {
    expiry_date?: string;
    due_date?: string;
    amount_paid?: number;
    credited?: number;
    outstanding?: number;
  };
  items: DocItem[];
  business: Business;
  logo?: { data: Buffer; format: "png" | "jpg" } | null;
};
function Doc({ kind, doc: d, items, business: b, logo }: PdfInput) {
  const m = (v: number) => money(v, b.currency),
    quote = kind === "quotation",
    W = ["46%", "12%", "20%", "22%"],
    mark = d.status === "draft" ? "Draft" : d.status === "void" ? "Void" : null;
  const sums: [string, string, boolean?][] = [["Subtotal", m(d.subtotal)]];
  if (d.discount) sums.push(["Discount", m(-d.discount)]);
  if (d.charges) sums.push([d.charges_label || "Additional charges", m(d.charges)]);
  if (d.tax) sums.push([`Tax (${d.tax_rate}%)`, m(d.tax)]);
  sums.push([quote ? "Total" : "Invoice total", m(d.total), true]);
  if (!quote && d.status === "issued") {
    sums.push(["Paid", m(d.amount_paid ?? 0)]);
    if (d.credited) sums.push(["Refunds and credits", m(-d.credited)]);
    sums.push(["Balance due", m(d.outstanding ?? d.total), true]);
  }
  return (
    <Document title={`${quote ? "Quotation" : "Invoice"} ${d.number}`} author={b.name} creator="BizMind">
      <Page size="A4" style={s.page}>
        <View style={[s.between, { alignItems: "flex-start", marginBottom: 22 }]}>
          <View style={{ width: "58%" }}>
            {logo && (
              <Image
                src={logo}
                style={{ maxHeight: 54, maxWidth: 170, objectFit: "contain", objectPosition: "left", marginBottom: 8 }}
              />
            )}
            <Text style={{ fontSize: 16, fontWeight: 700, color: NAVY, lineHeight: 1.25 }}>{b.name}</Text>
            {[b.address || b.location, b.phone, b.email, b.registration_info].filter(Boolean).map((x) => (
              <Text key={x} style={s.muted}>
                {x}
              </Text>
            ))}
          </View>
          <View style={{ width: "38%", alignItems: "flex-end" }}>
            <Text style={{ fontSize: 22, fontWeight: 700, color: NAVY, lineHeight: 1.2 }}>
              {quote ? "Quotation" : "Invoice"}
            </Text>
            <Text style={[s.b, { marginTop: 3 }]}>{d.number}</Text>
            {mark && <Text style={{ color: "#b3261e", fontWeight: 700 }}>{mark}</Text>}
          </View>
        </View>
        <View
          style={[
            s.between,
            { borderTopWidth: 1, borderBottomWidth: 1, borderColor: LINE, paddingVertical: 12, marginBottom: 18 },
          ]}
        >
          <View style={{ width: "56%" }}>
            <Text style={s.h}>{quote ? "Prepared for" : "Billed to"}</Text>
            <Text style={s.b}>{d.customer_name}</Text>
            {d.customer_contact && <Text>{d.customer_contact}</Text>}
          </View>
          <View style={{ width: "40%" }}>
            {(
              [
                ["Date", date(d.issue_date)],
                quote ? ["Valid until", date(d.expiry_date)] : ["Due date", date(d.due_date)],
              ] as const
            ).map(([a, z]) => (
              <View key={a} style={s.between}>
                <Text style={s.muted}>{a}</Text>
                <Text style={s.b}>{z}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={[s.row, { backgroundColor: NAVY }]} fixed>
          {["Item", "Quantity", "Unit price", "Amount"].map((h, i) => (
            <Text key={h} style={[s.th, { width: W[i], textAlign: i ? "right" : "left" }]}>
              {h}
            </Text>
          ))}
        </View>
        {items.map((i, n) => (
          <View key={n} style={[s.row, { borderBottomWidth: 1, borderColor: LINE }]} wrap={false}>
            <Text style={[s.td, { width: W[0] }]}>{i.description}</Text>
            <Text style={[s.td, { width: W[1], textAlign: "right" }]}>{qty(i.quantity)}</Text>
            <Text style={[s.td, { width: W[2], textAlign: "right" }]}>{m(i.unit_price)}</Text>
            <Text style={[s.td, { width: W[3], textAlign: "right" }]}>{m(i.line_total)}</Text>
          </View>
        ))}
        <View style={{ alignSelf: "flex-end", width: "48%", marginTop: 10, paddingHorizontal: 8 }} wrap={false}>
          {sums.map(([l, v, big]) => (
            <View
              key={l}
              style={[s.sum, big ? { borderTopWidth: 1.5, borderColor: NAVY, marginTop: 3, paddingTop: 6 } : {}]}
            >
              <Text style={big ? { fontWeight: 700, fontSize: 11.5 } : s.muted}>{l}</Text>
              <Text style={big ? { fontWeight: 700, fontSize: 11.5 } : {}}>{v}</Text>
            </View>
          ))}
        </View>
        {d.notes && (
          <View style={{ marginTop: 20 }}>
            <Text style={s.h}>Notes</Text>
            <Text>{d.notes}</Text>
          </View>
        )}
        {d.terms && (
          <View style={{ marginTop: 14 }}>
            <Text style={s.h}>Terms and conditions</Text>
            <Text>{d.terms}</Text>
          </View>
        )}
        {quote && (
          <View style={{ marginTop: 26 }} wrap={false}>
            <Text style={s.h}>Acceptance</Text>
            <Text>I accept this quotation and its terms.</Text>
            <View style={[s.between, { marginTop: 32 }]}>
              {["Name", "Signature", "Date"].map((x) => (
                <View key={x} style={{ width: "30%", borderTopWidth: 1, borderColor: "#76839a", paddingTop: 4 }}>
                  <Text style={s.muted}>{x}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
        <View style={s.foot} fixed>
          <Text>
            {b.name}, {d.number}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
export const renderPdf = (i: PdfInput) => renderToBuffer(<Doc {...i} />);
