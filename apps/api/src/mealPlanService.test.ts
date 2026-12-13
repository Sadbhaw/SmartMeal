import { test, before, after } from "node:test";
import * as assert from "node:assert";
import { Pool } from "pg";
import { AuthService } from "./authService.js";
import { MealPlanService } from "./mealPlanService.js";
import { connectTestDatabase, runTestMigrations } from "./testDatabase.js";

let pool: Pool;
let authService: AuthService;
let mealPlanService: MealPlanService;

let user1Id: number;
let user2Id: number;
let brownBreadId: number;
let planDate: string;
const runId = `${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
const user1Email = `mealplantest_user1_${runId}@example.com`;
const user2Email = `mealplantest_user2_${runId}@example.com`;

before(async () => {
  pool = await connectTestDatabase();

  await runTestMigrations(pool);

  authService = new AuthService(pool);
  mealPlanService = new MealPlanService(pool);

  // Create test users
  user1Id = await authService.registerUser(
    user1Email,
    "Password123!"
  );
  user2Id = await authService.registerUser(
    user2Email,
    "Password123!"
  );

  // Get Brown Bread food ID (seeded in migration 003)
  const foodResult = await pool.query(
    "SELECT id FROM foods WHERE name = 'Brown Bread'"
  );
  assert.ok(
    foodResult.rows.length > 0,
    "Brown Bread should exist in food database"
  );
  brownBreadId = foodResult.rows[0].id;

  planDate = "2099-01-15";
});

after(async () => {
  if (pool) {
    await pool.end();
  }
});

// 1. Empty plan (no DB insert)
test("MealPlan - Empty plan returns zero totals without inserting", async (t) => {
  const plan = await mealPlanService.getPlanByDate(user1Id, planDate);

  assert.strictEqual(plan.id, null, "No plan row should be created");
  assert.strictEqual(plan.user_id, user1Id);
  assert.strictEqual(plan.plan_date, planDate);
  assert.deepStrictEqual(plan.items, []);
  assert.deepStrictEqual(plan.totals, {
    calories: 0,
    protein_g: 0,
    carbohydrates_g: 0,
    fat_g: 0,
    fiber_g: 0,
  });
  assert.deepStrictEqual(plan.totals_by_meal, {
    breakfast: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0 },
    lunch: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0 },
    dinner: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0 },
    snack: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0 },
  });

  // Confirm no plan row was persisted
  const check = await pool.query(
    "SELECT COUNT(*)::int AS c FROM meal_plans WHERE user_id = $1 AND plan_date = $2",
    [user1Id, planDate]
  );
  assert.strictEqual(check.rows[0].c, 0, "No plan row should be persisted");
});

// 2. Add planned food (valid)
test("MealPlan - Add planned food creates plan and item", async (t) => {
  const plan = await mealPlanService.addPlannedFood(
    user1Id,
    planDate,
    brownBreadId,
    "breakfast",
    2
  );

  assert.ok(plan.id !== null, "Plan should be created");
  assert.strictEqual(plan.user_id, user1Id);
  assert.strictEqual(plan.plan_date, planDate);
  assert.strictEqual(plan.items.length, 1);
  assert.strictEqual(plan.items[0].food_id, brownBreadId);
  assert.strictEqual(plan.items[0].meal_type, "breakfast");
  assert.strictEqual(Number(plan.items[0].servings), 2);
  // Brown Bread per serving: 75 kcal, 2.5g protein, 14g carbs, 0.8g fat, 2g fiber
  assert.strictEqual(plan.totals.calories, 150);
  assert.strictEqual(plan.totals.protein_g, 5);
  assert.strictEqual(plan.totals.carbohydrates_g, 28);
  assert.strictEqual(plan.totals.fat_g, 1.6);
  assert.strictEqual(plan.totals.fiber_g, 4);
  assert.deepStrictEqual(plan.totals_by_meal.breakfast, {
    calories: 150, protein_g: 5, carbohydrates_g: 28, fat_g: 1.6, fiber_g: 4,
  });
  assert.deepStrictEqual(plan.totals_by_meal.lunch, {
    calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0,
  });
});

// 3. Add planned food (invalid food)
test("MealPlan - Add planned food rejects invalid food", async (t) => {
  await assert.rejects(
    async () => {
      await mealPlanService.addPlannedFood(
        user1Id,
        planDate,
        999999,
        "lunch",
        1
      );
    },
    /Food not found/i
  );
});

// 4. Add planned food (invalid meal type)
test("MealPlan - Add planned food rejects invalid meal type", async (t) => {
  await assert.rejects(
    async () => {
      await mealPlanService.addPlannedFood(
        user1Id,
        planDate,
        brownBreadId,
        "brunch",
        1
      );
    },
    /Invalid meal type/i
  );
});

// 5. Add planned food (invalid servings)
test("MealPlan - Add planned food rejects invalid servings", async (t) => {
  await assert.rejects(
    async () => {
      await mealPlanService.addPlannedFood(
        user1Id,
        planDate,
        brownBreadId,
        "lunch",
        0
      );
    },
    /Servings must be positive with at most four decimal places/i
  );
});

// 6. Update planned food (valid)
test("MealPlan - Update planned food", async (t) => {
  const added = await mealPlanService.addPlannedFood(
    user1Id,
    planDate,
    brownBreadId,
    "lunch",
    1
  );
  const itemId = added.items.find((i) => i.meal_type === "lunch")!.id;

  const plan = await mealPlanService.updatePlannedFood(
    user1Id,
    planDate,
    itemId,
    { servings: 3 }
  );

  const item = plan.items.find((i) => i.id === itemId)!;
  assert.strictEqual(Number(item.servings), 3);
  assert.strictEqual(item.meal_type, "lunch");
  assert.deepStrictEqual(plan.totals_by_meal.lunch, {
    calories: 225, protein_g: 7.5, carbohydrates_g: 42, fat_g: 2.4, fiber_g: 6,
  });
});

// 7. Update planned food (not found)
test("MealPlan - Update planned food rejects unknown item", async (t) => {
  await assert.rejects(
    async () => {
      await mealPlanService.updatePlannedFood(
        user1Id,
        planDate,
        999999,
        { servings: 1 }
      );
    },
    /Meal plan item not found/i
  );
});

// 8. Update planned food (cross-user rejection)
test("MealPlan - Update planned food rejects cross-user access", async (t) => {
  const added = await mealPlanService.addPlannedFood(
    user1Id,
    planDate,
    brownBreadId,
    "dinner",
    1
  );
  const itemId = added.items.find((i) => i.meal_type === "dinner")!.id;

  await assert.rejects(
    async () => {
      await mealPlanService.updatePlannedFood(
        user2Id,
        planDate,
        itemId,
        { servings: 2 }
      );
    },
    /Meal plan item not found/i
  );
});

// 9. Remove planned food (valid)
test("MealPlan - Remove planned food", async (t) => {
  const added = await mealPlanService.addPlannedFood(
    user1Id,
    planDate,
    brownBreadId,
    "snack",
    1
  );
  const itemId = added.items.find((i) => i.meal_type === "snack")!.id;

  const plan = await mealPlanService.removePlannedFood(
    user1Id,
    planDate,
    itemId
  );
  assert.strictEqual(
    plan.items.find((i) => i.id === itemId),
    undefined,
    "Removed item should no longer be present"
  );
  assert.deepStrictEqual(plan.totals_by_meal.snack, {
    calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0,
  });
});

// 10. Remove planned food (not found)
test("MealPlan - Remove planned food rejects unknown item", async (t) => {
  await assert.rejects(
    async () => {
      await mealPlanService.removePlannedFood(user1Id, planDate, 999999);
    },
    /Meal plan item not found/i
  );
});

// 11. Remove planned food (cross-user rejection)
test("MealPlan - Remove planned food rejects cross-user access", async (t) => {
  const added = await mealPlanService.addPlannedFood(
    user1Id,
    planDate,
    brownBreadId,
    "snack",
    1
  );
  const itemId = added.items.find((i) => i.meal_type === "snack")!.id;

  await assert.rejects(
    async () => {
      await mealPlanService.removePlannedFood(user2Id, planDate, itemId);
    },
    /Meal plan item not found/i
  );
});

// 12. Transaction rollback on error
test("MealPlan - Add planned food rolls back on failure", async (t) => {
  const beforeCount = await pool.query(
    "SELECT COUNT(*)::int AS c FROM meal_plan_items WHERE plan_id IN (SELECT id FROM meal_plans WHERE user_id = $1)",
    [user1Id]
  );

  // Invalid food should roll back the whole transaction (no partial plan row)
  await assert.rejects(
    async () => {
      await mealPlanService.addPlannedFood(
        user1Id,
        planDate,
        999999,
        "lunch",
        1
      );
    },
    /Food not found/i
  );

  const afterCount = await pool.query(
    "SELECT COUNT(*)::int AS c FROM meal_plan_items WHERE plan_id IN (SELECT id FROM meal_plans WHERE user_id = $1)",
    [user1Id]
  );
  assert.strictEqual(
    afterCount.rows[0].c,
    beforeCount.rows[0].c,
    "No item should be persisted after a failed add"
  );
});
