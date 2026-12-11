import * as businessUnitService from "../services/businessUnit.service.js";
import { instructionsFileName } from "../services/instructionsPdf.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { readFile } from "../utils/storage.js";
import { sendCreated, sendOk } from "../utils/response.js";

export const list = asyncHandler(async (req, res) => {
  sendOk(res, await businessUnitService.list(req.query), "Business units loaded");
});

export const forLead = asyncHandler(async (req, res) => {
  sendOk(res, await businessUnitService.forLead(req.params.leadId, req.user), "Business units loaded");
});

export const getOne = asyncHandler(async (req, res) => {
  sendOk(res, await businessUnitService.getById(req.params.id), "Business unit loaded");
});

export const create = asyncHandler(async (req, res) => {
  sendCreated(res, await businessUnitService.create(req.body), "Business unit added");
});

export const update = asyncHandler(async (req, res) => {
  sendOk(res, await businessUnitService.update(req.params.id, req.body), "Business unit updated");
});

export const setStatus = asyncHandler(async (req, res) => {
  const unit = await businessUnitService.setStatus(req.params.id, req.body.status);
  sendOk(res, unit, unit.status === 1 ? "Business unit activated" : "Business unit deactivated");
});

export const remove = asyncHandler(async (req, res) => {
  sendOk(res, await businessUnitService.remove(req.params.id), "Business unit deleted");
});

export const generatePdf = asyncHandler(async (req, res) => {
  sendOk(res, await businessUnitService.generatePdf(req.params.id), "Instructions PDF generated");
});

export const downloadPdf = asyncHandler(async (req, res) => {
  const unit = await businessUnitService.getPdf(req.params.id);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${instructionsFileName(unit)}"`);
  res.send(await readFile(unit.pdfPath));
});
