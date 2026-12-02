import * as notificationService from "../services/notification.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendOk } from "../utils/response.js";

export const list = asyncHandler(async (req, res) => {
  sendOk(res, await notificationService.listForUser(req.user), "Notifications loaded");
});

export const markRead = asyncHandler(async (req, res) => {
  await notificationService.markRead(req.params.id, req.user);
  sendOk(res, { id: Number(req.params.id) }, "Marked as read");
});

export const markAllRead = asyncHandler(async (req, res) => {
  await notificationService.markAllRead(req.user);
  sendOk(res, { done: true }, "All marked as read");
});