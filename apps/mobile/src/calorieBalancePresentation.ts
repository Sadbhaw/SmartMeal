import { formatNutritionNumber } from "./formatNutritionNumber";

export type CalorieBalancePresentation =
  | { state: "remaining"; label: "Remaining"; amount: number; unit: "kcal" }
  | { state: "reached"; label: "Target reached"; amount: 0; unit: "kcal remaining" }
  | { state: "over"; label: "Over target"; amount: number; unit: "kcal" }
  | { state: "unavailable"; label: "Target unavailable" | "Remaining unavailable"; amount: null; unit: null };

/** Presents the server-calculated remaining amount without implying a negative allowance. */
export const getCalorieBalancePresentation = (
  remainingCalories: number | null | undefined,
  hasTarget: boolean,
): CalorieBalancePresentation => {
  if (typeof remainingCalories !== "number" || !Number.isFinite(remainingCalories)) {
    return {
      state: "unavailable",
      label: hasTarget ? "Remaining unavailable" : "Target unavailable",
      amount: null,
      unit: null,
    };
  }
  if (remainingCalories < 0) {
    return { state: "over", label: "Over target", amount: Math.abs(remainingCalories), unit: "kcal" };
  }
  if (remainingCalories === 0) {
    return { state: "reached", label: "Target reached", amount: 0, unit: "kcal remaining" };
  }
  return { state: "remaining", label: "Remaining", amount: remainingCalories, unit: "kcal" };
};

export const formatFiberAmount = (value: unknown): string => {
  const formatted = formatNutritionNumber(value, { maximumFractionDigits: 2 });
  return formatted === "—" ? "—" : `${formatted} g`;
};
