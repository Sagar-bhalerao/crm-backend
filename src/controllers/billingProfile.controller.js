import * as billingProfileService from "../services/billingProfile.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { sendOk } from "../utils/response.js";

export const get = asyncHandler(async (req, res) => {
  sendOk(res, await billingProfileService.get(req.params.locationId), "Billing details loaded");
});

export const save = asyncHandler(async (req, res) => {
  sendOk(res, await billingProfileService.save(req.params.locationId, req.body, req.user), "Billing details saved");
});

export const uploadStamp = asyncHandler(async (req, res) => {
  sendOk(res, await billingProfileService.saveStamp(req.params.locationId, req.file, req.user), "Stamp uploaded");
});

export const removeStamp = asyncHandler(async (req, res) => {
  sendOk(res, await billingProfileService.removeStamp(req.params.locationId, req.user), "Stamp removed");
});

export const stampImage = asyncHandler(async (req, res) => {
  const { buffer, path } = await billingProfileService.getStamp(req.params.locationId);
  const ext = path.split(".").pop().toLowerCase();
  res.setHeader("Content-Type", ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg");
  res.setHeader("Cache-Control", "private, max-age=300");
  res.send(buffer);
});
