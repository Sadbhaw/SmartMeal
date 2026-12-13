/**
 * Stage 7 — Planned Meal Nutrition Calculation (Task 2).
 *
 * A small, pure, stateless module that computes the combined nutrition totals
 * for a set of planned food items. It has NO database, API, or AI dependency:
 * it accepts already-normalized per-serving nutrition values plus a planned
 * serving count and returns the summed totals.
 *
 * This module is intentionally self-contained (it does not import from the
 * recommendation engine) so the meal plan service (Task 3) can reuse it without
 * coupling to recommendation logic. Stage 7 accumulates full precision and
 * rounds only the final total, avoiding per-item rounding drift.
 *
 * Rounding convention:
 *   - Per-serving values are multiplied by their planned servings and summed
 *     without intermediate rounding.
 *   - Only final daily totals are rounded to 2 decimals.
 *
 * Nullable fiber (matches mealService.createMealEntry):
 *   - A food whose per-serving fiber is null contributes no fiber to the total
 *     (it is treated as 0 in the sum).
 *   - The combined fiber total is therefore always a number (0 when no item
 *     has fiber data). This mirrors how meal tracking stores fiber: a null
 *     per-entry fiber is simply not added to the daily SUM, so the daily fiber
 *     total is a number (COALESCE'd to 0).
 */

/** A single planned food item with per-serving nutrition and a planned count. */
export interface PlannedFoodItem {
  /** Calories per serving. */
  calories_per_serving: number;
  /** Protein (g) per serving. */
  protein_g: number;
  /** Carbohydrates (g) per serving. */
  carbohydrates_g: number;
  /** Fat (g) per serving. */
  fat_g: number;
  /** Fiber (g) per serving, or null when the food has no fiber data. */
  fiber_g: number | null;
  /** Number of planned servings (may be fractional). */
  servings: number;
}

/** Combined nutrition totals for a planned set of food items. */
export interface PlannedNutritionTotals {
  calories: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
  fiber_g: number;
}

/** Round to 2 decimals, matching the existing meal-tracking convention. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Compute the combined nutrition totals for all planned food items.
 *
 * Pure and deterministic: identical inputs always produce identical output.
 * Returns zero totals for an empty plan.
 */
export function calculatePlannedNutrition(
  items: PlannedFoodItem[]
): PlannedNutritionTotals {
  let calories = 0;
  let protein_g = 0;
  let carbohydrates_g = 0;
  let fat_g = 0;
  let fiber_g = 0;

  for (const item of items) {
    const servings = item.servings;
    calories += item.calories_per_serving * servings;
    protein_g += item.protein_g * servings;
    carbohydrates_g += item.carbohydrates_g * servings;
    fat_g += item.fat_g * servings;
    // Null fiber contributes nothing (treated as 0), matching mealService.
    fiber_g += item.fiber_g === null ? 0 : item.fiber_g * servings;
  }

  return {
    calories: round2(calories),
    protein_g: round2(protein_g),
    carbohydrates_g: round2(carbohydrates_g),
    fat_g: round2(fat_g),
    fiber_g: round2(fiber_g),
  };
}
