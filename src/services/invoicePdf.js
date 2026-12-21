import puppeteer from "puppeteer";
import { buildPath, saveFile } from "../utils/storage.js";
import { buildInvoiceHtml } from "./invoiceTemplate.js";

/**
 * Renders the invoice in the PI layout (see invoiceTemplate.js) and writes
 * it to storage. `seller` is the location's billing details; `stamp` is the
 * signed stamp as a data URL, or null. Returns the relative path.
 */
export async function generateInvoicePdf(invoice, context, seller, stamp) {
  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(buildInvoiceHtml({ invoice, context, seller, stampDataUrl: stamp }), { waitUntil: "networkidle0" });

    // The page sets its own A4 size and margins (@page), so every page gets them
    const buffer = await page.pdf({ printBackground: true, preferCSSPageSize: true });

    const relativePath = buildPath("invoices", `${invoice.invoiceNumber}.pdf`);
    await saveFile(relativePath, buffer);
    return relativePath;
  } finally {
    await browser.close();
  }
}
