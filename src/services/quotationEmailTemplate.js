import sanitizeHtml from "sanitize-html";
import { hasVat, packageHeading } from "../utils/packageLines.js";
import { toPoints } from "../utils/points.js";

/**
 * The quotation email. Generation only: nothing here sends or saves.
 *
 * The salesperson edits the opening and closing messages. Everything between
 * them (details, items, totals, instructions, policies) is built here from
 * the saved quotation and the business unit's configuration, so typing in
 * the email can never change a price.
 */

const INK = "#152033";
const MUTED = "#6b7280";
const LINE = "#e5e7eb";
const FONT = "Arial, Helvetica, sans-serif";

const escape = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const round2 = (n) => Math.round(n * 100) / 100;

// Whole rupees without decimals; anything else to the paisa (₹1,062 but ₹32,021.10)
const money = (n) => {
  const value = Number(n || 0);
  const decimals = Number.isInteger(value) ? 0 : 2;
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
};

// Dates are formatted in India time whatever the server's clock is set to
const longDate = (v) =>
  v
    ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })
    : "";

export const customerName = (context) =>
  [context.first_name, context.last_name].filter(Boolean).join(" ").trim() || "Customer";

/** "Imagicaa Theme Park and Imagicaa Water Park", or the brand when there are no units. */
export function unitNames(units, context) {
  const names = units.map((u) => u.displayName);
  if (!names.length) return context.brand_name || context.location_name || "";
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function buildSubject(quotation, context, units) {
  const version = quotation.version > 1 ? ` v${quotation.version}` : "";
  return `Group visit offer from ${unitNames(units, context)} – ${quotation.quotationCode}${version}`;
}

/** The opening the editor starts with; the salesperson can change all of it. */
export function defaultIntro(context, units) {
  return [
    `<p>Dear ${escape(customerName(context))},</p>`,
    `<p>Greetings from ${escape(unitNames(units, context))}!</p>`,
    `<p>Kindly find below the exclusive offer for your group visit.</p>`,
  ].join("");
}

export function defaultClosing(context) {
  const signature = [
    "Warm regards,",
    context.poc_name,
    [context.brand_name, context.location_name].filter(Boolean).join(", "),
    context.poc_mobile,
  ]
    .filter(Boolean)
    .map(escape)
    .join("<br>");

  return [
    "<p>We look forward to hosting your group. Reply to this email or call us to confirm, or if you would like anything changed.</p>",
    `<p>${signature}</p>`,
  ].join("");
}

// Email clients ignore stylesheets, so every tag the editor produces gets its style inline
const RICH_STYLES = {
  p: "margin:0 0 12px;",
  h2: `margin:18px 0 8px;font-size:18px;line-height:1.3;color:${INK};`,
  h3: `margin:16px 0 6px;font-size:16px;line-height:1.3;color:${INK};`,
  ul: "margin:0 0 12px;padding-left:22px;",
  ol: "margin:0 0 12px;padding-left:22px;",
  li: "margin:0 0 4px;",
  a: "color:#1f5fbf;text-decoration:underline;",
  strong: "font-weight:bold;",
  b: "font-weight:bold;",
  em: "font-style:italic;",
  i: "font-style:italic;",
  u: "text-decoration:underline;",
  s: "text-decoration:line-through;",
  blockquote: `margin:0 0 12px;padding-left:12px;border-left:3px solid ${LINE};color:${MUTED};`,
  br: "",
};

/**
 * What the editor sent, reduced to plain formatting. This is customer-facing
 * HTML typed in the browser, so scripts, images, iframes and any styles the
 * browser added are all dropped here.
 */
export function sanitizeRichText(html) {
  return sanitizeHtml(String(html || ""), {
    allowedTags: Object.keys(RICH_STYLES),
    allowedAttributes: { "*": ["style"], a: ["href", "style", "target", "rel"] },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    transformTags: Object.fromEntries(
      Object.entries(RICH_STYLES).map(([tag, style]) => [
        tag,
        (tagName, attribs) => ({
          tagName,
          attribs: {
            ...(tag === "a" ? { href: attribs.href, target: "_blank", rel: "noopener" } : {}),
            ...(style ? { style } : {}),
          },
        }),
      ])
    ),
  }).trim();
}

const sectionHeading = (text) =>
  `<h3 style="margin:24px 0 8px;font-size:15px;line-height:1.3;color:${INK};border-bottom:1px solid ${LINE};padding-bottom:6px;">${escape(text)}</h3>`;

const bullets = (text) => {
  const points = toPoints(text);
  if (!points.length) return "";
  return `<ul style="margin:0 0 8px;padding-left:20px;">${points
    .map((p) => `<li style="margin:0 0 4px;">${escape(p)}</li>`)
    .join("")}</ul>`;
};

function detailsTable(quotation, context, units) {
  const minimum = Math.max(0, ...quotation.items.map((i) => Number(i.minimumGuarantee) || 0));
  const packages = [...new Set(quotation.items.map((i) => i.packageName).filter(Boolean))];
  const rows = [
    ["Quotation", `${quotation.quotationCode}${quotation.version > 1 ? ` (v${quotation.version})` : ""}`],
    ["Date of visit", longDate(context.event_date)],
    ["Park", unitNames(units, context)],
    ["Package", packages.join(", ") || context.lead_type],
    ["Guests", context.guests],
    ["Minimum guarantee", minimum || ""],
  ].filter(([, value]) => value !== "" && value !== null && value !== undefined);

  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#f8fafc;border:1px solid ${LINE};border-radius:6px;margin:4px 0 20px;">
    ${rows
      .map(
        ([label, value], i) => `
    <tr>
      <td style="padding:8px 14px;font-size:13px;color:${MUTED};width:40%;${i ? `border-top:1px solid ${LINE};` : ""}">${escape(label)}</td>
      <td style="padding:8px 14px;font-size:14px;color:${INK};font-weight:bold;${i ? `border-top:1px solid ${LINE};` : ""}">${escape(value)}</td>
    </tr>`
      )
      .join("")}
  </table>`;
}

function itemsTable(quotation) {
  // Quotations saved before GST went per line have one rate for everything
  const gstOf = (item) => item.gstPercent ?? quotation.taxRate;
  const th = (label, align = "right") =>
    `<th style="padding:9px 8px;font-size:11px;font-weight:bold;color:${MUTED};text-align:${align};background:#f3f4f6;border-bottom:1px solid ${LINE};">${label}</th>`;
  const td = (content, align = "right", extra = "") =>
    `<td style="padding:10px 8px;font-size:13px;color:${INK};text-align:${align};vertical-align:top;border-bottom:1px solid ${LINE};${extra}">${content}</td>`;

  // Only quotations with liquor say "tax"; the rest keep the GST wording
  const withVat = hasVat(quotation.items);
  const tax = withVat ? "tax" : "GST";

  const rows = quotation.items
    .map((item, index) => {
      const vat = Number(item.vatPercent) || 0;
      const gst = vat ? 0 : Number(gstOf(item)) || 0;
      const heading = packageHeading(quotation.items, index);
      const headingRow = heading
        ? `<tr><td colspan="6" style="padding:9px 8px;font-size:13px;font-weight:bold;color:${INK};background:#f8fafc;border-bottom:1px solid ${LINE};">${escape(heading)}</td></tr>`
        : "";
      const about = item.itemDescription
        ? `<div style="font-size:11px;color:${MUTED};margin-top:2px;">${escape(item.itemDescription)}</div>`
        : "";
      const base = item.basePrice ?? item.rate;
      const withTax = round2(item.rate * (1 + (gst + vat) / 100));
      const lineGst = item.gstPercent != null ? item.gstAmount : round2((item.amount * gst) / 100);
      const unit = item.businessUnit
        ? `<div style="font-size:11px;color:${MUTED};margin-bottom:2px;">${escape(item.businessUnit)}</div>`
        : "";
      const struck = base > item.rate ? `<span style="color:${MUTED};text-decoration:line-through;">${money(base)}</span>` : money(base);

      return `${headingRow}<tr>
        ${td(`${unit}${escape(item.productName || item.description)}${about}`, "left")}
        ${td(struck)}
        ${td(money(item.rate))}
        ${td(`${money(withTax)}<div style="font-size:11px;color:${MUTED};">incl. ${vat ? `${vat}% VAT` : `${gst}% GST`}</div>`, "right", "font-weight:bold;")}
        ${td(escape(item.qty))}
        ${td(money(item.amount + lineGst + (item.vatAmount || 0)))}
      </tr>`;
    })
    .join("");

  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid ${LINE};">
    <tr>
      ${th(quotation.items.some((i) => i.packageName) ? "Item" : "Ticket", "left").replace("<th ", '<th width="26%" ')}${th(`Price without ${tax}`)}${th(`Offer price without ${tax}`)}${th(`Selling price with ${tax}`)}${th("Qty")}${th("Amount")}
    </tr>
    ${rows}
  </table>`;
}

function totalsTable(quotation, units) {
  const cgst = round2(quotation.taxAmount / 2);
  const sgst = round2(quotation.taxAmount - cgst);
  // With units asking different advances, quote the higher one
  const advance = Math.max(-1, ...units.map((u) => (u.advancePercent == null ? -1 : u.advancePercent)));

  const row = (label, value, strong) =>
    `<tr>
      <td style="padding:4px 0;font-size:${strong ? 15 : 13}px;color:${strong ? INK : MUTED};${strong ? `font-weight:bold;border-top:2px solid ${INK};padding-top:8px;` : ""}">${label}</td>
      <td style="padding:4px 0;font-size:${strong ? 15 : 13}px;color:${INK};text-align:right;${strong ? `font-weight:bold;border-top:2px solid ${INK};padding-top:8px;` : ""}">${value}</td>
    </tr>`;

  return `
  <table role="presentation" cellpadding="0" cellspacing="0" align="right" style="border-collapse:collapse;width:280px;max-width:100%;margin:14px 0 0;">
    ${row("Taxable value", money(quotation.subtotal))}
    ${quotation.discountAmount > 0 ? row("Discount", `− ${money(quotation.discountAmount)}`) : ""}
    ${row("CGST", money(cgst))}
    ${row("SGST", money(sgst))}
    ${quotation.vatAmount > 0 ? row("VAT", money(quotation.vatAmount)) : ""}
    ${row(quotation.vatAmount > 0 ? "Total (incl. taxes)" : "Total (incl. GST)", money(quotation.total), true)}
    ${advance >= 0 ? row(`Advance to confirm (${advance}%)`, money(round2((quotation.total * advance) / 100))) : ""}
  </table>
  <div style="clear:both;"></div>`;
}

function instructionsBlock(units) {
  const withContent = units.filter((u) => u.instructions.some((s) => toPoints(s.body).length));
  return withContent
    .map((u) => {
      const title = withContent.length > 1 ? `${u.displayName}: important instructions` : "Important instructions";
      const sections = u.instructions
        .filter((s) => toPoints(s.body).length)
        .map(
          (s) =>
            `<p style="margin:12px 0 4px;font-size:13px;font-weight:bold;color:${INK};">${escape(s.heading)}</p>${bullets(s.body)}`
        )
        .join("");
      return sectionHeading(title) + sections;
    })
    .join("");
}

function policiesBlock(units) {
  // Units at one location often share their policies; show identical ones once
  const groups = [];
  for (const u of units) {
    const key = JSON.stringify([u.advancePercent, u.paymentTerms, u.cancellationPolicy, u.terms]);
    const group = groups.find((g) => g.key === key);
    if (group) group.units.push(u);
    else groups.push({ key, units: [u], policy: u });
  }

  return groups
    .map(({ units: members, policy }) => {
      const suffix = groups.length > 1 ? ` (${members.map((m) => m.displayName).join(", ")})` : "";
      const payment =
        policy.advancePercent != null || toPoints(policy.paymentTerms).length
          ? sectionHeading(`Payment${suffix}`) +
            (policy.advancePercent != null
              ? `<p style="margin:0 0 8px;">An advance of <strong>${policy.advancePercent}%</strong> of the total confirms the booking.</p>`
              : "") +
            bullets(policy.paymentTerms)
          : "";
      const cancellation = toPoints(policy.cancellationPolicy).length
        ? sectionHeading(`Cancellation policy${suffix}`) + bullets(policy.cancellationPolicy)
        : "";
      const terms = toPoints(policy.terms).length ? sectionHeading(`Terms and conditions${suffix}`) + bullets(policy.terms) : "";
      return payment + cancellation + terms;
    })
    .join("");
}

/**
 * The whole email as sent. The live preview calls this too, so what the
 * salesperson sees is exactly what the customer gets.
 */
export function buildEmailHtml({ quotation, context, units, intro, closing, sections }) {
  const logoUrl = /^https?:/i.test(context.brand_logo_url || "") ? context.brand_logo_url : null;
  const brand = logoUrl
    ? `<img src="${escape(logoUrl)}" alt="${escape(context.brand_name)}" height="44" style="display:block;height:44px;width:auto;max-width:200px;border:0;">`
    : `<span style="font-size:20px;font-weight:bold;color:${INK};">${escape(context.brand_name)}</span>`;

  const validity = quotation.validUntil
    ? `<p style="margin:20px 0 0;padding:10px 14px;background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;font-size:13px;color:#9a3412;">This offer is valid until <strong>${escape(longDate(quotation.validUntil))}</strong>.</p>`
    : "";

  return `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f5f7;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;">
  <tr><td align="center" style="padding:24px 10px;">
    <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#ffffff;border:1px solid ${LINE};border-radius:8px;font-family:${FONT};color:#1f2937;font-size:14px;line-height:1.6;">
      <tr>
        <td style="padding:20px 24px;border-bottom:3px solid ${INK};">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="vertical-align:middle;">${brand}</td>
            <td style="vertical-align:middle;text-align:right;font-size:12px;color:${MUTED};">
              Quotation<br><strong style="color:${INK};font-size:13px;">${escape(quotation.quotationCode)}${quotation.version > 1 ? ` v${quotation.version}` : ""}</strong>
            </td>
          </tr></table>
        </td>
      </tr>
      <tr><td style="padding:24px 24px 8px;">${sanitizeRichText(intro)}</td></tr>
      <tr>
        <td style="padding:0 24px;">
          ${detailsTable(quotation, context, units)}
          ${itemsTable(quotation)}
          ${totalsTable(quotation, units)}
          ${validity}
          ${sections.instructions ? instructionsBlock(units) : ""}
          ${sections.policies ? policiesBlock(units) : ""}
        </td>
      </tr>
      <tr><td style="padding:24px 24px 8px;">${sanitizeRichText(closing)}</td></tr>
      <tr>
        <td style="padding:14px 24px 20px;border-top:1px solid ${LINE};font-size:11px;color:#9ca3af;">
          This quotation is an estimate and does not confirm a booking. A booking is confirmed once the advance payment is received.
        </td>
      </tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/** Whether a unit has anything for the instructions or policies sections. */
export const hasInstructions = (u) => u.instructions.some((s) => toPoints(s.body).length);
export const hasPolicies = (u) =>
  u.advancePercent != null || [u.paymentTerms, u.cancellationPolicy, u.terms].some((t) => toPoints(t).length);
