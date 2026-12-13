import { test } from "node:test";
import * as assert from "node:assert/strict";
import { formatLoggedAmount, mealMetricColumns, getMealSectionCalories, MEAL_SECTION_NAMES } from "./mealSectionPresentation";

test("keeps the diary's four meal sections in a consistent order", () => {
  assert.deepEqual(MEAL_SECTION_NAMES, ["Breakfast", "Lunch", "Dinner", "Snacks"]);
});

test("meal calorie totals sum all entries and empty sections total zero", () => {
  assert.equal(getMealSectionCalories([{ calories: 125 }, { calories: 210.5 }, { calories: 64 }]), 399.5);
  assert.equal(getMealSectionCalories([]), 0);
});

test("meal metrics switch together from four to two columns for narrow or scaled layouts", () => {
  assert.equal(mealMetricColumns(320, 1), 4);
  assert.equal(mealMetricColumns(280, 1), 2);
  assert.equal(mealMetricColumns(320, 1.4), 2);
  assert.equal(mealMetricColumns(480, 1.4), 4);
});

test("logged quantities retain precision independently of rounded nutrition metrics", () => {
  assert.equal(formatLoggedAmount(0.125), "0.125");
  assert.equal(formatLoggedAmount(125.5), "125.5");
  assert.equal(formatLoggedAmount(100), "100");
});
