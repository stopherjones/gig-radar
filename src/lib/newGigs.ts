const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * True when a gig's updatedAt falls within the last 7 days.
 * Gigstamp's updatedAt is the last-change time, so an edited gig can also count as new.
 */
export function isNewThisWeek(updatedAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!updatedAt) return false;
  const time = Date.parse(updatedAt);
  return !Number.isNaN(time) && now - time <= SEVEN_DAYS_MS;
}
