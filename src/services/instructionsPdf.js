import puppeteer from "puppeteer";
import { buildPath, saveFile } from "../utils/storage.js";
import { toPoints } from "../utils/points.js";

const escape = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const list = (text) => {
  const points = toPoints(text);
  return points.length ? `<ul>${points.map((p) => `<li>${escape(p)}</li>`).join("")}</ul>` : "";
};

/** True when there is something worth putting in a PDF. */
export function hasGuideContent(unit) {
  return (
    unit.instructions.some((s) => toPoints(s.body).length) ||
    unit.advancePercent != null ||
    [unit.paymentTerms, unit.cancellationPolicy, unit.terms].some((t) => toPoints(t).length)
  );
}

export function buildHtml(unit) {
  const logoUrl = /^(https?:|data:image\/)/i.test(unit.brandLogoUrl || "") ? unit.brandLogoUrl : null;
  const brandMark = logoUrl
    ? `<img class="logo" src="${escape(logoUrl)}" alt="${escape(unit.brandName)}"
         onerror="this.style.display='none'; this.nextElementSibling.style.display='block'">
       <div class="brand" style="display:none">${escape(unit.brandName)}</div>`
    : `<div class="brand">${escape(unit.brandName)}</div>`;

  const sections = unit.instructions
    .filter((s) => toPoints(s.body).length)
    .map((s) => `<section><h2>${escape(s.heading)}</h2>${list(s.body)}</section>`)
    .join("");

  const payment =
    unit.advancePercent != null || toPoints(unit.paymentTerms).length
      ? `<section><h2>Payment</h2>
           ${unit.advancePercent != null ? `<p class="lead">An advance of <strong>${unit.advancePercent}%</strong> of the total confirms the booking.</p>` : ""}
           ${list(unit.paymentTerms)}
         </section>`
      : "";

  const cancellation = toPoints(unit.cancellationPolicy).length
    ? `<section><h2>Cancellation policy</h2>${list(unit.cancellationPolicy)}</section>`
    : "";

  const terms = toPoints(unit.terms).length
    ? `<section><h2>Terms and conditions</h2>${list(unit.terms)}</section>`
    : "";

  const updated = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  body { font-family: "Helvetica Neue", Arial, sans-serif; color: #1f2937; font-size: 12px;
         line-height: 1.55; margin: 0; padding: 0 40px; }
  .header { display: flex; justify-content: space-between; align-items: flex-end;
            border-bottom: 2px solid #111827; padding-bottom: 14px; margin-bottom: 18px; }
  .logo { display: block; max-height: 52px; max-width: 200px; object-fit: contain; }
  .brand { font-size: 20px; font-weight: 700; color: #111827; }
  .title { text-align: right; }
  .title h1 { font-size: 18px; margin: 0; color: #111827; }
  .title p { margin: 2px 0 0; color: #6b7280; font-size: 11px; }
  section { margin-bottom: 16px; break-inside: avoid; }
  h2 { font-size: 13px; color: #111827; margin: 0 0 6px; padding-bottom: 4px; border-bottom: 1px solid #e5e7eb; }
  ul { margin: 0; padding-left: 18px; }
  li { margin: 3px 0; }
  .lead { margin: 0 0 6px; }
  .footer { margin-top: 24px; color: #9ca3af; font-size: 10px; }
</style>
</head>
<body>
  <div class="header">
    <div>${brandMark}</div>
    <div class="title">
      <h1>${escape(unit.displayName)}</h1>
      <p>Important instructions for your visit, ${escape(unit.locationName)}</p>
    </div>
  </div>
  ${sections}${payment}${cancellation}${terms}
  <p class="footer">Updated ${updated}. These instructions may change; the latest version is shared with every quotation.</p>
</body>
</html>`;
}

/** Renders the unit's instructions and returns the relative path to save on the row. */
export async function generateInstructionsPdf(unit) {
  const browser = await puppeteer.launch({ headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage"] });

  try {
    const page = await browser.newPage();
    await page.setContent(buildHtml(unit), { waitUntil: "networkidle0" });
    // Page margins rather than body padding, so a second page gets them too
    const buffer = await page.pdf({ format: "A4", printBackground: true, margin: { top: "12mm", bottom: "12mm" } });

    // One file per unit, overwritten on every save, so emails always attach the latest
    const relativePath = buildPath("business-units", `business-unit-${unit.id}-instructions.pdf`);
    await saveFile(relativePath, buffer);
    return relativePath;
  } finally {
    await browser.close();
  }
}

/** The name the customer sees on the attachment, e.g. "Imagicaa_Theme_Park_Instructions.pdf". */
export const instructionsFileName = (unit) =>
  `${unit.displayName.replace(/[^\w]+/g, "_").replace(/^_|_$/g, "")}_Instructions.pdf`;
