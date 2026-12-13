import { formatNutritionNumber } from "./formatNutritionNumber";
import type { NutritionTargetSnapshot } from "./personalizationClient";
import type { GoalAssignment, PrimaryGoalCode } from "./personalizationClient";

export interface GoalManagementClient {
  assignPrimaryGoal(goal: PrimaryGoalCode): Promise<GoalAssignment>;
}

export const assignPrimaryGoalAndRefresh = async (
  goal: PrimaryGoalCode,
  client: GoalManagementClient,
  refresh: () => Promise<void>,
): Promise<GoalAssignment> => {
  const assignment = await client.assignPrimaryGoal(goal);
  await refresh();
  return assignment;
};

export const goalPanelState = (loading: boolean, failed: boolean, saving: boolean) =>
  loading ? "loading" : failed ? "failed" : saving ? "saving" : "ready";

const detailNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20 });

export function targetMetrics(target: Pick<NutritionTargetSnapshot,
  "target_calories" | "target_protein_g" | "target_carbohydrates_g" | "target_fat_g">, overview = false) {
  const format = overview ? formatNutritionNumber : detailNumber.format;
  const grams = (value: number) => format(value) + " g";
  return {
    calories: format(target.target_calories) + " kcal",
    protein: grams(target.target_protein_g),
    carbohydrates: grams(target.target_carbohydrates_g),
    fat: grams(target.target_fat_g),
  };
}

export function historyStatus(id: number, currentId: number | undefined, legacy: boolean) {
  return (id === currentId ? "Current · " : "") + (legacy ? "Unverified legacy target" : "Verified target");
}
