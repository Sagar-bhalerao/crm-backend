import { Router } from "express";
import * as quotationController from "../controllers/quotation.controller.js";
import { requirePermission } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validation.middleware.js";
import {
  createQuotationSchema, leadIdParam, listQuotationsSchema, quotationIdParam, quotationStatusSchema,
} from "../validators/quotation.validator.js";
import * as quotationEmailController from "../controllers/quotationEmail.controller.js";
import { emailAttachmentUpload } from "../middlewares/upload.middleware.js";
import { emailPreviewSchema, sendEmailSchema } from "../validators/quotationEmail.validator.js";

export const quotationRoutes = Router();
quotationRoutes.get("/", requirePermission("quotation.view"), validate({ query: listQuotationsSchema }), quotationController.list);

quotationRoutes.get("/:id", requirePermission("quotation.view"), validate({ params: quotationIdParam }), quotationController.getOne);

quotationRoutes.get("/:id/pdf", requirePermission("quotation.view"), validate({ params: quotationIdParam }), quotationController.downloadPdf);

quotationRoutes.post("/:id/pdf", requirePermission("quotation.create"), validate({ params: quotationIdParam }), quotationController.generatePdf);

quotationRoutes.post("/:id/share", requirePermission("quotation.create"), validate({ params: quotationIdParam }), quotationController.share);

quotationRoutes.patch("/:id/status", requirePermission("quotation.create"), validate({ params: quotationIdParam, body: quotationStatusSchema }), quotationController.setStatus);

/** Mounted under /leads, since a quotation always belongs to one. */
export const leadQuotationRoutes = Router({ mergeParams: true });

leadQuotationRoutes.get("/", requirePermission("quotation.view"), validate({ params: leadIdParam }), quotationController.listForLead);

leadQuotationRoutes.post("/", requirePermission("quotation.create"), validate({ params: leadIdParam, body: createQuotationSchema }), quotationController.create);




quotationRoutes.post("/email-attachments", requirePermission("quotation.create"), emailAttachmentUpload, quotationEmailController.upload);
quotationRoutes.get("/:id/email-draft", requirePermission("quotation.create"), validate({ params: quotationIdParam }), quotationEmailController.draft);
quotationRoutes.post("/:id/email-preview", requirePermission("quotation.create"), validate({ params: quotationIdParam, body: emailPreviewSchema }), quotationEmailController.preview);
quotationRoutes.post("/:id/email", requirePermission("quotation.create"), validate({ params: quotationIdParam, body: sendEmailSchema }), quotationEmailController.send);
quotationRoutes.get("/:id/emails", requirePermission("quotation.view"), validate({ params: quotationIdParam }), quotationEmailController.history);