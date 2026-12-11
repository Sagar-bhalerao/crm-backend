import { Router } from "express";
import * as businessUnitController from "../controllers/businessUnit.controller.js";
import { requirePermission } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validation.middleware.js";
import {
  businessUnitIdParam, businessUnitStatusSchema, createBusinessUnitSchema,
  leadIdParam, listBusinessUnitsSchema, updateBusinessUnitSchema,
} from "../validators/businessUnit.validator.js";

export const businessUnitRoutes = Router();

// The quotation builder needs this, so it goes with quotations, not settings
businessUnitRoutes.get("/for-lead/:leadId", requirePermission("quotation.create"), validate({ params: leadIdParam }), businessUnitController.forLead);

businessUnitRoutes.get("/", requirePermission("settings.view"), validate({ query: listBusinessUnitsSchema }), businessUnitController.list);

businessUnitRoutes.get("/:id", requirePermission("settings.view"), validate({ params: businessUnitIdParam }), businessUnitController.getOne);

businessUnitRoutes.get("/:id/pdf", requirePermission("settings.view"), validate({ params: businessUnitIdParam }), businessUnitController.downloadPdf);

businessUnitRoutes.post("/", requirePermission("settings.manage"), validate({ body: createBusinessUnitSchema }), businessUnitController.create);

businessUnitRoutes.put("/:id", requirePermission("settings.manage"), validate({ params: businessUnitIdParam, body: updateBusinessUnitSchema }), businessUnitController.update);

businessUnitRoutes.patch("/:id/status", requirePermission("settings.manage"), validate({ params: businessUnitIdParam, body: businessUnitStatusSchema }), businessUnitController.setStatus);

businessUnitRoutes.post("/:id/pdf", requirePermission("settings.manage"), validate({ params: businessUnitIdParam }), businessUnitController.generatePdf);

businessUnitRoutes.delete("/:id", requirePermission("settings.manage"), validate({ params: businessUnitIdParam }), businessUnitController.remove);
