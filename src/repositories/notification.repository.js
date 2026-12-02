import { query } from "../config/database.js";

const toNotification = (row) => ({
  id: row.id,
  leadId: row.lead_id,
  type: row.type,
  message: row.message,
  read: row.read_at !== null,
  at: row.created_at,
});

export async function insert({ userId, leadId = null, type, message }) {
  await query(
    `INSERT INTO notifications (user_id, lead_id, type, message) VALUES ($1, $2, $3, $4)`,
    [userId, leadId, type, message]
  );
}

/** The newest notifications for one user, and how many are unread in total. */
export async function findForUser(userId, limit = 30) {
  const [{ rows }, { rows: count }] = await Promise.all([
    query(
      `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
      [userId, limit]
    ),
    query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [userId]),
  ]);
  return { items: rows.map(toNotification), unread: count[0].n };
}

/** Only the owner's own notification is touched, so ids can't be used across users. */
export async function markRead(id, userId) {
  await query(
    `UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 AND read_at IS NULL`,
    [id, userId]
  );
}

export async function markAllRead(userId) {
  await query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [userId]);
}