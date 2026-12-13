export const MEAL_SECTION_NAMES = ["Breakfast", "Lunch", "Dinner", "Snacks"] as const;

export const getMealSectionCalories = (entries: ReadonlyArray<{ calories: number }>): number =>
  entries.reduce((sum, entry) => sum + entry.calories, 0);
