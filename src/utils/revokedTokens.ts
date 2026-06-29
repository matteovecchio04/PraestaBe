// In-memory token blacklist for logout invalidation.
// Replace with Redis in production for persistence across restarts.
export const revokedTokens = new Set<string>();
