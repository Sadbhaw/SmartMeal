import assert from "node:assert/strict";
import test from "node:test";
import { createPersonalizationClient, getPersonalizationErrorMessage, isUtcDate, type JsonRequester } from "./personalizationClientCore";
import { ApiRequestError } from "./authenticatedRequest";

const goal = { id: 7, goal_code: "weight_loss", goal_category: "nutrition", assignment_type: "primary", status: "active", effective_start_at: "2026-01-01T00:00:00.000Z", effective_end_at: null, provenance: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" };
const target = { id: 3, primary_goal_code: "weight_loss", calculation_inputs: {}, calculator_id: "mifflin_st_jeor", calculator_version: "1", bmr: 1400, maintenance_calories: 2000, target_calories: 1800, target_protein_g: 120, target_carbohydrates_g: 200, target_fat_g: 60, effective_at: "2026-01-01T00:00:00.000Z", created_at: "2026-01-01T00:00:00.000Z", reason_code: "goal_change", source_code: "profile_api", legacy_unverified: false, supersedes_snapshot_id: null };
const recorder = (responses: unknown[]) => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const requester: JsonRequester = { request: async <T>(path: string, init?: RequestInit) => { calls.push({ path, init }); return responses.shift() as T; } };
  return { client: createPersonalizationClient(requester), calls };
};

test("parses goal list and sends only approved primary goal assignment fields", async () => {
  const { client, calls } = recorder([{ data: [goal] }, { data: goal }]);
  assert.deepEqual(await client.getGoals(), [goal]);
  assert.equal((await client.assignPrimaryGoal("weight_loss")).id, 7);
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { goal_code: "weight_loss", goal_category: "nutrition", assignment_type: "primary" });
  assert.equal("user_id" in JSON.parse(String(calls[1].init?.body)), false);
  assert.equal("target_calories" in JSON.parse(String(calls[1].init?.body)), false);
});

test("parses current and history targets and preserves availability", async () => {
  const { client, calls } = recorder([{ data: { target, availability: "available" } }, { data: [target] }]);
  assert.deepEqual(await client.getCurrentTarget(), { target, availability: "available" });
  assert.deepEqual(await client.getTargetHistory({ from: "2026-02-01", to: "2026-02-28" }), [target]);
  assert.equal(calls[1].path, "/api/profile/targets/history?from=2026-02-01&to=2026-02-28");
});

test("accepts target availability states only when consistent with a nullable target", async () => {
  const { client } = recorder([{ data: { target: null, availability: "setup_required" } }, { data: { target: { ...target, legacy_unverified: true }, availability: "unverified_legacy" } }]);
  assert.equal((await client.getCurrentTarget()).availability, "setup_required");
  assert.equal((await client.getCurrentTarget()).availability, "unverified_legacy");
});

test("validates calendar dates and rejects invalid/reversed target history ranges", async () => {
  assert.equal(isUtcDate("2024-02-29"), true);
  assert.equal(isUtcDate("2025-02-29"), false);
  const { client, calls } = recorder([]);
  await assert.rejects(client.getTargetHistory({ from: "2025-02-29" }), /valid UTC date/);
  await assert.rejects(client.getTargetHistory({ from: "2026-03-02", to: "2026-03-01" }), /on or before/);
  assert.equal(calls.length, 0);
});

test("maps API status codes distinctly and retains service messages", () => {
  for (const status of [400, 401, 404, 409]) {
    const error = new ApiRequestError(`server ${status}`, status, `code_${status}`);
    assert.match(getPersonalizationErrorMessage(error), new RegExp(`server ${status}|session has expired`));
  }
  assert.match(getPersonalizationErrorMessage(new ApiRequestError("Custom conflict", 409, "conflict")), /Custom conflict/);
});

test("does not accept unsupported runtime goal codes or malformed target dates", async () => {
  const { client } = recorder([{ data: [{ ...goal, goal_code: "secondary_invented" }] }]);
  await assert.rejects(client.getGoals(), /Invalid goal response/);
  const invalidDateClient = recorder([{ data: [{ ...target, effective_at: "2026-02-30T00:00:00.000Z" }] }]).client;
  await assert.rejects(invalidDateClient.getTargetHistory(), /Invalid target response/);
});
