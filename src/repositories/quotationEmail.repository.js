import { query } from "../config/database.js";

const splitList = (v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);

const toEmail = (row) => ({
  id: row.id,
  to: splitList(row.recipient),
  cc: splitList(row.cc),
  bcc: splitList(row.bcc),
  subject: row.subject,
  body: row.body,
  status: row.status,
  error: row.error_message,
  attachments: row.attachments || [],
  sentAt: row.sent_at,
  createdAt: row.created_date,
  sentByName: row.sent_by_name || null,
});

/** Every attempt to email this quotation, newest first, failures included. */
export async function findByQuotation(quotationId) {
  const { rows } = await query(
    `SELECT m.*, TRIM(CONCAT(u.first_name, ' ', COALESCE(u.last_name, ''))) AS sent_by_name
       FROM lead_messages m
       LEFT JOIN users u ON u.id = m.created_by
      WHERE m.quotation_id = $1 AND m.channel = 'email'
      ORDER BY m.id DESC`,
    [quotationId]
  );
  return rows.map(toEmail);
}
