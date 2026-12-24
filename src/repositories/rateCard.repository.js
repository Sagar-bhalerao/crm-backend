import { query, withTransaction } from "../config/database.js";

const toItem = (row) => ({
  id: row.id,
  businessUnit: row.business_unit,
  productName: row.product_name,
  description: row.description,
  sku: row.sku,
  basePrice: Number(row.base_price),
  discountPercent: Number(row.discount_percent),
  additionalDiscountPercent: Number(row.additional_discount_percent),
  quantity: Number(row.quantity),
  minimumGuarantee: row.minimum_guarantee === null ? null : Number(row.minimum_guarantee),
  gstPercent: Number(row.gst_percent),
  vatPercent: Number(row.vat_percent),
});

const toRateCard = (row) => ({
  id: row.id,
  brandId: row.brand_id,
  locationId: row.location_id,
  locationName: row.location_name,
  name: row.name,
  code: row.code,
  leadType: row.lead_type,
  category: row.category,
  unit: row.unit,
  rate: Number(row.rate),
  minQty: row.min_qty,
  description: row.description,
  sortOrder: row.sort_order,
  status: Number(row.status),
  visitFrom: row.visit_from,
  visitTo: row.visit_to,
  bookingFrom: row.booking_from,
  bookingTo: row.booking_to,
  days: row.days || [],
  ruleType: row.rule_type,
  priority: row.priority,
  createdAt: row.created_date,
  updatedAt: row.updated_date,
  // Empty for rows saved before packages had items
  items: (row.items || []).map(toItem),
});

const SELECT = () => `
  SELECT r.*, l.location_name AS location_name,
         (SELECT json_agg(i ORDER BY i.sort_order, i.id)
            FROM rate_card_items i WHERE i.rate_card_id = r.id) AS items
    FROM rate_cards r
    LEFT JOIN "location" l ON l.id = r.location_id`;

export async function findAll({ locationId, leadType, category, status, search }) {
  const params = [];
  const where = [];

  if (locationId) {
    params.push(locationId);
    where.push(`r.location_id = $${params.length}`);
  }
  if (leadType) {
    // Items with no lead type apply to every type
    params.push(leadType);
    where.push(`(r.lead_type = $${params.length} OR r.lead_type IS NULL)`);
  }
  if (category) {
    params.push(category);
    where.push(`r.category = $${params.length}`);
  }
  if (status !== undefined) {
    params.push(status);
    where.push(`r.status = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    where.push(`(r.name ILIKE $${params.length} OR r.code ILIKE $${params.length} OR r.description ILIKE $${params.length}
                 OR EXISTS (SELECT 1 FROM rate_card_items i
                             WHERE i.rate_card_id = r.id
                               AND (i.product_name ILIKE $${params.length} OR i.description ILIKE $${params.length}
                                    OR i.sku ILIKE $${params.length})))`);
  }

  const { rows } = await query(
    `${SELECT()} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY r.category, r.sort_order, r.name, r.priority DESC`,
    params
  );
  return rows.map(toRateCard);
}

export async function findById(id) {
  const { rows } = await query(`${SELECT()} WHERE r.id = $1`, [id]);
  return rows[0] ? toRateCard(rows[0]) : null;
}

export async function findByCode(locationId, code, excludeId = null) {
  if (!code) return null;
  const { rows } = await query(
    `SELECT id, name FROM rate_cards
      WHERE location_id = $1 AND UPPER(code) = UPPER($2) AND ($3::int IS NULL OR id <> $3) LIMIT 1`,
    [locationId, code, excludeId]
  );
  return rows[0] || null;
}

async function insertItems(client, rateCardId, items) {
  for (const [index, item] of items.entries()) {
    await client.query(
      `INSERT INTO rate_card_items
         (rate_card_id, sort_order, business_unit, product_name, description, sku, base_price,
          discount_percent, additional_discount_percent, quantity, minimum_guarantee, gst_percent, vat_percent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        rateCardId, index, item.businessUnit || null, item.productName, item.description || null, item.sku || null,
        item.basePrice, item.discountPercent, item.additionalDiscountPercent, item.quantity,
        item.minimumGuarantee || null, item.gstPercent, item.vatPercent,
      ]
    );
  }
}

export async function insert(d) {
  const id = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO rate_cards
         (brand_id, location_id, name, code, lead_type, category, unit, rate, min_qty, description, sort_order, status, visit_from, visit_to, booking_from, booking_to, days, rule_type, priority)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
      [
        d.brandId, d.locationId, d.name, d.code, d.leadType, d.category,
        d.unit, d.rate, d.minQty, d.description, d.sortOrder, d.status,
        d.visitFrom, d.visitTo, d.bookingFrom, d.bookingTo, d.days, d.ruleType, d.priority
      ]
    );
    await insertItems(client, rows[0].id, d.items);
    return rows[0].id;
  });
  return findById(id);
}

export async function update(id, changes) {
  const map = {
    name: "name", code: "code", leadType: "lead_type", category: "category", unit: "unit",
    rate: "rate", minQty: "min_qty", description: "description", sortOrder: "sort_order", status: "status",
    visitFrom: "visit_from", visitTo: "visit_to",
    bookingFrom: "booking_from", bookingTo: "booking_to",
    days: "days", ruleType: "rule_type", priority: "priority",
  };
  const sets = [];
  const params = [];

  for (const [key, column] of Object.entries(map)) {
    if (key in changes) {
      params.push(changes[key]);
      sets.push(`${column} = $${params.length}`);
    }
  }
  if (sets.length === 0 && !changes.items) return findById(id);

  params.push(id);
  await withTransaction(async (client) => {
    await client.query(`UPDATE rate_cards SET ${[...sets, "updated_date = now()"].join(", ")} WHERE id = $${params.length}`, params);
    if (changes.items) {
      await client.query(`DELETE FROM rate_card_items WHERE rate_card_id = $1`, [id]);
      await insertItems(client, id, changes.items);
    }
  });
  return findById(id);
}

export async function remove(id) {
  const { rowCount } = await query(`DELETE FROM rate_cards WHERE id = $1`, [id]);
  return rowCount > 0;
}

/**
 * Copies every active package, with its items and dates, to another location.
 * Names already there are skipped. Business units differ between locations,
 * so an item keeps its unit only if the new location has one of that name.
 */
export async function copyToLocation(fromLocationId, toLocationId) {
  return withTransaction(async (client) => {
    const { rows: packages } = await client.query(
      `SELECT r.id FROM rate_cards r
        WHERE r.location_id = $1 AND r.status = 1
          AND NOT EXISTS (
            SELECT 1 FROM rate_cards x
             WHERE x.location_id = $2 AND UPPER(x.name) = UPPER(r.name))
        ORDER BY r.id`,
      [fromLocationId, toLocationId]
    );

    for (const { id } of packages) {
      const { rows } = await client.query(
        `INSERT INTO rate_cards
           (brand_id, location_id, name, code, lead_type, category, unit, rate, min_qty, description, sort_order, status,
            visit_from, visit_to, booking_from, booking_to, days, rule_type, priority)
         SELECT l.brand_id, l.id, r.name, r.code, r.lead_type, r.category, r.unit, r.rate, r.min_qty, r.description, r.sort_order, r.status,
                r.visit_from, r.visit_to, r.booking_from, r.booking_to, r.days, r.rule_type, r.priority
           FROM rate_cards r
           JOIN "location" l ON l.id = $2
          WHERE r.id = $1
         RETURNING id`,
        [id, toLocationId]
      );
      await client.query(
        `INSERT INTO rate_card_items
           (rate_card_id, sort_order, business_unit, product_name, description, sku, base_price,
            discount_percent, additional_discount_percent, quantity, minimum_guarantee, gst_percent, vat_percent)
         SELECT $2, i.sort_order, bu.name, i.product_name, i.description, i.sku, i.base_price,
                i.discount_percent, i.additional_discount_percent, i.quantity, i.minimum_guarantee, i.gst_percent, i.vat_percent
           FROM rate_card_items i
           LEFT JOIN business_units bu ON bu.location_id = $3 AND bu.name = i.business_unit
          WHERE i.rate_card_id = $1`,
        [id, rows[0].id, toLocationId]
      );
    }
    return packages.length;
  });
}
