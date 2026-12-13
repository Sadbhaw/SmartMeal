import assert from "node:assert/strict";
import test from "node:test";
import { ApiRequestError } from "./authenticatedRequest";
import { createFoodSearchClient, type FoodSearchRequester } from "./foodSearchClientCore";

const food = { id: 12, category_id: 3, category_name: "Vegetables", name: "Green Peas", description: null, serving_size: 100, serving_unit: "g", calories_per_serving: 81, protein_g: 5, carbohydrates_g: 14, fat_g: 0.4, fiber_g: 5 };

test("food catalog search preserves query parameters and response shape through the shared requester", async () => {
  const calls: string[] = [];
  const requester: FoodSearchRequester = { request: async <T>(path: string) => { calls.push(path); return { status: "success", data: [food], pagination: { limit: 20, offset: 0, total: 1, hasMore: false } } as T; } };
  const client = createFoodSearchClient(requester);
  assert.deepEqual(await client.searchFoods("peas & corn", 3, 20, 0), { foods: [food], pagination: { limit: 20, offset: 0, total: 1, hasMore: false } });
  assert.equal(calls[0], "/api/foods?q=peas+%26+corn&category=3&limit=20&offset=0");
});

test("food by ID resolves display names using the shared requester", async () => {
  const calls: string[] = [];
  const requester: FoodSearchRequester = { request: async <T>(path: string) => { calls.push(path); return { status: "success", data: food } as T; } };
  assert.deepEqual(await createFoodSearchClient(requester).getFoodById(12), food);
  assert.deepEqual(calls, ["/api/foods/12"]);
});

test("food catalog search validates response envelopes and preserves API errors", async () => {
  const malformed: FoodSearchRequester = { request: async <T>() => ({ data: "not-an-array" }) as T };
  await assert.rejects(createFoodSearchClient(malformed).searchFoods("peas"), /Invalid food search response/);
  const expected = new ApiRequestError("Session expired", 401, "unauthorized");
  const failed: FoodSearchRequester = { request: async () => { throw expected; } };
  await assert.rejects(createFoodSearchClient(failed).getFoodById(12), (error: unknown) => error === expected && error instanceof ApiRequestError && error.status === 401);
});
