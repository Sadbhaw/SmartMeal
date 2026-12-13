import assert from "node:assert/strict";
import { test } from "node:test";
import type { MealPlanItem } from "./mealPlanService.js";
import { extractFoodRequirements } from "./shoppingRequirements.js";
import { ShoppingRequirementsService } from "./shoppingRequirementsService.js";

const item = (overrides: Partial<MealPlanItem> = {}): MealPlanItem => ({
  id: 1,
  food_id: 10,
  meal_type: "lunch",
  servings: 1,
  food_name: "Chicken",
  food_serving_size: 100,
  food_serving_unit: "g",
  calories_per_serving: 100,
  protein_g: 10,
  carbohydrates_g: 10,
  fat_g: 1,
  fiber_g: null,
  created_at: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

test("returns no requirements for an empty meal plan", () => {
  assert.deepEqual(extractFoodRequirements([]), []);
});

test("extracts one food requirement from the Stage 7 serving fields", () => {
  assert.deepEqual(extractFoodRequirements([item()]), [
    { food_id: 10, food_name: "Chicken", required_quantity: 100, unit: "g" },
  ]);
});

test("aggregates repeated foods across meal categories without intermediate rounding", () => {
  const rows = extractFoodRequirements([
    item({ servings: 1.2345, meal_type: "lunch" }),
    item({ id: 2, servings: 2, meal_type: "dinner" }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].required_quantity, 323.45);
});

test("keeps distinct food IDs separate even when names match", () => {
  const rows = extractFoodRequirements([
    item({ food_id: 10, food_name: "Beans" }),
    item({ id: 2, food_id: 11, food_name: "Beans" }),
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.food_id), [10, 11]);
});

test("keeps incompatible units as separate requirements and canonicalizes aliases", () => {
  const rows = extractFoodRequirements([
    item({ food_serving_unit: "grams" }),
    item({ id: 2, food_serving_unit: "ml" }),
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.unit), ["g", "ml"]);
});

test("rejects invalid or missing source data", () => {
  assert.throws(() => extractFoodRequirements([item({ food_id: 0 })]), /food ID/);
  assert.throws(() => extractFoodRequirements([item({ food_name: " " })]), /food name/);
  assert.throws(() => extractFoodRequirements([item({ servings: 0 })]), /servings/);
  assert.throws(() => extractFoodRequirements([item({ food_serving_size: 0 })]), /serving size/);
  assert.throws(() => extractFoodRequirements([item({ servings: 0.00001 })]), /precision/);
});

test("service scopes requirement loading to the requested user and date", async () => {
  const calls: Array<[number, string]> = [];
  const service = new ShoppingRequirementsService({
    async getPlanByDate(userId: number, date: string) {
      calls.push([userId, date]);
      return { user_id: userId, plan_date: date, items: [item()], id: 1, totals: {
        calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0,
      }, totals_by_meal: {
        breakfast: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0 },
        lunch: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0 },
        dinner: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0 },
        snack: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0, fiber_g: 0 },
      } };
    },
  });
  const result = await service.getRequirements(42, "2026-11-03");
  assert.deepEqual(calls, [[42, "2026-11-03"]]);
  assert.equal(result.user_id, 42);
  assert.equal(result.requirements[0].food_id, 10);
});
