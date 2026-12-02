import * as notificationRepo from "../repositories/notification.repository.js";

export const listForUser = (user) => notificationRepo.findForUser(user.id);
export const markRead = (id, user) => notificationRepo.markRead(id, user.id);
export const markAllRead = (user) => notificationRepo.markAllRead(user.id);

/**
 * Sends one notification. A failure here is logged and swallowed: the
 * assignment (or whatever triggered it) has already happened and must not
 * be reported as failed because the bell couldn't be updated.
 */
export async function notify(userId, { leadId, type, message }) {
  if (!userId) return;
  try {
    await notificationRepo.insert({ userId, leadId, type, message });
  } catch (err) {
    console.error("Notification failed:", err.message);
  }
}