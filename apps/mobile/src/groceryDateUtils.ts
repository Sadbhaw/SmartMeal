/**
 * Pure date utility functions for grocery inventory expiry dates.
 * These functions are framework-agnostic and can be tested in isolation.
 */

/**
 * Format a date-only value for display using local calendar components.
 * Returns null if the input is null, undefined, empty, or not a valid YYYY-MM-DD date.
 */
export function formatLocalDateOnly(date: string | null | undefined, locale?: string): string | null {
  if (!date) return null;

  // Date-only values are calendar keys, not UTC instants. Preserve their
  // components when formatting so they cannot shift across time zones.
  const datePart = date.slice(0, 10);
  const match = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const localDate = new Date(year, month - 1, day);
  if (
    localDate.getFullYear() !== year ||
    localDate.getMonth() !== month - 1 ||
    localDate.getDate() !== day
  ) return null;

  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(localDate);
}

/** Backwards-compatible display helper for inventory expiry dates. */
export const formatExpiryDate = formatLocalDateOnly;

/**
 * Check if a grocery item's expiry date is in the past or today.
 * Uses calendar date comparison (no timezone conversion).
 * Returns false if expiry_date is null or undefined.
 */
export function isExpired(item: { expiry_date: string | null | undefined }): boolean {
  if (!item.expiry_date) return false;

  const datePart = item.expiry_date.slice(0, 10);
  const match = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;

  const [, year, month, day] = match;
  const expiryDate = new Date(
    parseInt(year, 10),
    parseInt(month, 10) - 1,
    parseInt(day, 10)
  );

  const today = new Date();
  const todayDate = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );

  // Expired if expiry date is before today, or today (expires today)
  return expiryDate.getTime() <= todayDate.getTime();
}
