import { randomBytes } from "node:crypto";
import * as businessUnitRepo from "../repositories/businessUnit.repository.js";
import * as leadRepo from "../repositories/lead.repository.js";
import * as quotationRepo from "../repositories/quotation.repository.js";
import * as quotationEmailRepo from "../repositories/quotationEmail.repository.js";
import * as quotationService from "./quotation.service.js";
import { sendLeadEmail } from "./emailSender.js";
import { instructionsFileName } from "./instructionsPdf.js";
import {
  buildEmailHtml, buildSubject, defaultClosing, defaultIntro, hasInstructions, hasPolicies,
} from "./quotationEmailTemplate.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPath, fileExists, readFile, saveFile } from "../utils/storage.js";

const UPLOAD_FOLDER = "email-attachments";

/** Everything the email is built from: the lead's details and the units on this quotation. */
async function load(quotation) {
  const context = await quotationRepo.findContext(quotation.leadId);
  if (!context) throw ApiError.notFound("The lead for this quotation no longer exists.");

  // Units are matched by name, as each quotation line stores it
  const names = new Set(quotation.items.map((i) => i.businessUnit).filter(Boolean));
  const units = names.size
    ? (await businessUnitRepo.findAll({ locationId: context.location_id })).filter((u) => names.has(u.name))
    : [];

  return { context, units };
}

const fileType = (name) => (String(name).split(".").pop() || "").toUpperCase();

async function sizeOf(path) {
  try {
    return (await readFile(path)).length;
  } catch {
    return null;
  }
}

/**
 * What the email builder opens with: recipients, subject, the standard
 * opening and closing, and the attachments it suggests.
 */
export async function getDraft(id, user) {
  let quotation = await quotationService.getById(id, user);

  // An email without its quotation PDF is rarely wanted, so make it if it's missing
  if (!quotation.pdfPath) {
    try {
      quotation = await quotationService.generatePdf(id, user);
    } catch (err) {
      console.error("Quotation PDF failed while preparing the email:", err.message);
    }
  }

  const { context, units } = await load(quotation);

  const attachments = [];
  if (quotation.pdfPath) {
    const filename = `${quotation.quotationCode}-v${quotation.version}.pdf`;
    attachments.push({
      key: "quotation",
      source: "quotation",
      filename,
      type: "PDF",
      size: await sizeOf(quotation.pdfPath),
    });
  }
  for (const unit of units.filter((u) => u.pdfPath)) {
    attachments.push({
      key: `unit-${unit.id}`,
      source: "business_unit",
      id: unit.id,
      filename: instructionsFileName(unit),
      type: "PDF",
      size: await sizeOf(unit.pdfPath),
    });
  }

  return {
    to: context.email ? [context.email] : [],
    cc: [],
    bcc: [],
    subject: buildSubject(quotation, context, units),
    intro: defaultIntro(context, units),
    closing: defaultClosing(context),
    sections: { instructions: units.some(hasInstructions), policies: units.some(hasPolicies) },
    available: { instructions: units.some(hasInstructions), policies: units.some(hasPolicies) },
    attachments,
  };
}

/** The exact HTML that Send would deliver, for the live preview. */
export async function preview(id, input, user) {
  const quotation = await quotationService.getById(id, user);
  const { context, units } = await load(quotation);
  return { html: buildEmailHtml({ quotation, context, units, ...input }) };
}

/**
 * Turns what the browser chose into files on disk. Only files that belong
 * to this quotation, its business units or the upload folder can be sent,
 * whatever the request says.
 */
async function resolveAttachments(refs, quotation, units) {
  const files = [];

  for (const ref of refs) {
    if (ref.source === "quotation") {
      if (!quotation.pdfPath) throw ApiError.badRequest("This quotation has no PDF yet. Generate it first.");
      files.push({
        path: quotation.pdfPath,
        filename: `${quotation.quotationCode}-v${quotation.version}.pdf`,
        source: "quotation",
      });
    } else if (ref.source === "business_unit") {
      const unit = units.find((u) => u.id === ref.id);
      if (!unit?.pdfPath) throw ApiError.badRequest("That instructions PDF is no longer available. Reopen the email.");
      files.push({ path: unit.pdfPath, filename: instructionsFileName(unit), source: "business_unit" });
    } else {
      const path = String(ref.path || "").replace(/\\/g, "/");
      if (path.includes("..") || !path.startsWith(`${UPLOAD_FOLDER}/`)) {
        throw ApiError.badRequest("One of the attachments isn't valid. Remove it and upload it again.");
      }
      if (!(await fileExists(path))) throw ApiError.badRequest("An uploaded file is missing. Upload it again.");
      files.push({ path, filename: ref.filename || path.split("/").pop(), source: "upload" });
    }
  }

  for (const file of files) file.size = await sizeOf(file.path);
  return files;
}

/**
 * Sends the email, then marks the quotation shared and moves the lead on.
 * A failed send is logged by the email sender and changes nothing else, so
 * the salesperson can fix the problem and press Send again.
 */
export async function send(id, input, user) {
  const quotation = await quotationService.getById(id, user);
  const { context, units } = await load(quotation);
  const lead = await leadRepo.findById(quotation.leadId);

  const attachments = await resolveAttachments(input.attachments, quotation, units);
  const body = buildEmailHtml({ quotation, context, units, ...input });

  try {
    await sendLeadEmail(lead, {
      messageType: "quotation",
      to: input.to,
      cc: input.cc,
      bcc: input.bcc,
      subject: input.subject,
      body,
      attachments,
      userId: user.id,
      quotationId: quotation.id,
    });
  } catch (err) {
    throw ApiError.badRequest(err.message);
  }

  const shared = await quotationRepo.markShared(id);

  // Only move the lead forward; never drag it back from a later stage
  if (["new", "assigned", "in_progress"].includes(lead.status)) {
    await leadRepo.update(lead.id, { status: "quotation" });
  }

  await leadRepo.addActivity(
    null, lead.id, "message_sent",
    `Quotation ${quotation.quotationCode} v${quotation.version} emailed to ${input.to.join(", ")}`,
    user.id
  );

  return shared;
}

export async function history(id, user) {
  await quotationService.getById(id, user);
  return quotationEmailRepo.findByQuotation(id);
}

/**
 * Keeps an uploaded file for the email being written. It is only attached
 * if the email is sent with it.
 */
export async function saveUpload(file) {
  if (!file) throw ApiError.badRequest("Choose a file to attach.");

  const safeName = file.originalname.replace(/[^\w.-]+/g, "_").slice(-80);
  const path = buildPath(UPLOAD_FOLDER, `${Date.now()}-${randomBytes(4).toString("hex")}-${safeName}`);
  await saveFile(path, file.buffer);

  return {
    key: `upload-${path}`,
    source: "upload",
    path,
    filename: file.originalname,
    type: fileType(file.originalname),
    size: file.size,
  };
}
