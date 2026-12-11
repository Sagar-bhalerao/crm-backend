import * as businessUnitRepo from "../repositories/businessUnit.repository.js";
import * as locationRepo from "../repositories/location.repository.js";
import * as leadService from "./lead.service.js";
import { generateInstructionsPdf, hasGuideContent } from "./instructionsPdf.js";
import { ApiError } from "../utils/ApiError.js";
import { fileExists } from "../utils/storage.js";

export const list = (query) => businessUnitRepo.findAll(query);

export async function getById(id) {
  const unit = await businessUnitRepo.findById(id);
  if (!unit) throw ApiError.notFound("That business unit does not exist.");
  return unit;
}

/** Active units at the lead's location, for the quotation builder. */
export async function forLead(leadId, user) {
  const lead = await leadService.getById(leadId, user);
  return businessUnitRepo.findAll({ locationId: lead.locationId, status: 1 });
}

export async function create(input) {
  const location = await locationRepo.findById(input.locationId);
  if (!location) throw ApiError.badRequest("Choose a location that exists.");
  await checkName(input.locationId, input.name);

  return withPdf(await businessUnitRepo.insert(input));
}

export async function update(id, changes) {
  const unit = await getById(id);
  if (changes.name) await checkName(unit.locationId, changes.name, id);

  return withPdf(await businessUnitRepo.update(id, changes));
}

// Turning a unit on or off doesn't change its instructions, so no new PDF
export async function setStatus(id, status) {
  await getById(id);
  return businessUnitRepo.update(id, { status });
}

/**
 * Safe to delete: quotation lines keep the unit's name as text, not a link,
 * so past quotations are unaffected.
 */
export async function remove(id) {
  await getById(id);
  await businessUnitRepo.remove(id);
  return { id, deleted: true };
}

export async function generatePdf(id) {
  const unit = await getById(id);
  if (!hasGuideContent(unit)) {
    throw ApiError.badRequest("Add some instructions or policies first; there is nothing to put in the PDF.");
  }
  return businessUnitRepo.setPdf(id, await generateInstructionsPdf(unit));
}

export async function getPdf(id) {
  const unit = await getById(id);
  if (!unit.pdfPath || !(await fileExists(unit.pdfPath))) {
    throw ApiError.notFound("The instructions PDF has not been generated yet.");
  }
  return unit;
}

async function checkName(locationId, name, excludeId = null) {
  if (await businessUnitRepo.findByName(locationId, name, excludeId)) {
    throw ApiError.conflict(`"${name}" already exists at this location.`);
  }
}

/**
 * Rebuilds the PDF after every save, so emails always attach what the
 * configuration says. The save stands even if the PDF fails; it can be
 * retried from the screen.
 */
async function withPdf(unit) {
  if (!hasGuideContent(unit)) return unit;
  try {
    return await businessUnitRepo.setPdf(unit.id, await generateInstructionsPdf(unit));
  } catch (err) {
    console.error("Instructions PDF failed:", err.message);
    return { ...unit, pdfError: "Saved, but the instructions PDF could not be generated." };
  }
}
