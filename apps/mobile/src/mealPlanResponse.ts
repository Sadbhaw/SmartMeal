import type { MealPlan, MealPlanCategory, MealPlanMealNutrition, MealPlanTotals, MealPlanTotalsByMeal } from "./mealPlanClient";

const mealCategories: MealPlanCategory[] = ["breakfast", "lunch", "dinner", "snack"];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Normalize optional per-meal summaries without hiding a broken item collection. */
export const normalizeMealPlanResponse = (value: unknown): MealPlan => {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Meal plan response is missing its items list");
  }
  if (value.items.some((item) => !isRecord(item) || !mealCategories.includes(item.meal_type as MealPlanCategory))) {
    throw new Error("Meal plan response contains an item with an invalid meal category");
  }
  const rawTotals = isRecord(value.totals_by_meal) ? value.totals_by_meal : {};
  const totalsByMeal = Object.fromEntries(mealCategories.map((category) => {
    const rawSummary = rawTotals[category];
    if (!isRecord(rawSummary)) return [category, undefined];
    const fields: Array<keyof MealPlanTotals> = ["calories", "protein_g", "carbohydrates_g", "fat_g", "fiber_g"];
    const summary: MealPlanMealNutrition = {};
    for (const field of fields) {
      const nutrient = rawSummary[field];
      summary[field] = typeof nutrient === "number" && Number.isFinite(nutrient) ? nutrient : null;
    }
    return [category, summary];
  })) as MealPlanTotalsByMeal;
  return { ...value, totals_by_meal: totalsByMeal } as unknown as MealPlan;
};

/** Return all four categories, including empty categories, for rendering. */
export const getMealPlanSections = (plan: MealPlan) => mealCategories.map((category) => ({
  category,
  items: plan.items.filter((item) => item.meal_type === category),
  nutrition: plan.totals_by_meal[category],
}));
