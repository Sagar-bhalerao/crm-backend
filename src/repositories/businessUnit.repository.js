import { query } from "../config/database.js";

const toUnit = (row) => ({
  id: row.id,
  locationId: row.location_id,
  locationName: row.location_name,
  brandId: row.brand_id,
  brandName: row.brand_name,
  brandLogoUrl: row.brand_logo_url,
  name: row.name,
  displayName: row.display_name || row.name,
  sortOrder: row.sort_order,
  status: Number(row.status),
  instructions: row.instructions || [],
  advancePercent: row.advance_percent === null ? null : Number(row.advance_percent),
  paymentTerms: row.payment_terms || "",
  cancellationPolicy: row.cancellation_policy || "",
  terms: row.terms || "",
  pdfPath: row.pdf_path,
  pdfGeneratedAt: row.pdf_generated_at,
  createdAt: row.created_date,
  updatedAt: row.updated_date,
  defaultSacCode: row.default_sac_code || "",
});

const SELECT = () => `
  SELECT bu.*, l.location_name, l.brand_id, b.brand_name, b.logo_url AS brand_logo_url
    FROM business_units bu
    JOIN "location" l ON l.id = bu.location_id
    LEFT JOIN "brand" b ON b.id = l.brand_id`;

export async function findAll({ locationId, status } = {}) {
  const params = [];
  const where = [];

  if (locationId) {
    params.push(locationId);
    where.push(`bu.location_id = $${params.length}`);
  }
  if (status !== undefined) {
    params.push(status);
    where.push(`bu.status = $${params.length}`);
  }

  const { rows } = await query(
    `${SELECT()} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY l.location_name, bu.sort_order, bu.name`,
    params
  );
  return rows.map(toUnit);
}

export async function findById(id) {
  const { rows } = await query(`${SELECT()} WHERE bu.id = $1`, [id]);
  return rows[0] ? toUnit(rows[0]) : null;
}

/** Names are unique per location: the booking API is searched by them. */
export async function findByName(locationId, name, excludeId = null) {
  const { rows } = await query(
    `SELECT id FROM business_units
      WHERE location_id = $1 AND lower(name) = lower($2) AND ($3::int IS NULL OR id <> $3)`,
    [locationId, name, excludeId]
  );
  return rows[0] || null;
}

export async function insert(d) {
  const { rows } = await query(
    `INSERT INTO business_units
       (location_id, name, display_name, sort_order, status, instructions,
        advance_percent, payment_terms, cancellation_policy, terms, default_sac_code)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [
      d.locationId, d.name, d.displayName || null, d.sortOrder ?? 0, d.status ?? 1,
      JSON.stringify(d.instructions || []), d.advancePercent ?? null,
      d.paymentTerms || null, d.cancellationPolicy || null, d.terms || null, d.defaultSacCode || null,
    ]
  );
  return findById(rows[0].id);
}

const COLUMNS = {
  name: "name",
  displayName: "display_name",
  sortOrder: "sort_order",
  status: "status",
  instructions: "instructions",
  advancePercent: "advance_percent",
  paymentTerms: "payment_terms",
  cancellationPolicy: "cancellation_policy",
  terms: "terms",
  defaultSacCode: "default_sac_code",
};

export async function update(id, changes) {
  const params = [id];
  const sets = [];

  for (const [key, column] of Object.entries(COLUMNS)) {
    if (changes[key] === undefined) continue;
    params.push(key === "instructions" ? JSON.stringify(changes[key]) : changes[key]);
    sets.push(`${column} = $${params.length}`);
  }

  if (sets.length) {
    await query(`UPDATE business_units SET ${sets.join(", ")}, updated_date = now() WHERE id = $1`, params);
  }
  return findById(id);
}

export async function setPdf(id, pdfPath) {
  await query(
    `UPDATE business_units SET pdf_path = $2, pdf_generated_at = now() WHERE id = $1`,
    [id, pdfPath]
  );
  return findById(id);
}

export async function remove(id) {
  await query(`DELETE FROM business_units WHERE id = $1`, [id]);
}
