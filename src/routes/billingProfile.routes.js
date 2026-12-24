import { Router } from "express";
import * as billingProfileController from "../controllers/billingProfile.controller.js";
import { requirePermission } from "../middlewares/auth.middleware.js";
import { stampUpload } from "../middlewares/upload.middleware.js";
import { validate } from "../middlewares/validation.middleware.js";
import { billingProfileSchema, locationIdParam } from "../validators/billingProfile.validator.js";

export const billingProfileRoutes = Router();

const params = validate({ params: locationIdParam });

billingProfileRoutes.get("/:locationId", requirePermission("billing.view"), params, billingProfileController.get);

billingProfileRoutes.put("/:locationId", requirePermission("billing.manage"), validate({ params: locationIdParam, body: billingProfileSchema }), billingProfileController.save);

billingProfileRoutes.get("/:locationId/stamp", requirePermission("billing.view"), params, billingProfileController.stampImage);

billingProfileRoutes.post("/:locationId/stamp", requirePermission("billing.manage"), params, stampUpload, billingProfileController.uploadStamp);

billingProfileRoutes.delete("/:locationId/stamp", requirePermission("billing.manage"), params, billingProfileController.removeStamp);
