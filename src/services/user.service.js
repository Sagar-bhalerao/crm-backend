import bcrypt from "bcryptjs";
import * as brandRepo from "../repositories/brand.repository.js";
import * as locationRepo from "../repositories/location.repository.js";
import * as roleRepo from "../repositories/role.repository.js";
import * as userRepo from "../repositories/user.repository.js";
import { ApiError } from "../utils/ApiError.js";

const ADMIN_ROLES = ["super_admin", "admin"];
const isAdmin = (actor) => ADMIN_ROLES.includes(actor.roleCode);

/** Roles this person may neither see in the list nor hand out. */
function hiddenRolesFor(actor) {
  if (actor.roleCode === "super_admin") return [];
  if (actor.roleCode === "admin") return ["super_admin"];
  return ADMIN_ROLES;
}

/**
 * Which users this person manages.
 *   Super Admin  everyone
 *   Admin        everyone except Super Admins
 *   Anyone else (a Sales Head)  users who share one of their locations, or
 *                one of their brands if they have no locations; never admins,
 *                and never themselves, so they can't widen their own access
 */
function userScope(actor) {
  const scope = { hiddenRoles: hiddenRolesFor(actor) };
  if (isAdmin(actor)) return scope;

  scope.excludeUserId = actor.id;
  if (actor.locationIds?.length) scope.locationIds = actor.locationIds;
  else scope.brandIds = actor.brandIds?.length ? actor.brandIds : [0]; // no brands: nobody
  return scope;
}

function canManage(actor, target) {
  const scope = userScope(actor);
  if (scope.hiddenRoles.includes(target.roleCode)) return false;
  if (scope.excludeUserId === target.id) return false;
  if (scope.locationIds) return target.locationIds.some((id) => scope.locationIds.includes(id));
  if (scope.brandIds) return target.brandIds.some((id) => scope.brandIds.includes(id));
  return true;
}

export const list = (query, actor) => userRepo.findAll(query, userScope(actor));

export async function getById(id, actor) {
  const user = await userRepo.findById(id);
  // Same message whether it's missing or out of reach, so ids can't be probed
  if (!user || !canManage(actor, user)) throw ApiError.notFound("That user does not exist.");
  return user;
}

/** Roles, brands and locations this person may hand out, for the user form. */
export async function getOptions(actor) {
  const hidden = hiddenRolesFor(actor);
  const roles = (await roleRepo.findAll({ status: 1 }))
    .filter((r) => !hidden.includes(r.code))
    .map((r) => ({ id: r.id, name: r.name, code: r.code }));

  if (isAdmin(actor)) {
    const { items } = await brandRepo.findAll({ pageSize: 100, sort: "name:asc" });
    return {
      roles,
      brands: items.filter((b) => Number(b.status) === 1).map((b) => ({ id: b.id, name: b.name })),
      locations: await locationRepo.findUsable(),
      
    };
  }

  return {
    roles,
    brands: actor.brands || [],
    locations: await locationRepo.findUsable({
      brandIds: actor.brandIds,
      ids: actor.locationIds?.length ? actor.locationIds : null,
    }),
  };
}

async function checkRole(roleId, actor) {
  const role = await roleRepo.findById(roleId);
  if (!role) throw ApiError.badRequest("Choose a role that exists.");
  if (role.status !== 1) throw ApiError.badRequest(`${role.name} is inactive. Pick an active role.`);
  if (hiddenRolesFor(actor).includes(role.code)) {
    throw ApiError.forbidden(`You can't give someone the ${role.name} role.`);
  }
  return role;
}

async function checkBrandsAndLocations(brandIds = [], locationIds = []) {
  const missing = await userRepo.findMissingBrands(brandIds);
  if (missing.length) throw ApiError.badRequest("One of the chosen brands does not exist.");

  const [missingLocations, wrongBrand] = await userRepo.checkLocations(brandIds, locationIds);
  if (missingLocations.length) throw ApiError.badRequest("One of the chosen locations does not exist.");
  if (wrongBrand.length) {
    throw ApiError.badRequest(`${wrongBrand.join(", ")} is not under any of the chosen brands.`);
  }
}

/** Ids added or removed between two lists. */
const changedIds = (before = [], after = []) => [
  ...after.filter((id) => !before.includes(id)),
  ...before.filter((id) => !after.includes(id)),
];

/**
 * A Sales Head can only give or take away access they have themselves.
 * Brands or locations an admin set that are outside theirs are left alone.
 */
function checkWithinOwnAccess(actor, before, after) {
  if (isAdmin(actor)) return;

  if (changedIds(before.brandIds, after.brandIds).some((id) => !actor.brandIds.includes(id))) {
    throw ApiError.forbidden("You can only add or remove your own brands.");
  }
  if (actor.locationIds?.length) {
    if (changedIds(before.locationIds, after.locationIds).some((id) => !actor.locationIds.includes(id))) {
      throw ApiError.forbidden("You can only add or remove your own locations.");
    }
  }
}

export async function create(input, actor) {
  const clash = await userRepo.findByEmail(input.email);
  if (clash) throw ApiError.conflict(`${input.email} already has an account.`);

  await checkRole(input.roleId, actor);
  await checkBrandsAndLocations(input.brandIds, input.locationIds);
  checkWithinOwnAccess(actor, { brandIds: [], locationIds: [] }, input);

  // Otherwise the new user would share none of their locations and vanish from their list
  if (!isAdmin(actor) && actor.locationIds?.length && !input.locationIds?.length) {
    throw ApiError.badRequest("Choose at least one of your locations.");
  }

  const { password, ...rest } = input;
  return userRepo.insert({ ...rest, passwordHash: await bcrypt.hash(password, 10) });
}

export async function update(id, changes, actor) {
  const user = await getById(id, actor);

  if (changes.email) {
    const clash = await userRepo.findByEmail(changes.email, id);
    if (clash) throw ApiError.conflict(`${changes.email} already has an account.`);
  }
  if (changes.roleId) await checkRole(changes.roleId, actor);

  if (changes.brandIds || changes.locationIds) {
    const after = {
      brandIds: changes.brandIds ?? user.brandIds,
      locationIds: changes.locationIds ?? user.locationIds,
    };
    await checkBrandsAndLocations(after.brandIds, after.locationIds);
    checkWithinOwnAccess(actor, user, after);
  }

  return userRepo.update(id, changes);
}

export async function setStatus(id, status, actor) {
  await getById(id, actor);
  return userRepo.update(id, { status });
}

/** An admin or Sales Head setting a new password. The old one is not needed. */
export async function setPassword(id, password, actor) {
  await getById(id, actor);
  await userRepo.update(id, { passwordHash: await bcrypt.hash(password, 10) });
  return { id, passwordChanged: true };
}

/**
 * Deleting a user is permanent. Deactivating is usually what you want,
 * since leads keep pointing at whoever handled them.
 */
export async function remove(id, actor) {
  const user = await getById(id, actor);
  if (user.roleCode === "super_admin") {
    const admins = await userRepo.findAll({ roleId: user.roleId, status: 1, pageSize: 100 });
    if (admins.total <= 1) throw ApiError.badRequest("This is the last active Super Admin, so it cannot be deleted.");
  }
  await userRepo.remove(id);
  return { id, deleted: true };
}

export async function getSalePocsByLocation(locationId) {
  return userRepo.getSalePocsBylocation(locationId);
}
