import { query, withTransaction } from "../config/database.js";
import { parsePagination, parseSort } from "../utils/pagination.js";
import { calculate, pct, round } from "../utils/pricing.js";
import { scopeClause } from "./lead.repository.js";

const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));

// Lines saved before the breakdown existed have only description, qty, rate
// and amount, so the breakdown fields come back null for them
const toItem = (row) => ({
  id: row.id,
  description: row.description,
  businessUnit: row.business_unit,
  productName: row.product_name,
  sku: row.sku,
  sacCode: row.sac_code,
  basePrice: numOrNull(row.base_price),
  discountPercent: Number(row.discount_percent || 0),
  additionalDiscountPercent: Number(row.additional_discount_percent || 0),
  discountAmount: Number(row.discount_amount || 0),
  quantity: numOrNull(row.quantity),
  minimumGuarantee: numOrNull(row.minimum_guarantee),
  qty: Number(row.qty), // billed quantity
  rate: Number(row.rate), // offer price per unit
  gstPercent: numOrNull(row.gst_percent),
  gstAmount: Number(row.gst_amount || 0),
  packageName: row.package_name,
  itemDescription: row.item_description,
  vatPercent: Number(row.vat_percent || 0),
  vatAmount: Number(row.vat_amount || 0),
  totalDiscount: Number(row.total_discount || 0),
  amount: Number(row.amount), // before GST
  sortOrder: row.sort_order,
});

const toInvoice = (row) => ({
  id: row.id,
  leadId: row.lead_id,
  leadCode: row.lead_code,
  customerName: row.customer_name,
  quotationId: row.quotation_id,
  quotationVersion: row.quotation_version,
  // The quote was revised after this invoice was made, so the UI can warn
  quotationOutdated: row.newer_quotation_exists === true,
  invoiceNumber: row.invoice_number,
  status: row.status,

  billingName: row.billing_name,
  billingGstin: row.billing_gstin,
  billingAddress: row.billing_address,
  customerPan: row.customer_pan,
  customerCin: row.customer_cin,
  contactPerson: row.contact_person,
  poNumber: row.po_number,
  yourReference: row.your_reference,
  salesPerson: row.sales_person,
  segment: row.segment,
  agentName: row.agent_name,
  paymentTerms: row.payment_terms,

  subtotal: Number(row.subtotal),
  discount: Number(row.discount),
  discountType: row.discount_type,
  discountAmount: row.discount_type === "percentage"
    ? Math.round(Number(row.subtotal) * Number(row.discount)) / 100
    : Number(row.discount),
  taxRate: Number(row.tax_rate),
  taxAmount: Number(row.tax_amount), // GST only
  vatAmount: Number(row.vat_amount || 0),
  total: Number(row.total),

  advanceDue: Number(row.advance_due),
  balanceDue: round(Number(row.total) - Number(row.advance_due)),
  advancePaid: row.advance_paid != null ? Number(row.advance_paid) : null,
  paidAt: row.paid_at,
  paymentMode: row.payment_mode, // how the advance was paid: upi, card…
  paymentReference: row.payment_reference,

  notes: row.notes,
  pdfPath: row.pdf_path,
  pdfGeneratedAt: row.pdf_generated_at,
  sentAt: row.sent_at,
  cancelledAt: row.cancelled_at,
  cancelReason: row.cancel_reason,
  createdAt: row.created_date,
  createdBy: row.created_by,
  createdByName: row.created_by_name,
});

const SELECT = () => `
  SELECT pi.*, l.lead_code, q.version AS quotation_version,
         TRIM(CONCAT(l.first_name, ' ', COALESCE(l.last_name, ''))) AS customer_name,
         TRIM(CONCAT(u.first_name, ' ', COALESCE(u.last_name, ''))) AS created_by_name,
         EXISTS (SELECT 1 FROM quotations q2
                  WHERE q2.lead_id = pi.lead_id AND q2.version > q.version) AS newer_quotation_exists
    FROM proforma_invoices pi
    LEFT JOIN leads l ON l.id = pi.lead_id
    LEFT JOIN quotations q ON q.id = pi.quotation_id
    LEFT JOIN users u ON u.id = pi.created_by`;

/** Every invoice for a lead, cancelled ones included, newest first. */
export async function findByLead(leadId) {
  const { rows } = await query(`${SELECT()} WHERE pi.lead_id = $1 ORDER BY pi.id DESC`, [leadId]);
  return rows.map(toInvoice);
}

const LIST_SORT = { createdAt: "pi.created_date", eventDate: "l.event_date", total: "pi.total" };

/**
 * Invoices across every lead the user can see. Cancelled ones are left out
 * unless asked for by status, so the default list is the ones still in play.
 */
export async function findAll({ search, status, locationId, sort, page, pageSize }, scope) {
  const { offset, ...paging } = parsePagination({ page, pageSize });
  const params = [];
  const where = [];

  const scoped = scopeClause(scope, params);
  if (scoped) where.push(scoped);

  if (status) {
    params.push(status);
    where.push(`pi.status = $${params.length}`);
  } else {
    where.push(`pi.status NOT IN ('cancelled', 'superseded')`);
  }
  if (locationId) {
    params.push(locationId);
    where.push(`l.location_id = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    where.push(`(pi.invoice_number ILIKE $${params.length} OR pi.billing_name ILIKE $${params.length}
                 OR l.lead_code ILIKE $${params.length} OR l.first_name ILIKE $${params.length}
                 OR l.last_name ILIKE $${params.length} OR l.mobile ILIKE $${params.length})`);
  }

  const whereSql = `WHERE ${where.join(" AND ")}`;

  const { rows: countRows } = await query(
    `SELECT count(*)::int AS total FROM proforma_invoices pi JOIN leads l ON l.id = pi.lead_id ${whereSql}`,
    params
  );

  const { rows } = await query(
    `SELECT pi.*, l.lead_code, l.event_date, q.version AS quotation_version,
            TRIM(CONCAT(l.first_name, ' ', COALESCE(l.last_name, ''))) AS customer_name,
            loc.location_name,
            TRIM(CONCAT(u.first_name, ' ', COALESCE(u.last_name, ''))) AS created_by_name,
            TRIM(CONCAT(a.first_name, ' ', COALESCE(a.last_name, ''))) AS assigned_to_name
       FROM proforma_invoices pi
       JOIN leads l ON l.id = pi.lead_id
       LEFT JOIN quotations q ON q.id = pi.quotation_id
       LEFT JOIN "location" loc ON loc.id = l.location_id
       LEFT JOIN users u ON u.id = pi.created_by
       LEFT JOIN users a ON a.id = l.assigned_to
       ${whereSql}
      ORDER BY ${parseSort(sort, LIST_SORT, "createdAt")}, pi.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, paging.pageSize, offset]
  );

  return {
    items: rows.map((r) => ({
      ...toInvoice(r),
      locationName: r.location_name,
      eventDate: r.event_date,
      assignedToName: r.assigned_to_name || null,
    })),
    total: countRows[0].total,
    ...paging,
  };
}

export async function findById(id) {
  const { rows } = await query(`${SELECT()} WHERE pi.id = $1`, [id]);
  if (!rows[0]) return null;

  const { rows: items } = await query(
    `SELECT * FROM proforma_invoice_items WHERE proforma_invoice_id = $1 ORDER BY sort_order, id`,
    [id]
  );
  return { ...toInvoice(rows[0]), items: items.map(toItem) };
}

/** The one invoice in play for a lead: anything not cancelled. */
export async function findActive(leadId) {
  const { rows } = await query(
    `SELECT id FROM proforma_invoices
      WHERE lead_id = $1 AND status NOT IN ('cancelled', 'superseded') LIMIT 1`,
    [leadId]
  );
  return rows[0] ? findById(rows[0].id) : null;
}

/** Priced lines (see utils/pricing.js), with their full breakdown. */
async function insertItems(client, invoiceId, lines) {
  for (const [index, line] of lines.entries()) {
    await client.query(
      `INSERT INTO proforma_invoice_items
         (proforma_invoice_id, sort_order, description, business_unit, product_name, sku, sac_code,
          base_price, discount_percent, additional_discount_percent, discount_amount,
          quantity, minimum_guarantee, qty, rate, gst_percent, gst_amount, total_discount, amount,
          package_name, item_description, vat_percent, vat_amount)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
      [
        invoiceId, index, line.description, line.businessUnit || null, line.productName, line.sku || null,
        line.sacCode || null, line.basePrice, pct(line.discountPercent), pct(line.additionalDiscountPercent),
        line.discountAmount, line.quantity, line.minimumGuarantee || null, line.qty, line.rate,
        pct(line.gstPercent), line.gstAmount, line.totalDiscount, line.amount,
        line.packageName || null, line.itemDescription || null, pct(line.vatPercent), line.vatAmount,
      ]
    );
  }
}

// API field → column for the details typed in the invoice form
const HEADER = {
  billingName: "billing_name",
  billingGstin: "billing_gstin",
  billingAddress: "billing_address",
  customerPan: "customer_pan",
  customerCin: "customer_cin",
  contactPerson: "contact_person",
  poNumber: "po_number",
  yourReference: "your_reference",
  salesPerson: "sales_person",
  segment: "segment",
  agentName: "agent_name",
  paymentTerms: "payment_terms",
  advanceDue: "advance_due",
  notes: "notes",
};

/**
 * Copies a quotation's totals and items into a new draft invoice. Each line
 * gets its business unit's default SAC code. Billing details and the advance
 * come from the caller.
 */
export async function insertFromQuotation(leadId, quotationId, data, userId) {
  const id = await withTransaction(async (client) => {
    // Locking the lead row makes two "Create invoice" clicks take turns,
    // so they can't both read the same count and pick the same number.
    const { rows: lead } = await client.query(`SELECT lead_code FROM leads WHERE id = $1 FOR UPDATE`, [leadId]);
    const { rows: count } = await client.query(
      `SELECT count(*)::int AS n FROM proforma_invoices WHERE lead_id = $1`,
      [leadId]
    );

    // A new version replaces the one in play, as with quotations. The service
    // has already refused if that one is paid.
    await client.query(
      `UPDATE proforma_invoices SET status = 'superseded', updated_date = now()
        WHERE lead_id = $1 AND status IN ('draft', 'sent')`,
      [leadId]
    );
    // Cancelled invoices keep their numbers, so a reissue gets a suffix
    const base = `PI-${lead[0].lead_code}`;
    const invoiceNumber = count[0].n === 0 ? base : `${base}-${count[0].n + 1}`;

    const keys = Object.keys(HEADER);
    const { rows } = await client.query(
      `INSERT INTO proforma_invoices
         (lead_id, quotation_id, invoice_number, ${keys.map((k) => HEADER[k]).join(", ")},
          subtotal, discount, discount_type, tax_rate, tax_amount, vat_amount, total, created_by)
       SELECT q.lead_id, q.id, $3, ${keys.map((_, i) => `$${i + 4}`).join(", ")},
              q.subtotal, q.discount, q.discount_type, q.tax_rate, q.tax_amount, q.vat_amount, q.total, $${keys.length + 4}
         FROM quotations q
        WHERE q.id = $2 AND q.lead_id = $1
       RETURNING id`,
      [leadId, quotationId, invoiceNumber, ...keys.map((k) => data[k] ?? (k === "advanceDue" ? 0 : null)), userId]
    );
    if (rows.length === 0) throw new Error("Quotation not found for this lead");

    const invoiceId = rows[0].id;
    await client.query(
      `INSERT INTO proforma_invoice_items
         (proforma_invoice_id, sort_order, description, business_unit, product_name, sku, sac_code,
          base_price, discount_percent, additional_discount_percent, discount_amount,
          quantity, minimum_guarantee, qty, rate, gst_percent, gst_amount, total_discount, amount,
          package_name, item_description, vat_percent, vat_amount)
       SELECT $1, qi.sort_order, qi.description, qi.business_unit, qi.product_name, qi.sku, bu.default_sac_code,
              qi.base_price, qi.discount_percent, qi.additional_discount_percent, qi.discount_amount,
              qi.quantity, qi.minimum_guarantee, qi.qty, qi.rate, qi.gst_percent, qi.gst_amount, qi.total_discount, qi.amount,
              qi.package_name, qi.item_description, qi.vat_percent, qi.vat_amount
         FROM quotation_items qi
         JOIN quotations q ON q.id = qi.quotation_id
         JOIN leads l ON l.id = q.lead_id
         LEFT JOIN business_units bu ON bu.location_id = l.location_id AND bu.name = qi.business_unit
        WHERE qi.quotation_id = $2`,
      [invoiceId, quotationId]
    );
    return invoiceId;
  });

  return findById(id);
}

/**
 * Edits a draft. When lines come in, they are already priced by the service
 * and the totals are worked out from them; discounts and GST live on each
 * line, so the invoice-wide discount is always zero from here on.
 */
export async function updateDraft(id, changes, lines = null) {
  await withTransaction(async (client) => {
    await client.query(`SELECT id FROM proforma_invoices WHERE id = $1 FOR UPDATE`, [id]);

    const sets = [];
    const params = [];
    const set = (column, value) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };

    for (const [key, column] of Object.entries(HEADER)) {
      if (key in changes) set(column, changes[key]);
    }

    if (lines) {
      await client.query(`DELETE FROM proforma_invoice_items WHERE proforma_invoice_id = $1`, [id]);
      await insertItems(client, id, lines);

      const totals = calculate(lines);
      set("subtotal", totals.subtotal);
      set("discount", 0);
      set("discount_type", "rupees");
      set("tax_rate", totals.taxRate);
      set("tax_amount", totals.taxAmount);
      set("vat_amount", totals.vatAmount);
      set("total", totals.total);
    }

    if (sets.length) {
      params.push(id);
      await client.query(
        `UPDATE proforma_invoices SET ${sets.join(", ")}, updated_date = now() WHERE id = $${params.length}`,
        params
      );
    }
  });

  return findById(id);
}

export async function setPdfPath(id, pdfPath) {
  await query(
    `UPDATE proforma_invoices SET pdf_path = $2, pdf_generated_at = now(), updated_date = now() WHERE id = $1`,
    [id, pdfPath]
  );
  return findById(id);
}

// Only a draft becomes "sent": emailing a paid invoice again must not undo the payment
export async function markSent(id) {
  await query(
    `UPDATE proforma_invoices
        SET status = CASE WHEN status = 'draft' THEN 'sent' ELSE status END,
            sent_at = now(), updated_date = now()
      WHERE id = $1`,
    [id]
  );
  return findById(id);
}

export async function markPaid(id, { advancePaid, paidAt, paymentMode, paymentReference }) {
  await query(
    `UPDATE proforma_invoices
        SET status = 'paid', advance_paid = $2, paid_at = COALESCE($3, now()),
            payment_mode = $4, payment_reference = $5, updated_date = now()
      WHERE id = $1`,
    [id, advancePaid, paidAt, paymentMode, paymentReference]
  );
  return findById(id);
}

export async function cancel(id, reason) {
  await query(
    `UPDATE proforma_invoices
        SET status = 'cancelled', cancelled_at = now(), cancel_reason = $2, updated_date = now()
      WHERE id = $1`,
    [id, reason]
  );
  return findById(id);
}
