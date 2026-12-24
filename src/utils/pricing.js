/**
 * Line pricing shared by quotations and proforma invoices, so an invoice
 * made from a quotation adds up to exactly the same amounts. The quotation
 * builder and PI editor in the browser use the same formulas.
 */

export const round = (n) => Math.round(n * 100) / 100;

export const pct = (v) => Math.min(100, Math.max(0, Number(v) || 0));

/**
 * One line, from what the salesperson typed:
 *   offer price = base less both discounts added together (15% + 25% = 40%)
 *   billed qty  = quantity, or the minimum guarantee if that is higher
 *   amount      = offer price × billed qty, before GST
 */
export function priceItem(item) {
  const base = Number(item.basePrice);
  const discount = Math.min(100, pct(item.discountPercent) + pct(item.additionalDiscountPercent));
  const offer = base * (1 - discount / 100);
  const billedQty = Math.max(Number(item.quantity), Number(item.minimumGuarantee) || 0);
  const amount = round(offer * billedQty);

  return {
    ...item,
    description: [item.businessUnit, item.productName].filter(Boolean).join(" – "),
    discountAmount: round(base - offer),
    rate: round(offer),
    qty: billedQty,
    amount,
    totalDiscount: round((base - offer) * billedQty),
    gstAmount: round((amount * pct(item.gstPercent)) / 100),
    vatAmount: round((amount * pct(item.vatPercent)) / 100),
  };
}

/**
 * Totals from priced lines, never trusted from the browser. Tax is charged
 * per line. taxAmount is GST only; VAT on liquor is kept apart, because
 * CGST and SGST are each half of the GST.
 */
export function calculate(lines) {
  const subtotal = round(lines.reduce((sum, l) => sum + l.amount, 0));
  const taxAmount = round(lines.reduce((sum, l) => sum + l.gstAmount, 0));
  const vatAmount = round(lines.reduce((sum, l) => sum + l.vatAmount, 0));
  return {
    subtotal,
    taxAmount,
    vatAmount,
    total: round(subtotal + taxAmount + vatAmount),
    // The single rate that gives the same GST, for older screens that show one rate
    taxRate: subtotal > 0 ? round((taxAmount / subtotal) * 100) : 0,
  };
}
