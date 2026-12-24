import { Router } from "express";
import * as rateCardController from "../controllers/rateCard.controller.js";
import { requirePermission } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validation.middleware.js";
import {
  copySchema, createRateCardSchema, listRateCardsSchema,
  rateCardIdParam, rateCardStatusSchema, updateRateCardSchema,
} from "../validators/rateCard.validator.js";

export const rateCardRoutes = Router();

rateCardRoutes.get("/options", requirePermission("ratecard.view"), rateCardController.options);

rateCardRoutes.get("/", requirePermission("ratecard.view"), validate({ query: listRateCardsSchema }), rateCardController.list);

// The quotation builder needs this, so it goes with quotations, not settings
rateCardRoutes.get("/for-lead/:leadId", requirePermission("quotation.create"), rateCardController.forLead);

rateCardRoutes.get("/:id", requirePermission("ratecard.view"), validate({ params: rateCardIdParam }), rateCardController.getOne);

rateCardRoutes.post("/", requirePermission("ratecard.manage"), validate({ body: createRateCardSchema }), rateCardController.create);

rateCardRoutes.post("/copy", requirePermission("ratecard.manage"), validate({ body: copySchema }), rateCardController.copy);

rateCardRoutes.put("/:id", requirePermission("ratecard.manage"), validate({ params: rateCardIdParam, body: updateRateCardSchema }), rateCardController.update);

rateCardRoutes.patch("/:id/status", requirePermission("ratecard.manage"), validate({ params: rateCardIdParam, body: rateCardStatusSchema }), rateCardController.setStatus);

rateCardRoutes.delete("/:id", requirePermission("ratecard.manage"), validate({ params: rateCardIdParam }), rateCardController.remove);