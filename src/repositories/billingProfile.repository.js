import { query } from "../config/database.js";

// API field → column. Everything the Billing details screen edits.
const COLUMNS = {
  legalName: "legal_name",
  gstin: "gstin",
  pan: "pan",
  cin: "cin",
  serviceCategory: "service_category",
  bankName: "bank_name",
  accountNumber: "account_number",
  accountType: "account_type",
  bankBranch: "bank_branch",
  branchAddress: "branch_address",
  ifsc: "ifsc",
  micr: "micr",
  declaration: "declaration",
  registeredOffice: "registered_office",
  corporateOffice: "corporate_office",
  website: "website",
  email: "email",
};

const toProfile = (row, locationId) => {
  const profile = { locationId: row?.location_id ?? Number(locationId) };
  for (const [key, column] of Object.entries(COLUMNS)) profile[key] = row?.[column] || "";
  profile.stampPath = row?.stamp_path || null;
  profile.updatedAt = row?.updated_date || null;
  return profile;
};

/** A location without a profile yet gets an empty one, so the form always has something to show. */
export async function findByLocation(locationId) {
  const { rows } = await query(`SELECT * FROM billing_profiles WHERE location_id = $1`, [locationId]);
  return toProfile(rows[0], locationId);
}

/** Creates the profile on first save, updates it after that. */
export async function upsert(locationId, data, userId) {
  const keys = Object.keys(COLUMNS).filter((k) => data[k] !== undefined);
  const columns = keys.map((k) => COLUMNS[k]);
  const values = keys.map((k) => (data[k] === "" ? null : data[k]));

  await query(
    `INSERT INTO billing_profiles (location_id, ${[...columns, "updated_by"].join(", ")})
     VALUES ($1, ${[...columns, "updated_by"].map((_, i) => `$${i + 2}`).join(", ")})
     ON CONFLICT (location_id) DO UPDATE SET
       ${[...columns, "updated_by"].map((c) => `${c} = EXCLUDED.${c}`).join(", ")}, updated_date = now()`,
    [locationId, ...values, userId]
  );
  return findByLocation(locationId);
}

export async function setStamp(locationId, stampPath, userId) {
  await query(
    `INSERT INTO billing_profiles (location_id, stamp_path, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (location_id) DO UPDATE SET stamp_path = EXCLUDED.stamp_path,
       updated_by = EXCLUDED.updated_by, updated_date = now()`,
    [locationId, stampPath, userId]
  );
  return findByLocation(locationId);
}
