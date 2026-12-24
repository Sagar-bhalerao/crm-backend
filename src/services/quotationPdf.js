import puppeteer from "puppeteer";
import { hasVat, packageHeading } from "../utils/packageLines.js";
import { buildPath, saveFile } from "../utils/storage.js";

const money = (n) =>
  `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const date = (v) =>
  v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

const escape = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** The quotation as an HTML page, which Puppeteer turns into the PDF. */
function buildHtml(quotation, context) {
  const venue = [context.location_address, context.location_city, context.location_state]
    .filter(Boolean)
    .join(", ");


  // Puppeteer fetches the logo itself, so it has to be a full web address. A
  // relative path, or a logo that fails to load, falls back to the brand name.
  const logoUrl = /^(https?:|data:image\/)/i.test(context.brand_logo_url || "") ? context.brand_logo_url : null;
  const brandMark = logoUrl
    ? `<img class="logo" src="${escape(logoUrl)}" alt="${escape(context.brand_name)}"
         onerror="this.style.display='none'; this.nextElementSibling.style.display='block'">
       <div class="brand" style="display:none">${escape(context.brand_name)}</div>`
    : `<div class="brand">${escape(context.brand_name)}</div>`;
  // Quotations saved before GST went per line have one rate for everything
  const gstOf = (item) => item.gstPercent ?? quotation.taxRate;

  const withVat = hasVat(quotation.items);
  const rows = quotation.items
    .map((item, i) => {
      const discounts = [item.discountPercent, item.additionalDiscountPercent]
        .filter((d) => d > 0)
        .map((d) => `${d}%`)
        .join(" + ");
      const atMinimum = item.quantity != null && item.qty > item.quantity;

      const heading = packageHeading(quotation.items, i);

      return `
      ${heading ? `<tr class="group"><td colspan="8">${escape(heading)}</td></tr>` : ""}
      <tr>
        <td class="num">${i + 1}</td>
        <td>
          ${item.businessUnit ? `<div class="sub">${escape(item.businessUnit)}</div>` : ""}
          ${escape(item.productName || item.description)}
          ${item.itemDescription ? `<div class="sub">${escape(item.itemDescription)}</div>` : ""}
        </td>
        <td class="right">${money(item.basePrice ?? item.rate)}</td>
        <td class="right">${discounts || "—"}</td>
        <td class="right">${money(item.rate)}</td>
        <td class="right">${item.qty}${atMinimum ? `<div class="sub">Min. guarantee</div>` : ""}</td>
        <td class="right">${item.vatPercent > 0 ? `VAT ${item.vatPercent}` : `${withVat ? "GST " : ""}${gstOf(item)}`}%</td>
        <td class="right">${money(item.amount)}</td>
      </tr>`;
    })
    .join("");

  // GST is split equally between CGST and SGST; name the rate only when every line shares it
  const rates = [...new Set(quotation.items.filter((i) => !(i.vatPercent > 0)).map(gstOf))];
  const half = rates.length === 1 ? ` (${rates[0] / 2}%)` : "";
  const cgst = Math.round(quotation.taxAmount * 50) / 100;
  const sgst = Math.round((quotation.taxAmount - cgst) * 100) / 100;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  body {
    font-family: "Helvetica Neue", Arial, sans-serif;
    color: #1f2937; font-size: 12px; margin: 0; padding: 32px 36px;
  }
  .header { display: flex; justify-content: space-between; border-bottom: 2px solid #111827; padding-bottom: 14px; }
  .brand { font-size: 20px; font-weight: 700; color: #111827; }
    .logo { display: block; max-height: 52px; max-width: 200px; object-fit: contain; margin-bottom: 6px; }
  .venue { margin-top: 4px; color: #6b7280; font-size: 11px; line-height: 1.5; }
  .doc { text-align: right; }
  .doc h1 { font-size: 16px; margin: 0 0 4px; letter-spacing: 0.04em; text-transform: uppercase; }
  .doc p { margin: 2px 0; color: #6b7280; font-size: 11px; }

  .panels { display: flex; gap: 28px; margin: 22px 0; }
  .panel { flex: 1; }
  .panel h2 { font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #6b7280; margin: 0 0 6px; }
  .panel p { margin: 2px 0; }
  .panel .name { font-weight: 600; font-size: 13px; }

  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th { background: #f3f4f6; text-align: left; padding: 8px 10px; font-size: 10px;
       text-transform: uppercase; letter-spacing: 0.04em; color: #4b5563; }
    td { padding: 8px 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; font-size: 11px; }
  th { padding: 8px 8px; }
  .sub { color: #6b7280; font-size: 9.5px; margin-top: 1px; }
  .group td { background: #f9fafb; font-weight: 700; color: #111827; }
  tr { break-inside: avoid; }
  .right { text-align: right; }
  .num { width: 28px; color: #9ca3af; }

  .totals { margin-top: 14px; margin-left: auto; width: 260px; }
  .totals div { display: flex; justify-content: space-between; padding: 5px 0; }
  .totals .grand { border-top: 2px solid #111827; margin-top: 6px; padding-top: 8px;
                   font-size: 14px; font-weight: 700; color: #111827; }

  .notes { margin-top: 24px; padding: 12px 14px; background: #f9fafb; border-radius: 4px; font-size: 11px; }
  .footer { margin-top: 28px; border-top: 1px solid #e5e7eb; padding-top: 12px;
            color: #6b7280; font-size: 10px; line-height: 1.6; }
</style>
</head>
<body>
  <div class="header">
    <div>
            ${brandMark}
      <div class="venue">
        ${escape(context.location_name)}${venue ? `<br>${escape(venue)}` : ""}
        ${context.location_phone ? `<br>${escape(context.location_phone)}` : ""}
      </div>
    </div>
    <div class="doc">
      <h1>Quotation</h1>
      <p><strong>${escape(quotation.quotationCode)}</strong>${quotation.version > 1 ? ` v${quotation.version}` : ""}</p>
      <p>Date: ${date(quotation.createdAt || new Date())}</p>
      <p>Valid until: ${date(quotation.validUntil)}</p>
    </div>
  </div>

  <div class="panels">
    <div class="panel">
      <h2>Prepared for</h2>
      <p class="name">${escape(context.customer_name || `${context.first_name} ${context.last_name || ""}`)}</p>
      ${context.company_name ? `<p>${escape(context.company_name)}</p>` : ""}
      <p>${escape(context.mobile)}</p>
      ${context.email ? `<p>${escape(context.email)}</p>` : ""}
    </div>
    <div class="panel">
      <h2>Event</h2>
      <p>Date: ${date(context.event_date)}</p>
      ${context.event_time_slot ? `<p>Time: ${escape(context.event_time_slot)}</p>` : ""}
      <p>Guests: ${context.guests || "—"}${context.kids ? ` (${context.kids} kids)` : ""}</p>
      <p>Reference: ${escape(context.lead_code)}</p>
    </div>
  </div>

  <table>
    <thead>
      <tr>
                <th class="num">#</th><th>Item</th>
        <th class="right">Base price</th><th class="right">Discount</th><th class="right">Offer price</th>
        <th class="right">Qty</th><th class="right">${withVat ? "Tax" : "GST"}</th><th class="right">Taxable value</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="totals">
    <div><span>Subtotal</span><span>${money(quotation.subtotal)}</span></div>
        ${quotation.discountAmount > 0
      ? `<div><span>Discount${quotation.discountType === "percentage" ? ` (${quotation.discount}%)` : ""}</span><span>− ${money(quotation.discountAmount)}</span></div>`
      : ""}
        <div><span>CGST${half}</span><span>${money(cgst)}</span></div>
    <div><span>SGST${half}</span><span>${money(sgst)}</span></div>
    ${withVat ? `<div><span>VAT</span><span>${money(quotation.vatAmount)}</span></div>` : ""}
    <div class="grand"><span>Total</span><span>${money(quotation.total)}</span></div>
  </div>

  ${quotation.notes ? `<div class="notes">${escape(quotation.notes).replace(/\n/g, "<br>")}</div>` : ""}

  <div class="footer">
    ${context.poc_name ? `Your event coordinator: ${escape(context.poc_name)}${context.poc_mobile ? `, ${escape(context.poc_mobile)}` : ""}${context.poc_email ? `, ${escape(context.poc_email)}` : ""}<br>` : ""}
    This quotation is an estimate and does not confirm a booking. Prices are valid for the date and guest
    count shown above. A booking is confirmed only once the advance payment is received.
  </div>
</body>
</html>`;
}

/**
 * Renders the quotation and writes it to storage.
 * Returns the relative path to save on the row.
 */
export async function generateQuotationPdf(quotation, context) {
  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(buildHtml(quotation, context), { waitUntil: "networkidle0" });

    const buffer = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "0mm", bottom: "0mm", left: "0mm", right: "0mm" },
    });

    const fileName = `${quotation.quotationCode}-v${quotation.version}.pdf`;
    const relativePath = buildPath("quotations", fileName);
    await saveFile(relativePath, buffer);
    return relativePath;
  } finally {
    // Always close, or Chromium processes pile up on the server
    await browser.close();
  }
}