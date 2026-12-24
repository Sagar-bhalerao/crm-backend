import { amountInWords } from "../utils/amountInWords.js";
import { hasVat, packageHeading } from "../utils/packageLines.js";

/**
 * The proforma invoice page, laid out like Imagicaa's own PI: customer and
 * reference details, the GST line table with totals, amount in words,
 * payment mode, the seller's tax numbers and bank account, declaration,
 * stamp and the company footer. Everything comes from the saved invoice,
 * the lead and the location's billing details. Generation only.
 */

const escape = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const round2 = (n) => Math.round(n * 100) / 100;

// Plain figures to the paisa, as on the reference: 134950.00
const fig = (n) => Number(n || 0).toFixed(2);

// 07-Dec-2026, in India time whatever the server's clock is set to
function dmy(v) {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  );
  return `${parts.day}-${parts.month}-${parts.year}`;
}

const multiline = (text) => escape(text).replace(/\r?\n/g, "<br>");

/**
 * One table line. Lines saved before the breakdown existed have only qty,
 * rate and amount, and one GST rate for the whole invoice.
 */
export function lineFigures(item, fallbackGst) {
  const qty = Number(item.qty);
  const price = Number(item.basePrice ?? item.rate);
  const gross = round2(price * qty);
  const net = Number(item.amount);
  const gstPercent = Number(item.gstPercent ?? fallbackGst ?? 0);
  const gst = item.gstPercent != null ? Number(item.gstAmount) : round2((net * gstPercent) / 100);
  const cgst = round2(gst / 2);
  const vat = Number(item.vatAmount || 0);
  return {
    qty, price, gross, discount: round2(gross - net), net, gstPercent,
    cgst, sgst: round2(gst - cgst), igst: 0,
    vatPercent: Number(item.vatPercent || 0), vat, total: round2(net + gst + vat),
  };
}

const labelRows = (rows) =>
  rows
    .map(
      ([label, value]) =>
        `<tr><td class="k">${escape(label)}</td><td class="v">${value === "" || value == null ? "" : value}</td></tr>`
    )
    .join("");

export function buildInvoiceHtml({ invoice, context, seller, stampDataUrl }) {
  const logoUrl = /^(https?:|data:image\/)/i.test(context.brand_logo_url || "") ? context.brand_logo_url : null;
  const legalName = seller.legalName || context.location_legal_name || context.brand_name || "";

  const lines = invoice.items.map((item) => ({ item, f: lineFigures(item, invoice.taxRate) }));
  const sum = (key) => round2(lines.reduce((s, l) => s + l.f[key], 0));
  const totals = {
    qty: sum("qty"), gross: sum("gross"), discount: sum("discount"), net: sum("net"),
    cgst: sum("cgst"), sgst: sum("sgst"), igst: 0, vat: sum("vat"), total: sum("total"),
  };
  // The saved total is what the customer is asked to pay; the lines add up to it
  const grandTotal = Number(invoice.total ?? totals.total);

  // The VAT columns appear only on invoices that have VAT, so the others keep the usual layout
  const withVat = hasVat(invoice.items);

  const rows = lines
    .map(({ item, f }, i) => {
      const name = escape(item.productName || item.description);
      const sac = item.sacCode ? ` [${escape(item.sacCode)}]` : "";
      const heading = packageHeading(invoice.items, i);
      return `${heading ? `<tr class="group"><td class="l" colspan="${withVat ? 14 : 12}">${escape(heading)}</td></tr>` : ""}<tr>
        <td class="c">${i + 1}</td>
        <td class="l">${name}${sac}${item.itemDescription ? `<div class="desc">${escape(item.itemDescription)}</div>` : ""}</td>
        <td>${fig(f.qty)}</td><td>${fig(f.price)}</td><td>${fig(f.gross)}</td><td>${fig(f.discount)}</td>
        <td>${fig(f.net)}</td><td>${fig(f.gstPercent)}</td><td>${fig(f.cgst)}</td><td>${fig(f.sgst)}</td>
        <td>${fig(f.igst)}</td>${withVat ? `<td>${fig(f.vatPercent)}</td><td>${fig(f.vat)}</td>` : ""}<td>${fig(f.total)}</td>
      </tr>`;
    })
    .join("");

  const customer = labelRows([
    ["Consignee Name:", `<strong>${escape(invoice.billingName)}</strong>`],
    ["Consignee Address:", multiline(invoice.billingAddress)],
    ["Contact Person:", escape(invoice.contactPerson)],
    ["PAN:", escape(invoice.customerPan)],
    ["GSTIN:", escape(invoice.billingGstin)],
    ...(invoice.customerCin ? [["CIN:", escape(invoice.customerCin)]] : []),
    ["Visit Date:", escape(dmy(context.event_date))],
  ]);

  const reference = labelRows([
    ["Invoice No.:", escape(invoice.invoiceNumber)],
    ["Date:", escape(dmy(invoice.createdAt || new Date()))],
    ["P. O. No.:", escape(invoice.poNumber)],
    ["Your Ref.:", escape(invoice.yourReference)],
    ["Sales Person:", escape(invoice.salesPerson)],
    ["Segment:", escape(invoice.segment)],
    ["Agent:", escape(invoice.agentName)],
  ]);

  const note = labelRows([
    ["PAN:", escape(seller.pan)],
    ["GSTIN:", escape(seller.gstin || context.location_gstin)],
    ["CIN No.:", escape(seller.cin)],
    ["Our Category", `<strong>${escape(seller.serviceCategory)}</strong>`],
  ]);

  const hasBank = seller.bankName || seller.accountNumber;
  const bank = labelRows([
    ["Bank Name:", `<strong>${escape(seller.bankName)}</strong>`],
    ["Account No.:", `<strong>${escape(seller.accountNumber)}</strong>`],
    ["Account Type:", `<strong>${escape(seller.accountType)}</strong>`],
    ["Branch:", `<strong>${escape(seller.bankBranch)}</strong>`],
    ["Branch Address:", `<strong>${multiline(seller.branchAddress)}</strong>`],
    ["IFSC Code:", `<strong>${escape(seller.ifsc)}</strong>`],
    ["MICR Code:", `<strong>${escape(seller.micr)}</strong>`],
  ]);

  const footer = [
    seller.registeredOffice && `Regd. Office: ${escape(seller.registeredOffice).replace(/\r?\n/g, ", ")}`,
    seller.corporateOffice && `Corporate Office: ${escape(seller.corporateOffice).replace(/\r?\n/g, ", ")}`,
    [
      seller.cin && `Corporate Identity Number (CIN): ${escape(seller.cin)}`,
      seller.website && `Website: <u>${escape(seller.website)}</u>`,
      seller.email && `Email: ${escape(seller.email)}`,
    ]
      .filter(Boolean)
      .join("&nbsp;&nbsp;"),
  ].filter(Boolean);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 12mm 12mm 10mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { font-family: Calibri, "Carlito", "Helvetica Neue", Arial, sans-serif; color: #111; font-size: 10.5px; line-height: 1.35; }
  .page { min-height: 273mm; display: flex; flex-direction: column; }

  .top { position: relative; height: 62px; }
  .logo { position: absolute; right: 0; top: 0; max-height: 58px; max-width: 190px; object-fit: contain; }
  .brand { position: absolute; right: 0; top: 14px; font-size: 22px; font-weight: 700; }
  h1 { text-align: center; font-size: 17px; letter-spacing: 0.02em; margin: 2px 0 14px; }

  .head { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 12px; }
  .head table { border-collapse: collapse; }
  .head td { padding: 1px 0; vertical-align: top; }
  .head .k { width: 108px; padding-right: 8px; white-space: nowrap; }
  .head .right .k { width: 92px; }
  .head .left { flex: 1.5; }
  .head .right { flex: 1; }

  table.lines { width: 100%; border-collapse: collapse; font-size: 9.6px; }
  .lines th { background: #c9d1dc; font-weight: 600; padding: 4px 4px; border: 1px solid #555; text-align: center; line-height: 1.15; }
  .lines td { border-left: 1px solid #555; border-right: 1px solid #555; padding: 4px 4px; text-align: right; vertical-align: top; }
  .lines tbody tr { border-bottom: 1px solid #555; }
  .lines td.l { text-align: left; }
  .lines td.c { text-align: center; }
  .lines .group td { background: #eef1f5; font-weight: 700; }
  .lines .desc { color: #555; font-size: 8.6px; }
  .lines tr { break-inside: avoid; }
  .lines tfoot td { background: #c9d1dc; border: 1px solid #555; font-weight: 600; }

  .words { font-weight: 700; margin: 14px 0 0; }
  .mode { font-weight: 700; margin: 12px 0 0; }

  .box-title { font-weight: 700; margin: 16px 0 3px; }
  .box { border: 1px solid #333; padding: 4px 8px; }
  .box table { border-collapse: collapse; }
  .box td { padding: 1px 0; vertical-align: top; }
  .box .k { width: 170px; }

  .declaration { display: flex; justify-content: space-between; align-items: stretch; border: 1px solid #333; margin-top: 16px; min-height: 92px; }
  .declaration .text { padding: 5px 8px; }
  .sign { width: 260px; position: relative; text-align: center; padding: 5px 8px; }
  .sign .for { font-weight: 700; position: relative; z-index: 1; }
  .sign img { position: absolute; left: 50%; top: 4px; transform: translateX(-62%); max-height: 96px; max-width: 120px; object-fit: contain; opacity: 0.95; }
  .sign .by { position: absolute; bottom: 5px; left: 0; right: 0; font-weight: 700; }

  .cancelled { position: fixed; top: 38%; left: 0; right: 0; text-align: center; font-size: 90px; font-weight: 700;
               color: rgba(185, 28, 28, 0.14); transform: rotate(-24deg); letter-spacing: 0.08em; pointer-events: none; }

  .footer { margin-top: auto; padding-top: 18px; text-align: center; font-size: 9.6px; line-height: 1.45; }
  .footer .name { font-weight: 700; font-size: 10.5px; }
</style>
</head>
<body>
<div class="page">
  ${invoice.status === "cancelled" ? `<div class="cancelled">CANCELLED</div>` : ""}
  <div class="top">
    ${logoUrl
      ? `<img class="logo" src="${escape(logoUrl)}" alt="${escape(context.brand_name)}" onerror="this.style.display='none'; this.nextElementSibling.style.display='block'"><div class="brand" style="display:none">${escape(context.brand_name)}</div>`
      : `<div class="brand">${escape(context.brand_name)}</div>`}
  </div>
  <h1>PROFORMA INVOICE</h1>

  <div class="head">
    <div class="left"><table>${customer}</table></div>
    <div class="right"><table>${reference}</table></div>
  </div>

  <table class="lines">
    <thead>
      <tr>
        <th style="width:26px">Sr.</th><th>Particulars [SAC]</th><th style="width:44px">Qty</th><th style="width:52px">Price</th>
        <th style="width:62px">Gross Amount</th><th style="width:56px">Discount</th><th style="width:60px">Net Amount</th>
        <th style="width:38px">GST %</th><th style="width:52px">CGST</th><th style="width:52px">SGST</th><th style="width:40px">IGST</th>
        ${withVat ? `<th style="width:36px">VAT %</th><th style="width:48px">VAT</th>` : ""}
        <th style="width:64px">Total Amount</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
    <tfoot>
      <tr>
        <td colspan="2" style="text-align:right">Total</td>
        <td>${fig(totals.qty)}</td><td></td><td>${fig(totals.gross)}</td><td>${fig(totals.discount)}</td>
        <td>${fig(totals.net)}</td><td></td><td>${fig(totals.cgst)}</td><td>${fig(totals.sgst)}</td>
        <td>${fig(totals.igst)}</td>${withVat ? `<td></td><td>${fig(totals.vat)}</td>` : ""}<td>${fig(grandTotal)}</td>
      </tr>
    </tfoot>
  </table>

  <p class="words">Rupees: ${escape(amountInWords(grandTotal))}</p>
  <p class="mode">Payment Mode: ${escape(invoice.paymentTerms || defaultPaymentMode(grandTotal, invoice.advanceDue))}</p>
  ${invoice.notes ? `<p style="margin:10px 0 0">${multiline(invoice.notes)}</p>` : ""}

  <p class="box-title">Note:</p>
  <div class="box"><table>${note}</table></div>

  ${hasBank ? `<p class="box-title">Bank Details for NEFT / RTGS</p><div class="box"><table>${bank}</table></div>` : ""}

  <div class="declaration">
    <div class="text">
      <strong>Declaration:</strong><br>
      ${multiline(seller.declaration || "")}
    </div>
    <div class="sign">
      <div class="for">For ${escape(legalName)}</div>
      ${stampDataUrl ? `<img src="${stampDataUrl}" alt="">` : ""}
      <div class="by">Authorised Signatory</div>
    </div>
  </div>

  <div class="footer">
    <div class="name">${escape(legalName)}</div>
    ${footer.map((line) => `<div>${line}</div>`).join("")}
  </div>
</div>
</body>
</html>`;
}

/** "100% Advance Payment", or the advance and what's left, from the saved amounts. */
export function defaultPaymentMode(total, advance) {
  const t = Number(total) || 0;
  const a = Number(advance) || 0;
  if (!t || a >= t) return "100% Advance Payment";
  if (!a) return "Payment at the venue";
  const share = Math.round((a / t) * 100);
  return `${share}% Advance Payment, balance at the venue`;
}
