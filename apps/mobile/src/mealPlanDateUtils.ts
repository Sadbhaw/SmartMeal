/**
 * Pure date helpers for the meal-plan client.
 *
 * Kept free of any native/React Native imports so they can be unit-tested
 * directly under Node (mirrors the backend's `isValidDate` in mealPlanRoutes).
 */

/** Returns true when `value` is a real calendar date in `YYYY-MM-DD` form. */
export const isValidPlanDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

/** Calendar helpers use local dates and noon to avoid DST midnight shifts. */
export const addPlanDays = (value: string, amount: number): string => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day + amount, 12);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export const startOfPlanWeek = (value: string): string => {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return addPlanDays(value, -((date.getDay() + 6) % 7));
};

export const getPlanWeek = (value: string): string[] => {
  const monday = startOfPlanWeek(value);
  return Array.from({ length: 7 }, (_, index) => addPlanDays(monday, index));
};

export const getPlanMonth = (value: string): string[] => {
  const [year, month] = value.split("-").map(Number);
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const gridStart = startOfPlanWeek(first);
  return Array.from({ length: 42 }, (_, index) => addPlanDays(gridStart, index));
};

export const formatPlanDate = (value: string, options: Intl.DateTimeFormatOptions): string => {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, options).format(new Date(year, month - 1, day, 12));
};

/** Builds the base URL for a meal plan on a given date. */
export const buildMealPlanUrl = (apiUrl: string, date: string): string =>
  `${apiUrl}/api/meal-plan/${date}`;

/** Builds the URL for a specific planned item on a given date. */
export const buildPlannedItemUrl = (
  apiUrl: string,
  date: string,
  itemId: number
): string => `${apiUrl}/api/meal-plan/${date}/items/${itemId}`;
