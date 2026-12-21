import * as billingProfileRepo from "../repositories/billingProfile.repository.js";
import * as locationRepo from "../repositories/location.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { buildPath, fileExists, readFile, saveFile } from "../utils/storage.js";

async function checkLocation(locationId) {
  const location = await locationRepo.findById(locationId);
  if (!location) throw ApiError.notFound("That location does not exist.");
  return location;
}

export async function get(locationId) {
  await checkLocation(locationId);
  return billingProfileRepo.findByLocation(locationId);
}

export async function save(locationId, data, user) {
  await checkLocation(locationId);
  return billingProfileRepo.upsert(locationId, data, user.id);
}

/** Saves the signed stamp image. Each upload gets a new name, so a cached old stamp never shows. */
export async function saveStamp(locationId, file, user) {
  await checkLocation(locationId);
  if (!file) throw ApiError.badRequest("Choose an image of the signed stamp.");

  const ext = file.mimetype === "image/png" ? "png" : file.mimetype === "image/webp" ? "webp" : "jpg";
  const path = buildPath("billing-stamps", `location-${locationId}-${Date.now()}.${ext}`);
  await saveFile(path, file.buffer);
  return billingProfileRepo.setStamp(locationId, path, user.id);
}

export async function removeStamp(locationId, user) {
  await checkLocation(locationId);
  return billingProfileRepo.setStamp(locationId, null, user.id);
}

export async function getStamp(locationId) {
  const profile = await get(locationId);
  if (!profile.stampPath || !(await fileExists(profile.stampPath))) {
    throw ApiError.notFound("No stamp has been uploaded for this location.");
  }
  return { buffer: await readFile(profile.stampPath), path: profile.stampPath };
}

/**
 * The stamp as a data URL for the PDF. Puppeteer renders from a string, so
 * it can't load a file path; embedding the image avoids that. Null when
 * there's no stamp, so the PDF just leaves the space for a signature.
 */
export async function stampDataUrl(profile) {
  if (!profile?.stampPath || !(await fileExists(profile.stampPath))) return null;
  const ext = profile.stampPath.split(".").pop().toLowerCase();
  const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return `data:${type};base64,${(await readFile(profile.stampPath)).toString("base64")}`;
}
