import * as leadRepo from "../repositories/lead.repository.js";
import * as userRepo from "../repositories/user.repository.js";
import { sendStaffEmail } from "./emailSender.js";
import { sendWhatsAppTemplate } from "./whatsappSender.js";
import { fileURLToPath } from "node:url";

// The logo travels inside the email (cid), so it shows without "load images"
// and without the CRM needing to be reachable from the internet
const LOGO_CID = "circle-crm-mark";
const LOGO_PATH = fileURLToPath(new URL("../asset/crm-logo.png", import.meta.url));

const INK = "#152033";
const MUTED = "#6b7686";
const LINE = "#e6e9ef";

// Where the CRM runs, for the "open the lead" link. Set APP_URL in .env.
const APP_URL = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

const escape = (s) =>
    String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const eventDate = (v) =>
    v ? new Date(v).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "Not set";

function buildEmail({ assignee, assignedBy, lead, link }) {
    const customer = escape(lead.name);
    const phone = String(lead.mobile || "").replace(/[^\d+]/g, "");
    const where = `${lead.brandName ? `${lead.brandName}, ` : ""}${lead.locationName}`;

    const row = (label, value, last = false) => `
          <tr>
            <td style="padding:11px 0;${last ? "" : `border-bottom:1px solid ${LINE};`}color:${MUTED};font-size:13px;width:140px;vertical-align:top;">${label}</td>
            <td style="padding:11px 0;${last ? "" : `border-bottom:1px solid ${LINE};`}color:${INK};font-size:14px;font-weight:600;">${value}</td>
          </tr>`;

    const rows = [
        ["Lead ID", escape(lead.leadCode)],
        ["Customer name", customer],
        ["Mobile", phone ? `<a href="tel:${phone}" style="color:#1f5fbf;text-decoration:none;">${escape(lead.mobile)}</a>` : "Not given"],
        ["Enquiry type", escape(lead.leadType || "Not set")],
        ["Location", escape(where)],
        ["Visit date", escape(eventDate(lead.eventDate))],
        lead.guests ? ["Guests", escape(lead.guests)] : null,
    ].filter(Boolean);

    // Table-based buttons: the only kind Outlook and Gmail both draw properly
    const button = (href, label, primary) => `
              <td style="border-radius:8px;background:${primary ? INK : "#ffffff"};${primary ? "" : `border:1px solid #c9d0d9;`}" bgcolor="${primary ? INK : "#ffffff"}">
                <a href="${href}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:600;color:${primary ? "#ffffff" : INK};text-decoration:none;border-radius:8px;">${label}</a>
              </td>`;

    const preview = `${lead.name}, ${lead.leadType || "new enquiry"} at ${lead.locationName}, ${eventDate(lead.eventDate)}`;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>New lead assigned</title>
</head>
<body style="margin:0;padding:0;background:#eef1f5;">
  <!-- Inbox preview line -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(preview)}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef1f5" style="background:#eef1f5;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;">

          <!-- Card -->
          <tr>
            <td style="background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(21,32,51,0.08);" bgcolor="#ffffff">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">

                <!-- Header -->
                <tr>
                  <td style="background:${INK};padding:26px 32px;" bgcolor="${INK}">
                    <p style="margin:0;font-size:12px;letter-spacing:0.02em;color:#9cc3f5;font-weight:600;">New lead assigned to you</p>
                    <p style="margin:6px 0 0;font-size:24px;line-height:1.25;font-weight:700;color:#ffffff;">${customer}</p>
                    <p style="margin:6px 0 0;font-size:14px;color:#c4ccd8;">${escape(lead.leadType || "Enquiry")}, ${escape(lead.locationName)}</p>
                  </td>
                </tr>

                <!-- Greeting -->
                <tr>
                  <td style="padding:28px 32px 4px;color:${INK};font-size:15px;line-height:1.6;">
                    <p style="margin:0 0 6px;">Hi ${escape(assignee.firstName)},</p>
                    <p style="margin:0;"><strong>${escape(assignedBy.name)}</strong> has assigned you a new lead. Here are the details.</p>
                  </td>
                </tr>

                <!-- Details -->
                <tr>
                  <td style="padding:16px 32px 8px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                      ${rows.map(([label, value], i) => row(label, value, i === rows.length - 1)).join("")}
                    </table>
                  </td>
                </tr>

                <!-- Actions -->
                <tr>
                  <td style="padding:20px 32px 8px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        ${button(link, "Open the lead", true)}
                        ${phone ? `<td style="width:10px;"></td>${button(`tel:${phone}`, `Call ${escape(lead.firstName || "customer")}`, false)}` : ""}
                      </tr>
                    </table>
                  </td>
                </tr>

                <tr>
                  <td style="padding:16px 32px 30px;color:${MUTED};font-size:13px;line-height:1.6;">
                    Please get in touch with the customer as soon as you can. A quick first call makes a booking far more likely.
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding:24px 12px 8px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align:middle;padding-right:8px;">
                    <img src="cid:${LOGO_CID}" width="24" height="24" alt="" style="display:block;border:0;">
                  </td>
                  <td style="vertical-align:middle;font-size:15px;font-weight:700;color:${INK};">
                    Circle <span style="font-weight:400;color:${MUTED};">CRM</span>
                  </td>
                </tr>
              </table>
              <p style="margin:10px 0 0;font-size:12px;line-height:1.6;color:${MUTED};">
                Sent from Circle CRM because a lead was assigned to you.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return { subject: `New lead assigned: ${lead.leadCode}, ${lead.name}`, html };
}

/**
 * Emails and WhatsApps the person a lead was just assigned to, then notes on
 * the lead's activity trail what went out (or why not). Called without
 * waiting, so a slow mail server never holds up the assignment itself.
 */
export async function alertAssignee({ lead, assigneeId, assignedBy }) {
    const assignee = await userRepo.findById(assigneeId);
    if (!assignee || assignee.status !== 1) return;

    const link = `${APP_URL}/leads/${lead.id}`;
    const scope = { brandId: lead.brandId, locationId: lead.locationId };

    const [email, whatsapp] = await Promise.allSettled([
        assignee.email
            ? sendStaffEmail({
                ...scope,
                to: assignee.email,
                ...buildEmail({ assignee, assignedBy, lead, link }),
                attachments: [{ filename: "crm-logo.png", path: LOGO_PATH, cid: LOGO_CID }],
            })
            : Promise.reject(new Error("no email address")),
        sendWhatsAppTemplate({
            ...scope,
            messageType: "crm_notification",
            to: assignee.mobile,
            // Order matches {{1}}…{{8}} in the approved template
            attributes: [
                assignee.firstName,
                assignedBy.name,
                lead.leadCode,
                lead.name,
                lead.leadType || "Not set",
                lead.locationName,
                eventDate(lead.eventDate),
                link,
            ],
        }),
    ]);

    // One line on the lead so the Sales Head can see the alert went out, or why it didn't
    const sent = [email.status === "fulfilled" && "email", whatsapp.status === "fulfilled" && "WhatsApp"].filter(Boolean);
    const failed = [
        email.status === "rejected" && `email (${email.reason.message})`,
        whatsapp.status === "rejected" && `WhatsApp (${whatsapp.reason.message})`,
    ].filter(Boolean);

    const parts = [];
    if (sent.length) parts.push(`${assignee.name} alerted by ${sent.join(" and ")}`);
    if (failed.length) parts.push(`not sent: ${failed.join(", ")}`);
    await leadRepo.addActivity(null, lead.id, "assignment_alert", parts.join("; "), null);
}