import { getStatus, LEAD_STATUSES } from "../config/leads.js";
import * as leadRepo from "../repositories/lead.repository.js";
import * as locationRepo from "../repositories/location.repository.js";
import { ApiError } from "../utils/ApiError.js";
import * as invoiceRepo from "../repositories/invoice.repository.js";
import { notify } from "./notification.service.js";
import { alertAssignee } from "./assignmentAlert.js";
/**
 * What this user is allowed to see, from their permissions:
 *   lead.view.all      every lead
 *   lead.view.outlet   leads at the locations they cover
 *   lead.view          only the ones assigned to them
 */
export function scopeFor(user) {
  const has = (p) => user.permissions.includes(p);
  // Users tied to brands see only those brands; Super Admin and users with no brand see all
  const brandIds = user.roleCode === "super_admin" || !user.brandIds?.length ? null : user.brandIds;

  if (has("lead.view.all")) return { all: true, brandIds };
  if (has("lead.view.outlet")) return { locationIds: user.locationIds || [], brandIds };
  return { assignedTo: user.id, brandIds };
}

/** Where this user may put a lead: every location of their brand, or the ones they cover. */
export async function usableLocations(user) {
  const scope = scopeFor(user);
  if (scope.all) return locationRepo.findUsable({ brandIds: scope.brandIds });
  return locationRepo.findUsable({ brandIds: scope.brandIds, ids: user.locationIds || [] });
}

export const list = (query, user) => leadRepo.findAll(query, scopeFor(user));
export const listFollowups = (user) => leadRepo.findScheduledFollowups(scopeFor(user));

export async function getById(id, user) {
  const lead = await leadRepo.findById(id);
  if (!lead) throw ApiError.notFound("That lead does not exist.");

  const scope = scopeFor(user);
  const allowed =
    // Inside the user's brands (no brandIds means every brand)…
    (!scope.brandIds || scope.brandIds.includes(lead.brandId)) &&
    // …and one of: every lead, a lead at their locations, or one assigned to them
    (scope.all ||
      scope.locationIds?.includes(lead.locationId) ||
      (scope.assignedTo && lead.assignedTo === scope.assignedTo));

  // Same message as a missing lead, so the id cannot be used to probe
  if (!allowed) throw ApiError.notFound("That lead does not exist.");
  return lead;
}

const normalEmail = (e) => e?.trim().toLowerCase() || null;
// +91 98200-12345 and 9820012345 are the same number
const normalMobile = (m) => {
  const digits = String(m || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
};

/** Leads created in the CRM by a user, and by the website form. */
export async function create(input, user = null) {
  const location = await locationRepo.findById(input.locationId);
  if (!location) throw ApiError.badRequest("Choose a location that exists.");
  if (location.status !== 1) throw ApiError.badRequest(`${location.name} is inactive.`);
  // Someone signed in can only add leads where they work; the website form has no user
  if (user) {
    const allowed = await usableLocations(user);
    if (!allowed.some((l) => l.id === location.id)) {
      throw ApiError.badRequest("You can only add leads for your own locations.");
    }
  }

  // only someone allowed to assign may set the while creating
  const mayAssign = user?.permissions.includes("lead.assign");
  const assignedTo = mayAssign && input.assignedTo ? input.assignedTo : null;


  const contact = { email: normalEmail(input.email), mobile: normalMobile(input.mobile) };

  // The same person submitting twice within a couple of minutes (a double click,
  // a retry on a slow connection) gets the lead from the first submission
  const outcome = await leadRepo.withContactLock(contact, async (client) => {
    const existingId = await leadRepo.findJustCreated(client, { locationId: location.id, ...contact });
    if (existingId) return { id: existingId, duplicate: true };

    const id = await leadRepo.insertWith(client, {
      ...input,
      brandId: location.brandId,
      status: assignedTo ? "assigned" : "new",
      createdBy: user?.id || null,
    });
    return { id, duplicate: false };
  });

  return { ...(await leadRepo.findById(outcome.id)), duplicate: outcome.duplicate };
}

export async function update(id, changes, user) {
  const lead = await getById(id, user);
  if (["finalized", "cancelled"].includes(lead.status)) {
    throw ApiError.badRequest("A finalized or cancelled lead cannot be edited.");
  }

  // Moving to another location changes the brand too
  if (changes.locationId && changes.locationId !== lead.locationId) {
    const location = await locationRepo.findById(changes.locationId);
    const allowed = await usableLocations(user);
    if (!allowed.some((l) => l.id === location.id)) {
      throw ApiError.badRequest("You can only move a lead to one of your own locations.");
    }
    if (!location) throw ApiError.badRequest("Choose a location that exists.");

    changes.brandId = location.brandId;
  }

  const updated = await leadRepo.update(id, changes);
  await leadRepo.addActivity(null, id, "updated", "Lead details updated", user.id);
  return updated;
}

/** Only the moves listed in config/leads.js are allowed. */
export async function changeStatus(id, { status, reason }, user) {
  const lead = await getById(id, user);
  if (lead.status === status) return lead;

  const current = getStatus(lead.status);
  if (!current?.next.includes(status)) {
    const target = getStatus(status);
    throw ApiError.badRequest(`A lead cannot move from ${current?.label} to ${target?.label || status}.`);
  }
  if (status === "not_interested" && !reason) {
    throw ApiError.badRequest("Give a reason when marking a lead as not interested.");
  }

  // A booking is only real once the advance is in
  if (status === "finalized") {
    const invoice = await invoiceRepo.findActive(id);
    if (invoice?.status !== "paid") {
      throw ApiError.badRequest("Record the advance payment on the proforma invoice before finalizing.");
    }
  }

  const updated = await leadRepo.update(id, {
    status,
    lostReason: status === "not_interested" ? reason : null,
  });

  const label = getStatus(status).label;
  await leadRepo.addActivity(null, id, "status_changed", `Status changed to ${label}${reason ? `: ${reason}` : ""}`, user.id);
  return updated;
}

export async function assign(id, assignedTo, user) {
  const lead = await getById(id, user);
  const newOwner = Number(assignedTo);

  const updated = await leadRepo.update(id, {
    assignedTo: newOwner,
    assignedAt: new Date(),
    // A brand new lead becomes assigned; later stages keep their stage
    status: lead.status === "new" ? "assigned" : lead.status,
  });
  await leadRepo.addActivity(null, id, "assigned", `Assigned to ${updated.assignedToName}`, user.id);

  // Tell the new owner, unless they assigned it to themselves
  if (newOwner !== user.id) {
    await notify(newOwner, {
      leadId: lead.id,
      type: "lead_assigned",
      message: `${user.name} assigned you ${updated.leadCode}: ${updated.name}${updated.leadType ? `, ${updated.leadType}` : ""}`,
    });
  }

  // And the previous owner, so the lead doesn't just vanish from their list
  if (lead.assignedTo && lead.assignedTo !== newOwner && lead.assignedTo !== user.id) {
    await notify(lead.assignedTo, {
      leadId: lead.id,
      type: "lead_reassigned",
      message: `${updated.leadCode} (${updated.name}) was reassigned to ${updated.assignedToName}`,
    });
  }

  // Email and WhatsApp can take a few seconds; the assignment doesn't wait for them
  if (newOwner !== user.id) {
    alertAssignee({ lead: updated, assigneeId: newOwner, assignedBy: user })
      .catch((err) => console.error("Assignment alert failed:", err.message));
  }
  return updated;
}

export async function addFollowup(id, input, user) {
  const lead = await getById(id, user);
  if (["finalized", "cancelled"].includes(lead.status)) {
    throw ApiError.badRequest("This lead is closed, so follow-ups cannot be added.");
  }

  await leadRepo.addFollowup(id, input, user.id);

  // Logging the first follow-up means work has started
  if (["new", "assigned"].includes(lead.status)) {
    await leadRepo.update(id, { status: "in_progress" });
  }
  return leadRepo.findById(id);
}

export async function getDetail(id, user) {
  const lead = await getById(id, user);
  const [activities, followups, messages] = await Promise.all([
    leadRepo.listActivities(id),
    leadRepo.listFollowups(id),
    leadRepo.listMessages(id),
  ]);
  return { ...lead, activities, followups, messages };
}

export async function remove(id, user) {
  const lead = await getById(id, user);
  if (lead.status === "finalized") {
    throw ApiError.badRequest("A finalized lead cannot be deleted.");
  }
  await leadRepo.remove(id);
  return { id, deleted: true };
}

export async function getSummary(user) {
  const byStatus = await leadRepo.countByStatus(scopeFor(user));
  const total = Object.values(byStatus).reduce((sum, n) => sum + n, 0);
  return {
    total,
    byStatus: Object.fromEntries(LEAD_STATUSES.map((s) => [s.key, byStatus[s.key] || 0])),
  };
}

export const leadTypesFor = (user) => leadRepo.findLeadTypes(scopeFor(user));
