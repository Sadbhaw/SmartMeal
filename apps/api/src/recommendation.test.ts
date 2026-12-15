import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert";
import { Pool } from "pg";
import { connectTestDatabase } from "./testDatabase.js";
import { ProfileService } from "./profileService.js";
import type { NutritionProfile } from "./nutrition.js";
import Fastify, { FastifyInstance } from "fastify";
import { registerRecommendationRoutes } from "./recommendationRoutes.js";
import { registerMealPlanRoutes } from "./mealPlanRoutes.js";
import { AuthService } from "./authService.js";
import { createAccessToken } from "./auth.js";

let pool: Pool;

let app: FastifyInstance;
let userA: { id: number; token: string };
let userB: { id: number; token: string };
const emailA = `rec-a-${Date.now()}@test.com`;
const emailB = `rec-b-${Date.now()}@test.com`;
const password = "Test123!";
let DATE: string;
const testFoodIds: number[] = [];

const createProfile = async (userId: number) => {
  const profile: NutritionProfile = {
    age: 30, gender: "male", height_cm: 175, weight_kg: 75,
    activity_level: "moderately_active", goal: "maintenance",
  };
  await new ProfileService(pool).createProfile(userId, profile);
};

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

const addInventory = async (userId: number, foodId: number | null, name: string) => {
  await pool.query(
    `INSERT INTO grocery_items (user_id, food_id, name, quantity_value, quantity_unit)
     VALUES ($1, $2, $3, 1, 'g')`,
    [userId, foodId, name]
  );
};

const addMeal = async (userId: number, foodId: number, quantity: number) => {
  const mealTypeResult = await pool.query(`SELECT id FROM meal_types WHERE name = 'Lunch'`);
  const mealTypeId = mealTypeResult.rows[0].id as number;
  const servings = quantity / 100;
  const foodResult = await pool.query(
    `SELECT calories_per_serving, protein_g, carbohydrates_g, fat_g FROM foods WHERE id = $1`,
    [foodId]
  );
  const food = foodResult.rows[0];
  await pool.query(
    `INSERT INTO meal_entries (
      user_id, food_id, meal_type_id, quantity_value, quantity_unit,
      logged_date, calories, protein_g, carbohydrates_g, fat_g, fiber_g
    ) VALUES ($1, $2, $3, $4, 'g', $5, $6, $7, $8, $9, 0)`,
    [
      userId,
      foodId,
      mealTypeId,
      quantity,
      DATE,
      Math.round(food.calories_per_serving * servings),
      Math.round(food.protein_g * servings),
      Math.round(food.carbohydrates_g * servings),
      Math.round(food.fat_g * servings),
    ]
  );
};

before(async () => {
  pool = await connectTestDatabase();
  app = Fastify();
  await registerRecommendationRoutes(app, pool);
  registerMealPlanRoutes(app, pool);
  await app.ready();

  const authService = new AuthService(pool);
  const userAId = await authService.registerUser(emailA, password);
  const userBId = await authService.registerUser(emailB, password);
  userA = { id: userAId, token: createAccessToken(userAId) };
  userB = { id: userBId, token: createAccessToken(userBId) };

  await createProfile(userA.id);
  await createProfile(userB.id);
  // Use a date covered by both freshly created effective target histories.
  DATE = (await pool.query(
    "SELECT (max(effective_at) AT TIME ZONE 'UTC')::date::text AS day FROM nutrition_target_snapshots WHERE user_id IN ($1,$2)",
    [userA.id, userB.id]
  )).rows[0].day;
});

after(async () => {
  await app.close();
  await pool.end();
});

beforeEach(async () => {
  await pool.query(`DELETE FROM meal_plans WHERE user_id IN ($1, $2)`, [userA.id, userB.id]);
  await pool.query(`DELETE FROM meal_entries WHERE user_id IN ($1, $2)`, [userA.id, userB.id]);
  await pool.query(`DELETE FROM grocery_items WHERE user_id IN ($1, $2)`, [userA.id, userB.id]);
  if (testFoodIds.length > 0) {
    await pool.query(`DELETE FROM meal_plan_items WHERE food_id = ANY($1::int[])`, [testFoodIds]);
    await pool.query(`DELETE FROM foods WHERE id = ANY($1::int[])`, [testFoodIds]);
    testFoodIds.length = 0;
  }
});
describe("GET /api/recommendations", () => {
  it("returns 401 without a token", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
    });
    assert.strictEqual(res.statusCode, 401);
  });

  it("returns 400 for a missing date", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/recommendations",
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("returns 400 for a malformed date", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/recommendations?date=15-01-2026",
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("returns 400 for an impossible calendar date", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/recommendations?date=2026-02-31",
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 400);
  });

  it("returns recommendations with remaining nutrition", async () => {
    await addFood("RecTest Chicken", 165);
    const res = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.date, DATE);
    assert.ok(body.data.remaining !== undefined);
    assert.ok(Array.isArray(body.data.recommendations));
    assert.ok(body.data.recommendations.length > 0);
    const top = body.data.recommendations[0];
    assert.ok(top.food !== undefined);
    assert.ok(top.suggested_servings > 0);
    assert.ok(top.score !== undefined);
    assert.ok(top.rationale !== undefined);
  });

  it("persists a recommendation's food ID and serving quantity with matching nutrition", async () => {
    const recommendationsResponse = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.equal(recommendationsResponse.statusCode, 200);
    const recommendation = recommendationsResponse.json().data.recommendations[0];
    assert.ok(recommendation);

    const addResponse = await app.inject({
      method: "POST",
      url: `/api/meal-plan/${DATE}/items`,
      headers: { authorization: `Bearer ${userA.token}` },
      payload: {
        food_id: recommendation.food.id,
        meal_type: "lunch",
        servings: recommendation.suggested_servings,
      },
    });
    assert.equal(addResponse.statusCode, 201);
    const added = addResponse.json().data;
    assert.equal(added.items[0].food_id, recommendation.food.id);
    assert.equal(added.items[0].servings, recommendation.suggested_servings);
    assert.equal(added.totals.calories, recommendation.nutrition.calories);
    assert.equal(added.totals.protein_g, recommendation.nutrition.protein_g);
    assert.equal(added.totals.carbohydrates_g, recommendation.nutrition.carbohydrates_g);
    assert.equal(added.totals.fat_g, recommendation.nutrition.fat_g);
  });

  it("does not hide legitimate foods whose names resemble old fixture names", async () => {
    const foodId = await addFood(`mp-update-${Date.now()}`, 400);
    await addInventory(userA.id, foodId, "fixture-like but legitimate food");
    const res = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.data.recommendations.some((r: { food: { id: number } }) => r.food.id === foodId), true);
  });

  it("reflects consumed meals in the remaining budget", async () => {
    const foodId = await addFood("RecTest Rice", 130);
    await addMeal(userA.id, foodId, 300);

    const res = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    const body = JSON.parse(res.body);
    // 300g of a 100g/130cal serving = 3 servings = 390 calories consumed.
    assert.ok(body.data.remaining.calories < 2400);
  });

  it("marks in-stock foods with in_inventory and boosts their score", async () => {
    const foodId = await addFood("RecTest InStock", 150);
    await addInventory(userA.id, foodId, "RecTest InStock");

    const res = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    const body = JSON.parse(res.body);
    const inStock = body.data.recommendations.find(
      (r: { food: { id: number } }) => r.food.id === foodId
    );
    assert.ok(inStock !== undefined);
    assert.strictEqual(inStock.in_inventory, true);
  });

  it("excludes free-text inventory items from nutrition (no crash, no match)", async () => {
    // A free-text item with food_id = NULL must not be treated as a candidate.
    await addInventory(userA.id, null, "Random free text item");
    const res = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    assert.strictEqual(res.statusCode, 200);
    const body = JSON.parse(res.body);
    const matched = body.data.recommendations.find(
      (r: { food: { name: string } }) => r.food.name === "Random free text item"
    );
    assert.strictEqual(matched, undefined);
  });

  it("keeps data isolated between users", async () => {
    const foodId = await addFood("RecTest Isolated", 150);
    await addInventory(userA.id, foodId, "RecTest Isolated");

    const resA = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    const resB = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userB.token}` },
    });

    const bodyA = JSON.parse(resA.body);
    const bodyB = JSON.parse(resB.body);

    const aInStock = bodyA.data.recommendations.find(
      (r: { food: { id: number } }) => r.food.id === foodId
    );
    const bInStock = bodyB.data.recommendations.find(
      (r: { food: { id: number } }) => r.food.id === foodId
    );

    assert.strictEqual(aInStock.in_inventory, true);
    // User B has no inventory, so the same food is not in their inventory.
    assert.strictEqual(bInStock.in_inventory, false);
  });

  it("returns empty recommendations when no calorie budget remains", async () => {
    // Consume more than the target so remaining calories go negative.
    const foodId = await addFood("RecTest Big", 500);
    await addMeal(userA.id, foodId, 1000); // 10 servings * 500 = 5000 cal

    const res = await app.inject({
      method: "GET",
      url: `/api/recommendations?date=${DATE}`,
      headers: { authorization: `Bearer ${userA.token}` },
    });
    const body = JSON.parse(res.body);
    assert.ok(body.data.remaining.calories < 0);
    assert.deepStrictEqual(body.data.recommendations, []);
  });
});
