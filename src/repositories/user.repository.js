import { query, withTransaction } from "../config/database.js";
import { parsePagination } from "../utils/pagination.js";

const toUser = (row) => ({
  id: row.id,
  firstName: row.first_name,
  lastName: row.last_name,
  name: [row.first_name, row.last_name].filter(Boolean).join(" "),
  email: row.email,
  mobile: row.mobile,
  status: Number(row.status),
  // brandId is the first brand, kept for anything that still expects one
  brandId: row.brand_id,
  brands: row.brands || [],
  brandIds: (row.brands || []).map((b) => b.id),
  brandName: (row.brands || []).map((b) => b.name).join(", ") || null,
  roleId: row.role_id,
  roleName: row.role_name,
  roleCode: row.role_code,
  locations: row.locations || [],
  locationIds: (row.locations || []).map((l) => l.id),
  createdAt: row.created_date,
  updatedAt: row.updated_date,
  lastLoginAt: row.last_login_date,
  // password_hash is never mapped, so it can never leak out of the API
});

const SELECT = () => `
  SELECT u.id, u.first_name, u.last_name, u.email, u.mobile, u.status,
         u.brand_id, u.role_id, u.location_id, u.created_date, u.updated_date, u.last_login_date,
         r.name AS role_name, r.code AS role_code,
         COALESCE(
           (SELECT json_agg(json_build_object('id', b.id, 'name', b.brand_name) ORDER BY b.brand_name)
              FROM user_brands ub
              JOIN "brand" b ON b.id = ub.brand_id
             WHERE ub.user_id = u.id), '[]') AS brands,
         COALESCE(
           (SELECT json_agg(json_build_object('id', l.id, 'name', l.location_name, 'brandId', l.brand_id) ORDER BY l.location_name)
              FROM user_locations ul
              JOIN "location" l ON l.id = ul.location_id
             WHERE ul.user_id = u.id), '[]') AS locations
    FROM users u
    LEFT JOIN roles r ON r.id = u.role_id`;

export async function findAll({ search, status, roleId, brandId, locationId, page, pageSize }, scope = null) {
  const { offset, ...paging } = parsePagination({ page, pageSize });
  const where = [];
  const params = [];

  if (scope?.hiddenRoles?.length) {
    params.push(scope.hiddenRoles);
    where.push(`(u.role_id IS NULL OR u.role_id NOT IN (SELECT id FROM roles WHERE code = ANY($${params.length}::text[])))`);
  }
  if (scope?.excludeUserId) {
    params.push(scope.excludeUserId);
    where.push(`u.id <> $${params.length}`);
  }
  if (scope?.locationIds?.length) {
    params.push(scope.locationIds);
    where.push(`EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id = u.id AND ul.location_id = ANY($${params.length}::int[]))`);
  } else if (scope?.brandIds?.length) {
    params.push(scope.brandIds);
    where.push(`EXISTS (SELECT 1 FROM user_brands ub WHERE ub.user_id = u.id AND ub.brand_id = ANY($${params.length}::int[]))`);
  }

  if (search) {
    params.push(`%${search}%`);
    where.push(`(u.first_name ILIKE $${params.length} OR u.last_name ILIKE $${params.length}
                 OR u.email ILIKE $${params.length} OR u.mobile ILIKE $${params.length})`);
  }
  if (status !== undefined) {
    params.push(status);
    where.push(`u.status = $${params.length}`);
  }
  if (roleId) {
    params.push(roleId);
    where.push(`u.role_id = $${params.length}`);
  }
  if (brandId) {
    params.push(brandId);
    where.push(`EXISTS (SELECT 1 FROM user_brands ub WHERE ub.user_id = u.id AND ub.brand_id = $${params.length})`);
  }
  if (locationId) {
    params.push(locationId);
    where.push(`EXISTS (SELECT 1 FROM user_locations ul
                         WHERE ul.user_id = u.id AND ul.location_id = $${params.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const { rows: countRows } = await query(`SELECT count(*)::int AS total FROM users u ${whereSql}`, params);
  const { rows } = await query(
    `${SELECT()} ${whereSql}
      ORDER BY u.first_name, u.id
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, paging.pageSize, offset]
  );

  return { items: rows.map(toUser), total: countRows[0].total, ...paging };
}

export async function findById(id) {
  const { rows } = await query(`${SELECT()} WHERE u.id = $1`, [id]);
  return rows[0] ? toUser(rows[0]) : null;
}

export async function findByEmail(email, excludeId = null) {
  const { rows } = await query(
    `SELECT id, email, first_name, last_name FROM users
      WHERE LOWER(email) = LOWER($1) AND ($2::int IS NULL OR id <> $2) LIMIT 1`,
    [email, excludeId]
  );
  return rows[0] || null;
}

/** Used by the login flow; the only place the hash is read. */
export async function findForLogin(email) {
  const { rows } = await query(
    `SELECT id, email, password_hash, status FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
    [email]
  );
  return rows[0] || null;
}

/** Brand ids from the list that do not exist. */
export async function findMissingBrands(brandIds) {
  if (!brandIds?.length) return [];
  const { rows } = await query(`SELECT id FROM "brand" WHERE id = ANY($1::int[])`, [brandIds]);
  return brandIds.filter((id) => !rows.some((r) => r.id === id));
}

/**
 * Checks the chosen locations exist and each belongs to one of the chosen
 * brands. Returns [missing ids, names of locations under another brand].
 */
export async function checkLocations(brandIds, locationIds) {
  if (!locationIds?.length) return [[], []];
  const { rows } = await query(
    `SELECT id, location_name, brand_id FROM "location" WHERE id = ANY($1::int[])`,
    [locationIds]
  );
  const missing = locationIds.filter((id) => !rows.some((r) => r.id === id));
  const wrongBrand = rows.filter((r) => !brandIds.includes(r.brand_id)).map((r) => r.location_name);
  return [missing, wrongBrand];
}

async function saveBrands(client, userId, brandIds) {
  await client.query(`DELETE FROM user_brands WHERE user_id = $1`, [userId]);
  if (brandIds?.length) {
    await client.query(
      `INSERT INTO user_brands (user_id, brand_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING`,
      [userId, brandIds]
    );
  }
  // Keep the single brand column in step, as with location_id below
  await client.query(`UPDATE users SET brand_id = $2 WHERE id = $1`, [userId, brandIds?.[0] ?? null]);
}

async function saveLocations(client, userId, locationIds) {
  await client.query(`DELETE FROM user_locations WHERE user_id = $1`, [userId]);
  if (locationIds?.length) {
    await client.query(
      `INSERT INTO user_locations (user_id, location_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING`,
      [userId, locationIds]
    );
  }
  // Keep the primary location on the user row in step with the list
  await client.query(`UPDATE users SET location_id = $2 WHERE id = $1`, [userId, locationIds?.[0] ?? null]);
}

export async function insert(data) {
  const id = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO users (role_id, first_name, last_name, email, mobile, password_hash, status, created_date, updated_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now(), now()) RETURNING id`,
      [data.roleId, data.firstName, data.lastName, data.email, data.mobile, data.passwordHash, data.status]
    );
    await saveBrands(client, rows[0].id, data.brandIds);
    await saveLocations(client, rows[0].id, data.locationIds);
    return rows[0].id;
  });
  return findById(id);
}

export async function update(id, changes) {
  await withTransaction(async (client) => {
    const map = {
      roleId: "role_id", firstName: "first_name", lastName: "last_name",
      email: "email", mobile: "mobile", status: "status", passwordHash: "password_hash",
    };
    const sets = [];
    const params = [];

    for (const [key, column] of Object.entries(map)) {
      if (key in changes) {
        params.push(changes[key]);
        sets.push(`${column} = $${params.length}`);
      }
    }
    if (sets.length > 0) {
      params.push(id);
      await client.query(
        `UPDATE users SET ${sets.join(", ")}, updated_date = now() WHERE id = $${params.length}`,
        params
      );
    }
    if (changes.brandIds) await saveBrands(client, id, changes.brandIds);
    if (changes.locationIds) await saveLocations(client, id, changes.locationIds);
  });
  return findById(id);
}

export async function remove(id) {
  const { rowCount } = await query(`DELETE FROM users WHERE id = $1`, [id]);
  return rowCount > 0;
}

/** The signed-in user with their permission keys. Read on every request. */
export async function findAuthUser(id) {
  const user = await findById(id);
  if (!user) return null;

  const { rows } = await query(
    `SELECT p.key
       FROM role_permissions rp
       JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = $1`,
    [user.roleId]
  );
  return { ...user, permissions: rows.map((r) => r.key) };
}

export async function touchLastLogin(id) {
  await query(`UPDATE users SET last_login_date = now() WHERE id = $1`, [id]);
}

export async function getSalePocsBylocation(locationId) {
  const { rows } = await query(
     `SELECT u.id, u.first_name, u.last_name, u.email, u.mobile, u.status,
            u.brand_id, u.role_id, u.location_id, u.created_date, u.updated_date, u.last_login_date,
            r.name AS role_name, r.code AS role_code, b.brand_name AS brand_name,
            COALESCE(
              (SELECT json_agg(json_build_object('id', l.id, 'name', l.location_name) ORDER BY l.location_name)
                  FROM user_locations ul
                  JOIN "location" l ON l.id = ul.location_id
                  WHERE ul.user_id = u.id), '[]') AS locations
      FROM users u
      LEFT JOIN roles r ON r.id = u.role_id
      LEFT JOIN "brand" b ON b.id = u.brand_id  
    WHERE r.code IN ('sale_person','cct_head')
      AND EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id = u.id AND ul.location_id = $1)`,
    [locationId]
    // `SELECT u.id, u.first_name, u.last_name, u.email, u.mobile, u.status,
    //         u.brand_id, u.role_id, u.location_id, u.created_date, u.updated_date, u.last_login_date,
    //         r.name AS role_name, r.code AS role_code, b.brand_name AS brand_name,
    //         COALESCE(
    //           (SELECT json_agg(json_build_object('id', l.id, 'name', l.location_name) ORDER BY l.location_name)
    //               FROM user_locations ul
    //               JOIN "location" l ON l.id = ul.location_id
    //               WHERE ul.user_id = u.id), '[]') AS locations
    //   FROM users u
    //   LEFT JOIN roles r ON r.id = u.role_id
    //   LEFT JOIN "brand" b ON b.id = u.brand_id  
    // WHERE u.role_id = (SELECT id FROM roles WHERE code IN ('sale_person','cct_head'))
    //   AND EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id = u.id AND ul.location_id = $1)`,
    // [locationId]
  );
  
  return {items: rows.map(toUser)};
}