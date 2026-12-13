import assert from "node:assert/strict";
import test from "node:test";
import { resolveDailyTargetPresentation } from "./dailyTargetPresentation";
import type { DailyNutritionSummary } from "./mealClient";

const summary = (date: string, status: DailyNutritionSummary["target_status"], snapshotId: number | null, targets: DailyNutritionSummary["targets"]): DailyNutritionSummary => ({
  date, target_status: status, target_snapshot_id: snapshotId,
  consumed: { calories: 520, protein_g: 24, carbohydrates_g: 68, fat_g: 18, fiber_g: null },
  targets, remaining: targets ? { calories: targets.calories - 520, protein_g: targets.protein_g - 24, carbohydrates_g: targets.carbohydrates_g - 68, fat_g: targets.fat_g - 18 } : null,
});

test("presents verified date-specific snapshot targets", () => {
  const targets = { calories: 1900, protein_g: 100, carbohydrates_g: 220, fat_g: 60 };
  assert.deepEqual(resolveDailyTargetPresentation(summary("2026-02-10", "verified", 5, targets), "2026-02-10"), { status: "verified", snapshotId: 5, targets });
});

test("retains but labels legacy targets as unverified", () => {
  const targets = { calories: 1800, protein_g: 90, carbohydrates_g: 210, fat_g: 55 };
  assert.deepEqual(resolveDailyTargetPresentation(summary("2026-02-10", "unverified_legacy", 4, targets), "2026-02-10"), { status: "unverified_legacy", snapshotId: 4, targets });
});

test("unavailable snapshots remain unavailable and do not use current-profile values", () => {
  const dateSummary = summary("2026-02-10", "unavailable", null, null);
  assert.deepEqual(resolveDailyTargetPresentation(dateSummary, "2026-02-10"), { status: "unavailable", snapshotId: null, targets: null });
});

test("changing selected dates never reuses another date summary", () => {
  const oldDateSummary = summary("2026-02-10", "verified", 5, { calories: 1900, protein_g: 100, carbohydrates_g: 220, fat_g: 60 });
  assert.deepEqual(resolveDailyTargetPresentation(oldDateSummary, "2026-02-11"), { status: "unavailable", snapshotId: null, targets: null });
  assert.deepEqual(resolveDailyTargetPresentation(summary("2026-02-11", "verified", 6, { calories: 2000, protein_g: 110, carbohydrates_g: 230, fat_g: 62 }), "2026-02-11").snapshotId, 6);
});

test("uses the server-selected later effective same-day snapshot for that date", () => {
  const laterEffectiveSnapshot = summary("2026-02-10", "verified", 9, { calories: 2050, protein_g: 115, carbohydrates_g: 235, fat_g: 64 });
  assert.equal(resolveDailyTargetPresentation(laterEffectiveSnapshot, "2026-02-10").snapshotId, 9);
  assert.equal(resolveDailyTargetPresentation(laterEffectiveSnapshot, "2026-02-10").targets?.calories, 2050);
});

test("profile changes do not replace targets already resolved for a historical summary", () => {
  const historical = summary("2025-05-10", "verified", 2, { calories: 1750, protein_g: 90, carbohydrates_g: 200, fat_g: 55 });
  const unrelatedCurrentProfileTarget = 2400;
  assert.equal(resolveDailyTargetPresentation(historical, "2025-05-10").targets?.calories, 1750);
  assert.notEqual(resolveDailyTargetPresentation(historical, "2025-05-10").targets?.calories, unrelatedCurrentProfileTarget);
});

test("preserves consumed totals while target availability changes", () => {
  const unavailable = summary("2026-02-10", "unavailable", null, null);
  assert.equal(unavailable.consumed.calories, 520);
  assert.equal(unavailable.consumed.protein_g, 24);
});
