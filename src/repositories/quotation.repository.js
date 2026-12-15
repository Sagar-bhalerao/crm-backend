import { query, withTransaction } from "../config/database.js";
import { parsePagination, parseSort } from "../utils/pagination.js";
import { scopeClause } from "./lead.repository.js";


const numOrNull = (v) => (v === null || v === undefined ? null : Number(v));

// Rows saved before the breakdown existed have only description, qty, rate
// and amount, so the breakdown fields come back null for them
const toItem = (row) => ({
  id: row.id,
  description: row.description,
  businessUnit: row.business_unit,
  productName: row.product_name,
  sku: row.sku,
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
  totalDiscount: Number(row.total_discount || 0),
  amount: Number(row.amount), // before GST
  sortOrder: row.sort_order,
});

const toQuotation = (row) => ({
  id: row.id,
  leadId: row.lead_id,
  leadCode: row.lead_code,
  customerName: row.customer_name,
  quotationCode: row.quotation_code,
  version: row.version,
  subtotal: Number(row.subtotal),
  discount: Number(row.discount),
  discountType: row.discount_type || "rupees",
  // What the discount actually came to, so the PDF and screens agree
  discountAmount: row.discount_type === "percentage"
    ? Math.round(Number(row.subtotal) * Number(row.discount)) / 100
    : Number(row.discount),
  taxRate: Number(row.tax_rate),
  taxAmount: Number(row.tax_amount),
  total: Number(row.total),
  validUntil: row.valid_until,
  notes: row.notes,
  pdfPath: row.pdf_path,
  pdfGeneratedAt: row.pdf_generated_at,
  status: row.status,
  sharedAt: row.shared_at,
  createdAt: row.created_date,
  createdBy: row.created_by,
  createdByName: row.created_by_name,
});

const SELECT = () => `
  SELECT q.*, l.lead_code,
         TRIM(CONCAT(l.first_name, ' ', COALESCE(l.last_name, ''))) AS customer_name,
         TRIM(CONCAT(u.first_name, ' ', COALESCE(u.last_name, ''))) AS created_by_name
    FROM quotations q
    LEFT JOIN leads l ON l.id = q.lead_id
    LEFT JOIN users u ON u.id = q.created_by`;

/** Every version for a lead, newest first. */
export async function findByLead(leadId) {
  const { rows } = await query(`${SELECT()} WHERE q.lead_id = $1 ORDER BY q.version DESC`, [leadId]);
  return rows.map(toQuotation);
}

const LIST_SORT = { createdAt: "q.created_date", eventDate: "l.event_date", total: "q.total" };

/**
 * Quotations across every lead the user can see. Only the latest version
 * per lead unless versions = "all", or each revised lead appears several times.
 */
export async function findAll({ search, status, locationId, versions, sort, page, pageSize }, scope) {
  const { offset, ...paging } = parsePagination({ page, pageSize });
  const params = [];
  const where = [];

  const scoped = scopeClause(scope, params);
  if (scoped) where.push(scoped);

  if (versions !== "all") {
    where.push(`q.version = (SELECT max(version) FROM quotations x WHERE x.lead_id = q.lead_id)`);
  }
  if (status) {
    params.push(status);
    where.push(`q.status = $${params.length}`);
  }
  if (locationId) {
    params.push(locationId);
    where.push(`l.location_id = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    where.push(`(q.quotation_code ILIKE $${params.length} OR l.lead_code ILIKE $${params.length}
                 OR l.first_name ILIKE $${params.length} OR l.last_name ILIKE $${params.length}
                 OR l.mobile ILIKE $${params.length})`);
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const { rows: countRows } = await query(
    `SELECT count(*)::int AS total FROM quotations q JOIN leads l ON l.id = q.lead_id ${whereSql}`,
    params
  );

  const { rows } = await query(
    `SELECT q.*, l.lead_code, l.event_date, l.guests,
            TRIM(CONCAT(l.first_name, ' ', COALESCE(l.last_name, ''))) AS customer_name,
            loc.location_name,
            TRIM(CONCAT(u.first_name, ' ', COALESCE(u.last_name, ''))) AS created_by_name,
            TRIM(CONCAT(a.first_name, ' ', COALESCE(a.last_name, ''))) AS assigned_to_name
       FROM quotations q
       JOIN leads l ON l.id = q.lead_id
       LEFT JOIN "location" loc ON loc.id = l.location_id
       LEFT JOIN users u ON u.id = q.created_by
       LEFT JOIN users a ON a.id = l.assigned_to
       ${whereSql}
      ORDER BY ${parseSort(sort, LIST_SORT, "createdAt")}, q.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, paging.pageSize, offset]
  );

  return {
    items: rows.map((r) => ({
      ...toQuotation(r),
      locationName: r.location_name,
      eventDate: r.event_date,
      guests: r.guests,
      assignedToName: r.assigned_to_name || null,
    })),
    total: countRows[0].total,
    ...paging,
  };
}

export async function findById(id) {
  const { rows } = await query(`${SELECT()} WHERE q.id = $1`, [id]);
  if (!rows[0]) return null;

  const { rows: items } = await query(
    `SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY sort_order, id`,
    [id]
  );
  return { ...toQuotation(rows[0]), items: items.map(toItem) };
}

/** The version in play: the newest one that has not been superseded. */
export async function findCurrent(leadId) {
  const { rows } = await query(
    `SELECT id FROM quotations WHERE lead_id = $1 AND status <> 'superseded'
      ORDER BY version DESC LIMIT 1`,
    [leadId]
  );
  return rows[0] ? findById(rows[0].id) : null;
}

const pct = (v) => Math.min(100, Math.max(0, Number(v) || 0));

/**
 * One line, worked out the same way as the quotation builder, so the saved
 * figures match what the salesperson saw:
 *   offer price = base less both discounts added together (15% + 25% = 40%)
 *   billed qty  = quantity, or the minimum guarantee if that is higher
 *   amount      = offer price × billed qty, before GST
 */
function priceItem(item) {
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
  };
}

/** Totals are worked out here, never trusted from the browser. GST is charged per line. */
export function calculate(lines) {
  const subtotal = round(lines.reduce((sum, l) => sum + l.amount, 0));
  const taxAmount = round(lines.reduce((sum, l) => sum + l.gstAmount, 0));
  return {
    subtotal,
    taxAmount,
    total: round(subtotal + taxAmount),
    // The single rate that gives the same GST, for screens and the proforma
    // invoice, which still work with one rate per document
    taxRate: subtotal > 0 ? round((taxAmount / subtotal) * 100) : 0,
  };
}

export const round = (n) => Math.round(n * 100) / 100;

/**
 * Creates the next version for a lead. Any earlier version that is still
 * open becomes "superseded", so only one is ever current.
 */
export async function insertVersion(leadId, data, userId) {
  const id = await withTransaction(async (client) => {
    const { rows: last } = await client.query(
      `SELECT version, quotation_code FROM quotations WHERE lead_id = $1
        ORDER BY version DESC LIMIT 1 FOR UPDATE`,
      [leadId]
    );

    const version = (last[0]?.version || 0) + 1;

    // The code is set once on v1 and carried by every later version
    let code = last[0]?.quotation_code;
    if (!code) {
      const { rows: lead } = await client.query(`SELECT lead_code FROM leads WHERE id = $1`, [leadId]);
      code = `QT-${lead[0].lead_code}`;
    }

    await client.query(
      `UPDATE quotations SET status = 'superseded', updated_date = now()
        WHERE lead_id = $1 AND status IN ('draft', 'shared')`,
      [leadId]
    );

        const lines = data.items.map(priceItem);
    const totals = calculate(lines);

    // Discounts now sit on each line, so the quotation-wide discount is always zero
    const { rows } = await client.query(
      `INSERT INTO quotations
         (lead_id, quotation_code, version, subtotal, discount, discount_type, tax_rate, tax_amount, total,
          valid_until, notes, status, created_by)
       VALUES ($1,$2,$3,$4,0,'rupees',$5,$6,$7,$8,$9,'draft',$10) RETURNING id`,
      [
        leadId, code, version, totals.subtotal, totals.taxRate, totals.taxAmount, totals.total,
        data.validUntil, data.notes, userId,
      ]
    );

    const quotationId = rows[0].id;

    for (const [index, line] of lines.entries()) {
      await client.query(
        `INSERT INTO quotation_items
           (quotation_id, sort_order, description, business_unit, product_name, sku,
            base_price, discount_percent, additional_discount_percent, discount_amount,
            quantity, minimum_guarantee, qty, rate, gst_percent, gst_amount, total_discount, amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          quotationId, index, line.description, line.businessUnit || null, line.productName, line.sku || null,
          line.basePrice, pct(line.discountPercent), pct(line.additionalDiscountPercent), line.discountAmount,
          line.quantity, line.minimumGuarantee || null, line.qty, line.rate, pct(line.gstPercent), line.gstAmount,
          line.totalDiscount, line.amount,
        ]
      );
    }

    return quotationId;
  });

  return findById(id);
}

export async function setPdfPath(id, pdfPath) {
  await query(
    `UPDATE quotations SET pdf_path = $2, pdf_generated_at = now(), updated_date = now() WHERE id = $1`,
    [id, pdfPath]
  );
  return findById(id);
}

// Only a draft becomes "shared": re-sending an older or decided version keeps its status
export async function markShared(id) {
  await query(
    `UPDATE quotations
        SET status = CASE WHEN status = 'draft' THEN 'shared' ELSE status END,
            shared_at = now(), updated_date = now()
      WHERE id = $1`,
    [id]
  );
  return findById(id);
}

export async function setStatus(id, status) {
  await query(`UPDATE quotations SET status = $2, updated_date = now() WHERE id = $1`, [id, status]);
  return findById(id);
}

/** Details the PDF needs that do not live on the quotation itself. */
export async function findContext(leadId) {
  const { rows } = await query(
        `SELECT l.*, b.brand_name AS brand_name, b.code AS brand_code, b.logo_url AS brand_logo_url,
            loc.location_name AS location_name, loc.address AS location_address,
            loc.city AS location_city, loc.state AS location_state,
            loc.contact_number AS location_phone, loc.email AS location_email,
             loc.legal_name AS location_legal_name, loc.gstin AS location_gstin,
            TRIM(CONCAT(u.first_name, ' ', COALESCE(u.last_name, ''))) AS poc_name,
            u.mobile AS poc_mobile, u.email AS poc_email
       FROM leads l
       LEFT JOIN "brand" b ON b.id = l.brand_id
       LEFT JOIN "location" loc ON loc.id = l.location_id
       LEFT JOIN users u ON u.id = l.assigned_to
      WHERE l.id = $1`,
    [leadId]
  );
  return rows[0] || null;
}