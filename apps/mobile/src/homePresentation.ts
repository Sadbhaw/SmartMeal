import { formatNutritionNumber } from "./formatNutritionNumber";

/** Keeps the first planned food visible and explicitly counts the rest. */
export const formatPlannedFoodNames = (names: string[]): string => {
  if (names.length <= 1) return names[0] ?? "";
  return `${names[0]} · +${names.length - 1} more`;
};

/** Replaces the server's legacy budget sentence with clearly separated amounts. */
export const formatRecommendationBudgetRationale = (
  rationale: string,
  foodCalories: number,
  remainingCalories: number | null,
): string => {
  if (!rationale.startsWith("Fits remaining budget:") || remainingCalories === null) return rationale;

  const foodAmount = formatNutritionNumber(foodCalories, { maximumFractionDigits: 0 });
  const remainingAmount = formatNutritionNumber(remainingCalories, { maximumFractionDigits: 0 });
  return `Adds ${foodAmount} kcal to your daily plan. You have ${remainingAmount} kcal remaining.`;
};

export const plannedCountLabel = (count: number) => count === 1 ? "food planned" : "foods planned";
