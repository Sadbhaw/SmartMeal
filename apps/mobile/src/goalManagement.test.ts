import assert from "node:assert/strict";
import test from "node:test";
import { historyStatus, goalPanelState, targetMetrics, assignPrimaryGoalAndRefresh } from "./goalManagement";
import type { GoalAssignment } from "./personalizationClient";

const assignment = { id: 1, goal_code: "maintenance", goal_category: "nutrition", assignment_type: "primary", status: "active", effective_start_at: "2026-01-01T00:00:00.000Z", effective_end_at: null, provenance: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" } as GoalAssignment;

test("allows goal assignment without a profile and refetches profile, goals, current target and history", async () => {
  const events: string[] = [];
  const result = await assignPrimaryGoalAndRefresh("maintenance", {
    assignPrimaryGoal: async (goal) => { events.push(`assign:${goal}`); return assignment; },
  }, async () => { events.push("refetch-profile-goals-current-target-history"); });
  assert.equal(result, assignment);
  assert.deepEqual(events, ["assign:maintenance", "refetch-profile-goals-current-target-history"]);
});

test("does not claim refreshed state if the server reports a conflict", async () => {
  let refetched = false;
  await assert.rejects(assignPrimaryGoalAndRefresh("maintenance", {
    assignPrimaryGoal: async () => { throw new Error("409 conflict"); },
  }, async () => { refetched = true; }), /409 conflict/);
  assert.equal(refetched, false);
});

test("goal selection is ready only after a successful load with no save pending", () => {
  assert.equal(goalPanelState(true, false, false), "loading");
  assert.equal(goalPanelState(false, true, false), "failed");
  assert.equal(goalPanelState(false, false, true), "saving");
  assert.equal(goalPanelState(false, false, false), "ready");
});

test("target presentation preserves separate server values and fractional grams", () => {
  assert.deepEqual(targetMetrics({ target_calories: 1800, target_protein_g: 112.25, target_carbohydrates_g: 230, target_fat_g: 60.5 }),
    { calories: "1,800 kcal", protein: "112.25 g", carbohydrates: "230 g", fat: "60.5 g" });
});

test("overview rounds like Meals while details preserve fractional calories and grams", () => {
  const values = { target_calories: 1935.42, target_protein_g: 112.8, target_carbohydrates_g: 250.01, target_fat_g: 53.75 };
  assert.deepEqual(targetMetrics(values, true), { calories: "1,935 kcal", protein: "113 g", carbohydrates: "250 g", fat: "54 g" });
  assert.deepEqual(targetMetrics(values), { calories: "1,935.42 kcal", protein: "112.8 g", carbohydrates: "250.01 g", fat: "53.75 g" });
});

test("history marks current by snapshot ID independently of verification or position", () => {
  assert.equal(historyStatus(9, 9, true), "Current · Unverified legacy target");
  assert.equal(historyStatus(10, 9, false), "Verified target");
  assert.equal(historyStatus(9, undefined, true), "Unverified legacy target");
});
