import { PACKAGE_BRAND_CODES } from "../config/rateCards.js";
import { LEAD_TYPE_KEYS } from "../config/leads.js";
import * as brandRepo from "../repositories/brand.repository.js";
import * as locationRepo from "../repositories/location.repository.js";
import * as rateCardRepo from "../repositories/rateCard.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { calculate, priceItem } from "../utils/pricing.js";
import { pickRates } from "../utils/rateRules.js";

/**
 * Admins work with every location. Anyone else only with the ones assigned
 * to them, or their brands' if they have none, the same rule as Users.
 */
function mayUse(actor, locationId, brandId) {
  if (["super_admin", "admin"].includes(actor.roleCode)) return true;
  if (actor.locationIds?.length) return actor.locationIds.includes(locationId);
  return Boolean(actor.brandIds?.includes(brandId));
}

/** For the location dropdown on the rate card screen. */
export async function locationsFor(actor) {
  const { items } = await locationRepo.findAll({ status: 1, pageSize: 100, sort: "name:asc" });
  return items.filter((l) => mayUse(actor, l.id, l.brandId));
}

export async function list(query, actor) {
  const items = await rateCardRepo.findAll(query);
  return items.filter((i) => mayUse(actor, i.locationId, i.brandId));
}

export async function getById(id, actor) {
  const item = await rateCardRepo.findById(id);
  // Same message whether it's missing or at someone else's location, so ids can't be probed
  if (!item || !mayUse(actor, item.locationId, item.brandId)) {
    throw ApiError.notFound("That rate card item does not exist.");
  }
  return item;
}

/**
 * The package price before tax, added up exactly like a quotation. A
 * per-guest package is priced for one guest, so the minimum guarantee only
 * counts once it is on a quotation.
 */
function packageRate(items, unit) {
  const lines = items.map((item) => priceItem(unit === "per_guest" ? { ...item, minimumGuarantee: null } : item));
  return calculate(lines).subtotal;
}

export async function create(input, actor) {
  const location = await locationRepo.findById(input.locationId);
  if (!location) throw ApiError.badRequest("Choose a location that exists.");
  if (!mayUse(actor, location.id, location.brandId)) {
    throw ApiError.forbidden("You can only add packages for your own locations.");
  }

  if (input.code) {
    const clash = await rateCardRepo.findByCode(input.locationId, input.code);
    if (clash) throw ApiError.conflict(`Code "${input.code}" is already used by ${clash.name} at this location.`);
  }
  return rateCardRepo.insert({
    ...input,
    brandId: location.brandId,
    rate: packageRate(input.items, input.unit),
  });
}

export async function update(id, changes, actor) {
  const item = await getById(id, actor);
  if (changes.code) {
    const clash = await rateCardRepo.findByCode(item.locationId, changes.code, id);
    if (clash) throw ApiError.conflict(`Code "${changes.code}" is already used by ${clash.name} at this location.`);
  }
  // Going from per guest to a flat charge changes the price too, not only new items
  const items = changes.items || item.items;
  const rate = items.length ? { rate: packageRate(items, changes.unit || item.unit) } : {};

  // Quotations keep the rate they were built with, so changing this is safe
  return rateCardRepo.update(id, { ...changes, ...rate });
}

export async function setStatus(id, status, actor) {
  await getById(id, actor);
  return rateCardRepo.update(id, { status });
}

export async function remove(id, actor) {
  await getById(id, actor);
  await rateCardRepo.remove(id);
  return { id, deleted: true };
}

/** Saves setting up a second outlet from scratch. */
export async function copy(fromLocationId, toLocationId, actor) {
  if (fromLocationId === toLocationId) throw ApiError.badRequest("Choose two different locations.");

  const [from, to] = await Promise.all([
    locationRepo.findById(fromLocationId),
    locationRepo.findById(toLocationId),
  ]);
  if (!from || !to) throw ApiError.badRequest("Choose locations that exist.");
  if (![from, to].every((l) => mayUse(actor, l.id, l.brandId))) {
    throw ApiError.forbidden("You can only copy between your own locations.");
  }

  const copied = await rateCardRepo.copyToLocation(fromLocationId, toLocationId);
  return { copied, from: from.name, to: to.name };
}

async function packagesEnabled(lead) {
  const brand = await brandRepo.findById(lead.brandId);
  return PACKAGE_BRAND_CODES.includes(brand?.code?.toUpperCase());
}

/** The builder hides packages for other brands; this stops them reaching a document any other way. */
export async function checkPackagesAllowed(lead, items) {
  if (items.some((i) => i.packageName) && !(await packagesEnabled(lead))) {
    throw ApiError.badRequest("Packages can't be used for this brand.");
  }
}

/**
 * What the quotation and PI screens offer for one lead: the location's active
 * rate card for that lead type, with the quantity already worked out, and
 * whether this brand can add whole packages.
 */
export async function forLead(lead) {
  // Lead types are typed by hand ("Birthday party"), rate cards use keys
  // ("birthday_party"). One we don't recognise gets everything, not nothing.
  const typeKey = lead.leadType?.trim().toLowerCase().replace(/\s+/g, "_");
  const items = await rateCardRepo.findAll({
    locationId: lead.locationId,
    leadType: LEAD_TYPE_KEYS.includes(typeKey) ? typeKey : undefined,
    status: 1,
  });

  return {
    packagesEnabled: await packagesEnabled(lead),
    items: pickRates(items, lead.eventDate).map((item) => ({
      ...item,
      suggestedQty: item.unit === "per_guest" ? lead.guests || 1 : 1,
    })),
  };
}