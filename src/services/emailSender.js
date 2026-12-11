import nodemailer from "nodemailer";
import { query } from "../config/database.js";
import * as messagingRepo from "../repositories/messaging.repository.js";
import { readFile } from "../utils/storage.js";

/**
 * Sends one email for a lead and records the attempt, successful or not,
 * so the lead's Messages tab shows what actually went out.
 */
// Replaces sendLeadEmail and log in backend/src/services/emailSender.js.
// Leave the imports at the top and sendStaffEmail as they are.

// Attachments can now be images and uploads, not only PDFs
const CONTENT_TYPES = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
const contentTypeFor = (filename) =>
  CONTENT_TYPES[String(filename).split(".").pop().toLowerCase()] || "application/octet-stream";

/**
 * Sends one email for a lead and records the attempt, successful or not,
 * so the lead's Messages tab shows what actually went out.
 *
 * `to` defaults to the lead's own address. `quotationId`, `cc`, `bcc` and the
 * attachment list are recorded so a quotation's email history is complete.
 */
export async function sendLeadEmail(
  lead,
  { messageType, to, cc = [], bcc = [], subject, body, attachments = [], userId = null, quotationId = null }
) {
  const recipients = to?.length ? [].concat(to) : lead.email ? [lead.email] : [];
  const record = {
    messageType,
    recipient: recipients.join(", "),
    cc: cc.join(", ") || null,
    bcc: bcc.join(", ") || null,
    subject,
    body,
    userId,
    quotationId,
    attachments: attachments.map(({ filename, source = null, size = null }) => ({ filename, source, size })),
  };

  const config = await messagingRepo.resolveEmailConfig(lead.brandId, lead.locationId);

  if (!config) {
    await log(lead.id, { ...record, status: "failed", error: "No email account is configured for this brand or location." });
    throw new Error("No email account is configured. Add one under Configuration → Email.");
  }
  if (!recipients.length) {
    await log(lead.id, { ...record, status: "failed", error: "The customer has no email address." });
    throw new Error("This customer has no email address.");
  }

  const transport = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure === 1,
    auth: { user: config.smtpUsername, pass: config.smtpPassword },
    connectionTimeout: 15000,
  });

  // Files are read from storage here, so callers only pass paths
  const files = [];
  for (const a of attachments) {
    files.push({ filename: a.filename, content: await readFile(a.path), contentType: a.contentType || contentTypeFor(a.filename) });
  }

  try {
    const info = await transport.sendMail({
      from: config.fromName ? `"${config.fromName}" <${config.fromEmail}>` : config.fromEmail,
      replyTo: config.replyToEmail
        ? config.replyToName
          ? `"${config.replyToName}" <${config.replyToEmail}>`
          : config.replyToEmail
        : undefined,
      to: recipients,
      cc: cc.length ? cc : undefined,
      bcc: bcc.length ? bcc : undefined,
      subject,
      html: body,
      attachments: files,
    });

    await log(lead.id, { ...record, status: "sent", providerRef: info.messageId });
    return { sent: true, to: recipients };
  } catch (err) {
    await log(lead.id, { ...record, status: "failed", error: err.message });
    throw new Error(`Email failed: ${err.message}`);
  } finally {
    transport.close();
  }
}

/** One row per attempt in lead_messages. */
async function log(
  leadId,
  { messageType, recipient, cc = null, bcc = null, subject, body, status, providerRef = null, error = null, userId, quotationId = null, attachments = [] }
) {
  await query(
    `INSERT INTO lead_messages
       (lead_id, channel, message_type, recipient, cc, bcc, subject, body, status, provider_ref, error_message,
        sent_at, created_by, quotation_id, attachments)
     VALUES ($1, 'email', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      leadId, messageType, recipient || "", cc, bcc, subject, body, status, providerRef, error,
      status === "sent" ? new Date() : null, userId, quotationId, JSON.stringify(attachments),
    ]
  );
}


/**
 * Sends an internal email (to staff, not the customer) through the brand's
 * SMTP account. Not logged to lead_messages, which is the customer's thread.
 */
export async function sendStaffEmail({ brandId, locationId, to, subject, html }) {
  const config = await messagingRepo.resolveEmailConfig(brandId, locationId);
  if (!config) throw new Error("No email account is configured for this brand");

  const transport = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure === 1,
    auth: { user: config.smtpUsername, pass: config.smtpPassword },
    connectionTimeout: 15000,
  });

  try {
    await transport.sendMail({
      from: config.fromName ? `"${config.fromName}" <${config.fromEmail}>` : config.fromEmail,
      to,
      subject,
      html,
    });
  } finally {
    transport.close();
  }
}