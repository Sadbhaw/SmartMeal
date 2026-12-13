import assert from "node:assert/strict";
import test from "node:test";
import { createPersonalizationClient, getPersonalizationErrorMessage, isUtcDate, type BodyMeasurement, type JsonRequester } from "./personalizationClientCore";
import { ApiRequestError } from "./authenticatedRequest";
import { correctionChainLeaves, latestByObservedAt, serializeUtcDateTime, validateMeasurementValue } from "./measurementPresentation";
import { createMeasurementSubmitGate, submitMeasurementWithReconciliation } from "./measurementSubmission";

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

const measurement = (id: number, observed_at: string, corrects_measurement_id: number | null = null): BodyMeasurement => ({
  id, measurement_type: "weight", value: 70 + id, unit: "kg", observed_at,
  source_code: "profile_api", provenance: {}, corrects_measurement_id, created_at: observed_at,
});

test("measurement client sends UTC filters and strict create/correction payloads", async () => {
  const row = measurement(3, "2026-01-02T00:00:00.000Z", 2);
  const { client, calls } = recorder([{ data: [row] }, { data: row }, { data: row }]);
  assert.deepEqual(await client.listMeasurements({ measurement_type: "weight", from: "2026-01-01", to: "2026-01-31" }), [row]);
  assert.equal(row.corrects_measurement_id, 2);
  await client.createMeasurement({ measurement_type: "weight", value: 73, unit: "kg", observed_at: "2026-01-02T00:00:00.000Z" });
  await client.correctMeasurement(2, { measurement_type: "weight", value: 73, unit: "kg", observed_at: "2026-01-02T00:00:00.000Z" });
  assert.equal(calls[0].path, "/api/profile/measurements?measurement_type=weight&from=2026-01-01&to=2026-01-31");
  assert.equal(calls[2].path, "/api/profile/measurements/2/corrections");
  for (const call of calls.slice(1)) {
    const body = JSON.parse(String(call.init?.body));
    assert.deepEqual(Object.keys(body).sort(), ["measurement_type", "observed_at", "unit", "value"]);
    assert.equal("user_id" in body, false);
    assert.equal("target_calories" in body, false);
  }
});

test("measurement client rejects invalid UTC date filters and malformed correction links", async () => {
  const { client, calls } = recorder([{ data: [measurement(1, "2026-01-01T00:00:00.000Z")] }]);
  await assert.rejects(client.listMeasurements({ from: "2026-02-30" }), /valid UTC date/);
  assert.equal(calls.length, 0);
  const invalid = recorder([{ data: [{ ...measurement(1, "2026-01-01T00:00:00.000Z"), corrects_measurement_id: undefined }] }]).client;
  await assert.rejects(invalid.listMeasurements(), /Invalid measurement response/);
});

test("measurement presentation selects observation time and detects correction leaves", () => {
  const history = [measurement(1, "2026-01-02T00:00:00.000Z"), measurement(2, "2026-01-01T00:00:00.000Z", 1), measurement(3, "2026-01-03T00:00:00.000Z", 2)];
  assert.equal(latestByObservedAt(history, "weight")?.id, 3);
  assert.deepEqual([...correctionChainLeaves(history)], [3]);
  assert.equal(validateMeasurementValue("age", "30.5"), "Age must be a whole number of years.");
  assert.equal(validateMeasurementValue("age", "30"), null);
  assert.equal(serializeUtcDateTime("2024-02-29", "23:59"), "2024-02-29T23:59:00.000Z");
  assert.equal(serializeUtcDateTime("2025-02-29", "12:00"), null);
});

test("measurement submit gate blocks concurrent duplicate submissions", () => {
  const gate = createMeasurementSubmitGate();
  assert.equal(gate.acquire(), true);
  assert.equal(gate.acquire(), false);
  gate.release();
  assert.equal(gate.acquire(), true);
  gate.release();
});

test("unknown measurement outcome refreshes history once without resubmitting", async () => {
  let sends = 0;
  let refreshes = 0;
  const outcome = await submitMeasurementWithReconciliation(
    async () => { sends++; throw new ApiRequestError("Network unavailable", 0, "network_error"); },
    async () => { refreshes++; return false; },
  );
  assert.equal(outcome, "unknown_not_found");
  assert.equal(sends, 1);
  assert.equal(refreshes, 1);
});

test("measurement mutations preserve API error status and structured details", async () => {
  const requester: JsonRequester = { request: async () => { throw new ApiRequestError("Correction is no longer eligible", 409, "correction_conflict", [{ field: "id" }]); } };
  const client = createPersonalizationClient(requester);
  await assert.rejects(client.correctMeasurement(5, { measurement_type: "age", value: 30, unit: "years", observed_at: "2026-01-01T00:00:00.000Z" }), (error: unknown) => error instanceof ApiRequestError && error.status === 409 && error.code === "correction_conflict" && Array.isArray(error.details));
});
