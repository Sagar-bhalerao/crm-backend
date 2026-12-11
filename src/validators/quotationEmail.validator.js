import { z } from "zod";

const emails = z.array(z.string().trim().email("One of the email addresses isn't valid.")).max(20);

const sections = z.object({
  instructions: z.boolean(),
  policies: z.boolean(),
});

const attachment = z.object({
  source: z.enum(["quotation", "business_unit", "upload"]),
  id: z.coerce.number().int().positive().optional(),
  path: z.string().max(300).optional(),
  filename: z.string().trim().max(200).optional(),
});

export const emailPreviewSchema = z.object({
  intro: z.string().max(20000).default(""),
  closing: z.string().max(20000).default(""),
  sections,
});

export const sendEmailSchema = emailPreviewSchema.extend({
  to: emails.min(1, "Add at least one recipient."),
  cc: emails.default([]),
  bcc: emails.default([]),
  subject: z.string().trim().min(3, "Enter a subject.").max(250),
  attachments: z.array(attachment).max(10, "Attach at most 10 files."),
});
