import { Router } from "express";
import { z } from "zod";
import * as notificationController from "../controllers/notification.controller.js";
import { validate } from "../middlewares/validation.middleware.js";

const idParam = z.object({ id: z.coerce.number().int().positive() });

export const notificationRoutes = Router();

notificationRoutes.get("/", notificationController.list);
notificationRoutes.post("/read-all", notificationController.markAllRead);
notificationRoutes.post("/:id/read", validate({ params: idParam }), notificationController.markRead);