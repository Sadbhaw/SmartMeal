import assert from "node:assert/strict";
import test from "node:test";
import { ApiRequestError } from "./authenticatedRequest";
import { createPersonalizationClient, type CatalogFoodPreferenceRequest, type JsonRequester } from "./personalizationClientCore";
import { createFoodPreferenceMutationGate } from "./foodPreferenceMutation";

const created = "2026-04-01T10:00:00.000Z";
const preference = (overrides: Record<string, unknown> = {}) => ({ id: 7, preference_type: "food_like", food_id: 22, created_at: created, updated_at: created, ...overrides });
const recorder = (responses: unknown[]) => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const requester: JsonRequester = { request: async <T>(path: string, init?: RequestInit) => { calls.push({ path, init }); return responses.shift() as T; } };
  return { client: createPersonalizationClient(requester), calls };
};

test("lists catalog likes and dislikes through the authenticated requester", async () => {
  const rows = [preference(), preference({ id: 8, preference_type: "food_dislike", food_id: 25 }), { id: 9, preference_type: "dietary_choice", preference_code: "vegetarian", created_at: created, updated_at: created }];
  const { client, calls } = recorder([{ data: rows }]);
  assert.deepEqual(await client.getFoodPreferences(), rows);
  assert.deepEqual(calls, [{ path: "/api/profile/preferences", init: undefined }]);
});

test("posts only catalog-linked like and dislike fields and deletes by preference ID", async () => {
  const like = preference();
  const dislike = preference({ id: 8, preference_type: "food_dislike", food_id: 25 });
  const { client, calls } = recorder([{ data: like }, { data: dislike }, { status: "success" }]);
  const extraClientFields = { preference_type: "food_like", food_id: 22, user_id: 99, target_calories: 700 } as CatalogFoodPreferenceRequest;
  assert.deepEqual(await client.addCatalogFoodPreference(extraClientFields), like);
  assert.deepEqual(await client.addCatalogFoodPreference({ preference_type: "food_dislike", food_id: 25 }), dislike);
  await client.deleteFoodPreference(8);
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { preference_type: "food_like", food_id: 22 });
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { preference_type: "food_dislike", food_id: 25 });
  for (const call of calls.slice(0, 2)) {
    const body = JSON.parse(String(call.init?.body));
    assert.equal("user_id" in body, false);
    assert.equal("target_calories" in body, false);
  }
  assert.equal(calls[2]?.path, "/api/profile/preferences/8");
  assert.equal(calls[2]?.init?.method, "DELETE");
});

test("rejects malformed preference responses at the client boundary", async () => {
  const malformed = [
    { data: [{ ...preference(), preference_type: "allergy" }] },
    { data: [{ ...preference(), food_id: undefined }] },
    { data: [{ ...preference(), display_value: "tofu" }] },
    { data: [preference({ id: 0 })] },
  ];
  for (const response of malformed) await assert.rejects(recorder([response]).client.getFoodPreferences(), /Invalid .*preference response/);
  await assert.rejects(recorder([{ data: [preference({ updated_at: "not-a-date" })] }]).client.getFoodPreferences(), /Invalid food preference response/);
});

test("preference API errors retain status, code, and structured details", async () => {
  const expected = new ApiRequestError("Preference conflict", 409, "conflict", [{ field: "food_id" }]);
  const requester: JsonRequester = { request: async () => { throw expected; } };
  await assert.rejects(createPersonalizationClient(requester).addCatalogFoodPreference({ preference_type: "food_like", food_id: 4 }),
    (error: unknown) => {
      if (!(error instanceof ApiRequestError)) return false;
      return error === expected && error.status === 409 && error.code === "conflict" && Array.isArray(error.details);
    });
});

test("mutation gate prevents overlapping duplicate add/remove submissions", () => {
  const gate = createFoodPreferenceMutationGate();
  assert.equal(gate.acquire(), true);
  assert.equal(gate.acquire(), false);
  gate.release();
  assert.equal(gate.acquire(), true);
  gate.release();
});
