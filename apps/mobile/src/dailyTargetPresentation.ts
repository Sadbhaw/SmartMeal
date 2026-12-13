import type { DailyNutritionSummary } from "./mealClient";

export type DailyTargetStatus = DailyNutritionSummary["target_status"];

export const resolveDailyTargetPresentation = (summary: DailyNutritionSummary | null, selectedDate: string) => {
  if (!summary || summary.date !== selectedDate) return { status: "unavailable" as const, snapshotId: null, targets: null };
  if (summary.target_status === "unavailable") return { status: "unavailable" as const, snapshotId: null, targets: null };
  return { status: summary.target_status, snapshotId: summary.target_snapshot_id, targets: summary.targets };
};
