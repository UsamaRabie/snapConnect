/**
 * Canonical key for the pair of users in a direct conversation.
 *
 * Sorting the two ids means (a, b) and (b, a) produce the same key, so a unique
 * index on it lets the database enforce one conversation per pair even when both
 * users hit "message" at the same moment.
 */
export const conversationKey = (userIdA: string, userIdB: string): string =>
  [String(userIdA), String(userIdB)].sort().join(":");
