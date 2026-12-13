/**
 * Pure helpers for the "Add to Meal Plan" flow.
 *
 * Kept free of any native/React Native imports so they can be unit-tested
 * directly under Node (mirrors the existing `mealPlanDateUtils` /
 * `groceryDateUtils` testable-module pattern).
 */
import { isValidPlanDate } from "./mealPlanDateUtils";
import { MealPlanCategory } from "./mealPlanClient";

/** Preserve food conversion metadata across the food-search-to-plan handoff. */
export const createMealPlanInitialAddItem = <T extends { id: number; name: string; serving_size: number; serving_unit: string }>(
  food: T,
  date: string,
  mealType: MealPlanCategory,
  servings = 1,
) => ({
  foodId: food.id,
  foodName: food.name,
  foodServingSize: food.serving_size,
  foodServingUnit: food.serving_unit,
  date,
  mealType,
  servings,
});

/**
 * A food selected on the Recommendations screen that the user wants to add to
 * the meal plan. `date` is the date the recommendation was viewed for, so the
 * item lands on the same day the user was looking at (D1: date preservation).
 */
export interface RecommendationAddItem {
  foodId: number;
  foodName: string;
  servings: number;
  date: string;
  foodServingSize: number;
  foodServingUnit: string;
}

export interface FoodSelectionContext {
  date: string;
  mealType: MealPlanCategory;
}

/** App-level payload used after Food Search unmounts the initiating screen. */
export const completeFoodSearchHandoff = <T extends { id: number; name: string }>(
  context: FoodSelectionContext,
  food: T
) => ({ ...context, food, servings: 1 });

/** Convert Food Details selections into the same Meal Plan add handoff. */
export const createFoodDetailsHandoff = <T extends { id: number; name: string }>(
  food: T,
  servings: number,
  mealType: MealPlanCategory,
  date: string
) => isValidServings(servings)
  ? { date, mealType, food, servings, returnToProfile: true }
  : null;

/**
 * A food id is valid when it is a positive whole number — matching the
 * backend contract where `food_id` is a numeric primary key.
 */
export const isValidFoodId = (id: unknown): id is number =>
  typeof id === "number" && Number.isInteger(id) && id > 0;

/**
 * Servings must be a finite, positive number.
 */
export const isValidServings = (servings: number): boolean =>
  Number.isFinite(servings) && servings > 0 && servings <= 99_999_999.9999 &&
  Math.abs(servings * 10_000 - Math.round(servings * 10_000)) < 1e-7;

/**
 * Builds the request body for `addPlannedItem` from a validated food id and
 * servings value.
 */
export const buildAddItemPayload = (
  foodId: number,
  mealType: MealPlanCategory,
  servings: number
) => ({
  food_id: foodId,
  meal_type: mealType,
  servings,
});

/**
 * Resolves the date the meal-plan screen should open on when launched from a
 * recommendation. A valid `YYYY-MM-DD` date is preserved; anything else falls
 * back to `fallbackDate` (today). This is the single source of truth for D1.
 */
export const resolveInitialSelectedDate = (
  date: string | undefined,
  fallbackDate: string
): string => (date && isValidPlanDate(date) ? date : fallbackDate);
