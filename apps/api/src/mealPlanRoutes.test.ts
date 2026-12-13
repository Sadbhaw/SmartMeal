import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert";
import { Pool } from "pg";
import Fastify, { FastifyInstance } from "fastify";
import { registerMealPlanRoutes } from "./mealPlanRoutes.js";
import { AuthService } from "./authService.js";
import { createAccessToken } from "./auth.js";
import { connectTestDatabase } from "./testDatabase.js";

let pool: Pool;

let app: FastifyInstance;
let userA: { id: number; token: string };
let userB: { id: number; token: string };
const emailA = `mp-a-${Date.now()}@test.com`;
const emailB = `mp-b-${Date.now()}@test.com`;
const password = "Test123!";
const DATE = "2026-01-15";
const testFoodIds: number[] = [];

const addFood = async (name: string, calories: number): Promise<number> => {
  const result = await pool.query(
    `INSERT INTO foods (
      category_id, name, serving_size, serving_unit, calories_per_serving,
      protein_g, carbohydrates_g, fat_g, fiber_g
    ) VALUES (1, $1, 100, 'g', $2, 10, 20, 5, 1) RETURNING id`,
    [name, calories]
  );
  const id = result.rows[0].id as number;
  testFoodIds.push(id);
  return id;
};

before(async () => {
  pool = await connectTestDatabase();
  app = Fastify();
  await registerMealPlanRoutes(app, pool);
  await app.ready();

  const authService = new AuthService(pool);
  const userAId = await authService.registerUser(emailA, password);
  const userBId = await authService.registerUser(emailB, password);
  userA = { id: userAId, token: createAccessToken(userAId) };
  userB = { id: userBId, token: createAccessToken(userBId) };
});

after(async () => {
  await app.close();
  if (userA?.id && userB?.id) {
    await pool.query("DELETE FROM meal_plans WHERE user_id = ANY($1::int[])", [[userA.id, userB.id]]);
  }
  if (testFoodIds.length > 0) {
    await pool.query(`DELETE FROM foods WHERE id = ANY($1::int[])`, [testFoodIds]);
  }
  await pool.end();
});

beforeEach(async () => {
  if (userA?.id && userB?.id) {
    await pool.query("DELETE FROM meal_plans WHERE user_id = ANY($1::int[])", [[userA.id, userB.id]]);
  }
  if (testFoodIds.length > 0) {
    await pool.query(`DELETE FROM foods WHERE id = ANY($1::int[])`, [testFoodIds]);
    testFoodIds.length = 0;
  }
});

describe("Meal Plan Routes", () => {
  it("returns 401 when no token is provided", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/meal-plan/${DATE}`,
    });
    assert.strictEqual(res.statusCode, 401);
  });

  it("returns 400 for an invalid date format", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/meal-plan/not-a-date",
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("returns an empty plan for a date with no items", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/meal-plan/${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 200);
    const body = res.json();
    assert.strictEqual(body.status, "success");
    assert.strictEqual(body.data.plan_date, DATE);
    assert.strictEqual(body.data.items.length, 0);
  });

  it("adds a planned item and returns 201", async () => {
    const foodId = await addFood(`mp-add-${Date.now()}`, 300);
    const res = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { food_id: foodId, meal_type: "lunch", servings: 1.5 },
    });
    assert.strictEqual(res.statusCode, 201);
    const body = res.json();
    assert.strictEqual(body.status, "success");
    assert.strictEqual(body.data.items.length, 1);
    assert.strictEqual(body.data.items[0].meal_type, "lunch");
    assert.strictEqual(body.data.totals.calories, 450);
  });

  it("persists four-decimal serving quantities without database rounding", async () => {
    const foodId = await addFood(`mp-add-${Date.now()}`, 300);
    const res = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { food_id: foodId, meal_type: "lunch", servings: 0.3333 },
    });
    assert.strictEqual(res.statusCode, 201);
    const body = res.json();
    assert.strictEqual(body.data.items[0].servings, 0.3333);
    assert.strictEqual(body.data.totals.calories, 99.99);
  });

  it("allows the same food to be planned as two distinct meal items", async () => {
    const foodId = await addFood(`mp-add-${Date.now()}`, 300);
    const headers = { authorization: `Bearer ${userA.token}` };
    const first = await app.inject({
      method: "POST", url: `/api/meal-plan/${DATE}/items`, headers,
      payload: { food_id: foodId, meal_type: "lunch", servings: 1 },
    });
    const second = await app.inject({
      method: "POST", url: `/api/meal-plan/${DATE}/items`, headers,
      payload: { food_id: foodId, meal_type: "lunch", servings: 0.5 },
    });
    assert.equal(first.statusCode, 201);
    assert.equal(second.statusCode, 201);
    assert.equal(second.json().data.items.length, 2);
    assert.equal(second.json().data.totals.calories, 450);
  });

  it("rejects serving quantities with more than four decimal places", async () => {
    const foodId = await addFood(`mp-add-${Date.now()}`, 300);
    const res = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { food_id: foodId, meal_type: "lunch", servings: 0.33333 },
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("returns 400 when the add body is invalid", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { food_id: 1, meal_type: "brunch", servings: 1 },
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("returns 400 for a null add body", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}`, "content-type": "application/json" },
      payload: "null",
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("returns 404 when adding a non-existent food", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { food_id: 999999999, meal_type: "lunch", servings: 1 },
    });
    assert.strictEqual(res.statusCode, 404);
  });
  it("updates a planned item", async () => {
    const foodId = await addFood(`mp-update-${Date.now()}`, 400);
    const addRes = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { food_id: foodId, meal_type: "breakfast", servings: 1 },
    });
    const itemId = addRes.json().data.items[0].id;

    const res = await app.inject({
      method: "PUT",
      url: `/api/meal-plan/${DATE}/items/${itemId}`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { meal_type: "dinner", servings: 2 },
    });
    assert.strictEqual(res.statusCode, 200);
    const body = res.json();
    assert.strictEqual(body.status, "success");
    const updated = body.data.items.find((i: { id: number }) => i.id === itemId);
    assert.strictEqual(updated.meal_type, "dinner");
    assert.strictEqual(updated.servings, 2);
    assert.strictEqual(body.data.totals.calories, 800);
  });

  it("returns 400 when the update body is empty", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/api/meal-plan/${DATE}/items/1`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: {},
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("returns 404 when updating a non-existent item", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/api/meal-plan/${DATE}/items/999999999`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { servings: 2 },
    });
    assert.strictEqual(res.statusCode, 404);
  });

  it("rejects item IDs with non-numeric suffixes", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/api/meal-plan/${DATE}/items/1x`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { servings: 2 },
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("removes a planned item", async () => {
    const foodId = await addFood(`mp-remove-${Date.now()}`, 250);
    const addRes = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { food_id: foodId, meal_type: "snack", servings: 1 },
    });
    const itemId = addRes.json().data.items[0].id;

    const res = await app.inject({
      method: "DELETE",
      url: `/api/meal-plan/${DATE}/items/${itemId}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 200);
    const body = res.json();
    assert.strictEqual(body.status, "success");
    assert.strictEqual(
      body.data.items.some((i: { id: number }) => i.id === itemId),
      false
    );
    assert.deepStrictEqual(body.data.totals, {
      calories: 0,
      protein_g: 0,
      carbohydrates_g: 0,
      fat_g: 0,
      fiber_g: 0,
    });
  });

  it("returns 404 when removing a non-existent item", async () => {
    const res = await app.inject({
      method: "DELETE",
      url: `/api/meal-plan/${DATE}/items/999999999`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 404);
  });

  it("rejects malformed item IDs on delete", async () => {
    const res = await app.inject({
      method: "DELETE",
      url: `/api/meal-plan/${DATE}/items/1x`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("does not expose another user's plan (cross-user isolation)", async () => {
    const foodId = await addFood(`mp-cross-${Date.now()}`, 350);
    await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: { food_id: foodId, meal_type: "lunch", servings: 1 },
    });

    const res = await app.inject({
      method: "GET",
      url: `/api/meal-plan/${DATE}`,
      headers: { authorization: `Bearer ${userB.token}` },
    });
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.json().data.items.length, 0);
  });
});
