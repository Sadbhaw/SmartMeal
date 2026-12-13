import { test } from "node:test";
import * as assert from "node:assert";
import {
  calculatePlannedNutrition,
  type PlannedFoodItem,
} from "./mealPlanNutrition.js";

/** Build a planned food item with sensible defaults, overridable per test. */
const item = (overrides: Partial<PlannedFoodItem> = {}): PlannedFoodItem => ({
  calories_per_serving: 100,
  protein_g: 10,
  carbohydrates_g: 20,
  fat_g: 5,
  fiber_g: 3,
  servings: 1,
  ...overrides,
});

test("returns zero totals for an empty plan", () => {
  const totals = calculatePlannedNutrition([]);
  assert.deepStrictEqual(totals, {
    calories: 0,
    protein_g: 0,
    carbohydrates_g: 0,
    fat_g: 0,
    fiber_g: 0,
  });
});

test("calculates totals for a single planned food", () => {
  const totals = calculatePlannedNutrition([
    item({
      calories_per_serving: 200,
      protein_g: 20,
      carbohydrates_g: 30,
      fat_g: 8,
      fiber_g: 4,
      servings: 1,
    }),
  ]);
  assert.strictEqual(totals.calories, 200);
  assert.strictEqual(totals.protein_g, 20);
  assert.strictEqual(totals.carbohydrates_g, 30);
  assert.strictEqual(totals.fat_g, 8);
  assert.strictEqual(totals.fiber_g, 4);
});

test("sums totals across multiple planned foods", () => {
  const totals = calculatePlannedNutrition([
    item({
      calories_per_serving: 200,
      protein_g: 20,
      carbohydrates_g: 30,
      fat_g: 8,
      fiber_g: 4,
      servings: 1,
    }),
    item({
      calories_per_serving: 150,
      protein_g: 5,
      carbohydrates_g: 40,
      fat_g: 3,
      fiber_g: 2,
      servings: 2,
    }),
  ]);
  // Item 1: 200 cal, 20p, 30c, 8f, 4fiber
  // Item 2: 150*2=300 cal, 5*2=10p, 40*2=80c, 3*2=6f, 2*2=4fiber
  assert.strictEqual(totals.calories, 500);
  assert.strictEqual(totals.protein_g, 30);
  assert.strictEqual(totals.carbohydrates_g, 110);
  assert.strictEqual(totals.fat_g, 14);
  assert.strictEqual(totals.fiber_g, 8);
});

test("supports fractional servings", () => {
  const totals = calculatePlannedNutrition([
    item({
      calories_per_serving: 200,
      protein_g: 20,
      carbohydrates_g: 30,
      fat_g: 8,
      fiber_g: 4,
      servings: 1.5,
    }),
  ]);
  assert.strictEqual(totals.calories, 300);
  assert.strictEqual(totals.protein_g, 30);
  assert.strictEqual(totals.carbohydrates_g, 45);
  assert.strictEqual(totals.fat_g, 12);
  assert.strictEqual(totals.fiber_g, 6);
});

test("handles different serving quantities per item", () => {
  const totals = calculatePlannedNutrition([
    item({ calories_per_serving: 100, protein_g: 10, servings: 0.5 }),
    item({ calories_per_serving: 100, protein_g: 10, servings: 3 }),
  ]);
  // 100*0.5 = 50 cal, 10*0.5 = 5p ; 100*3 = 300 cal, 10*3 = 30p
  assert.strictEqual(totals.calories, 350);
  assert.strictEqual(totals.protein_g, 35);
});

test("treats null fiber as 0 in the combined total", () => {
  const totals = calculatePlannedNutrition([
    item({ fiber_g: null, servings: 2 }),
    item({ fiber_g: 5, servings: 1 }),
  ]);
  // null fiber contributes 0; the 5g item contributes 5.
  assert.strictEqual(totals.fiber_g, 5);
});

test("returns 0 fiber when every item has null fiber", () => {
  const totals = calculatePlannedNutrition([
    item({ fiber_g: null, servings: 2 }),
    item({ fiber_g: null, servings: 1 }),
  ]);
  assert.strictEqual(totals.fiber_g, 0);
});

test("rounds the final per-food total without intermediate rounding", () => {
  // 33.333 * 3 = 99.999 and is rounded only after accumulation.
  const totals = calculatePlannedNutrition([
    item({ calories_per_serving: 33.333, servings: 3 }),
  ]);
  assert.strictEqual(totals.calories, 100);
});

test("does not round each fractional food contribution before summing", () => {
  const totals = calculatePlannedNutrition([
    item({ calories_per_serving: 0.01, servings: 0.5 }),
    item({ calories_per_serving: 0.01, servings: 0.5 }),
  ]);
  assert.strictEqual(totals.calories, 0.01);
});

test("rounds the final summed total to 2 decimals", () => {
  // Two items whose rounded per-item values sum to a value with more than
  // 2 decimals of floating-point noise; the final total is rounded to 2.
  const totals = calculatePlannedNutrition([
    item({ calories_per_serving: 0.1, servings: 1 }),
    item({ calories_per_serving: 0.2, servings: 1 }),
  ]);
  assert.strictEqual(totals.calories, 0.3);
});

test("is deterministic across repeated calls", () => {
  const items = [
    item({ calories_per_serving: 123.45, protein_g: 12.3, servings: 1.5 }),
    item({ calories_per_serving: 67.89, fiber_g: null, servings: 2.5 }),
  ];
  const a = calculatePlannedNutrition(items);
  const b = calculatePlannedNutrition(items);
  assert.deepStrictEqual(a, b);
});
