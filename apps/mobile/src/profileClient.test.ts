import assert from "node:assert/strict";
import test from "node:test";
import { ApiRequestError } from "./authenticatedRequest";
import { createProfileClient, type NutritionProfile, type ProfileRequester } from "./profileClientCore";

const sample = { user_id: 12, age: 30, gender: "female", height_cm: 165, weight_kg: 62, activity_level: "moderately_active", goal: "maintenance", bmr: 1400, maintenance_calories: 2050, target_calories: 2050, target_protein_g: 100, target_carbohydrates_g: 250, target_fat_g: 65 } as const;

test("returns the existing server profile and treats only 404 as an absent optional profile", async () => {
  let reply: unknown = { data: sample };
  const requester: ProfileRequester = { request: async <T>() => reply as T };
  const client = createProfileClient(requester);
  assert.deepEqual(await client.getProfile(), sample);
  reply = null;
  const absentClient = createProfileClient({ request: async () => { throw new ApiRequestError("Profile not found", 404, "not_found"); } });
  assert.equal(await absentClient.getProfile(), null);
  await assert.rejects(createProfileClient({ request: async () => { throw new ApiRequestError("Unauthorized", 401, "unauthorized"); } }).getProfile(), /Unauthorized/);
  await assert.rejects(createProfileClient({ request: async () => { throw new ApiRequestError("offline", 0, "network_error"); } }).getProfile(), /offline/);
});

test("creates and updates only server-owned input fields without ownership or calculated target fields", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const requester: ProfileRequester = { request: async <T>(path: string, init?: RequestInit) => { calls.push({ path, init }); return { data: sample } as T; } };
  const client = createProfileClient(requester);
  const input: NutritionProfile = { age: 30, gender: "female", height_cm: 165, weight_kg: 62, activity_level: "moderately_active", goal: "maintenance" };
  await client.createProfile(input);
  await client.updateProfile({ weight_kg: 63 });
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), input);
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { weight_kg: 63 });
  for (const call of calls) {
    const body = JSON.parse(String(call.init?.body));
    assert.equal("user_id" in body, false);
    assert.equal("target_calories" in body, false);
  }
});
