import * as quotationEmailService from "../services/quotationEmail.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendCreated, sendOk } from "../utils/response.js";

export const draft = asyncHandler(async (req, res) => {
  sendOk(res, await quotationEmailService.getDraft(req.params.id, req.user), "Email draft ready");
});

export const preview = asyncHandler(async (req, res) => {
  sendOk(res, await quotationEmailService.preview(req.params.id, req.body, req.user), "Preview ready");
});

export const send = asyncHandler(async (req, res) => {
  const quotation = await quotationEmailService.send(req.params.id, req.body, req.user);
  sendOk(res, quotation, `Quotation emailed to ${req.body.to.join(", ")}`);
});

export const history = asyncHandler(async (req, res) => {
  sendOk(res, await quotationEmailService.history(req.params.id, req.user), "Emails loaded");
});

export const upload = asyncHandler(async (req, res) => {
  sendCreated(res, await quotationEmailService.saveUpload(req.file), "File attached");
});
