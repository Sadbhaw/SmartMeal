export const MEAL_SECTION_NAMES = ["Breakfast", "Lunch", "Dinner", "Snacks"] as const;

export const getMealSectionCalories = (entries: ReadonlyArray<{ calories: number }>): number =>
  entries.reduce((sum, entry) => sum + entry.calories, 0);

// Leave at least 72 scaled dp per metric and keep both rows balanced on small displays.
export const mealMetricColumns = (availableWidth: number, fontScale: number) =>
  availableWidth >= 4 * 72 * Math.max(1, fontScale) ? 4 : 2;

const quantityDisplay = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20 });
export const formatLoggedAmount = (value: number) =>
  Number.isFinite(Number(value)) ? quantityDisplay.format(value) : "—";
