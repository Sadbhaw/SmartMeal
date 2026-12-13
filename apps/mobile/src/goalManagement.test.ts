import assert from "node:assert/strict";
import test from "node:test";
import { assignPrimaryGoalAndRefresh } from "./goalManagement";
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
