import { test } from "node:test";
import * as assert from "node:assert/strict";
import { getMealSectionCalories, MEAL_SECTION_NAMES } from "./mealSectionPresentation";

test("keeps the diary's four meal sections in a consistent order", () => {
  assert.deepEqual(MEAL_SECTION_NAMES, ["Breakfast", "Lunch", "Dinner", "Snacks"]);
});

test("meal calorie totals sum all entries and empty sections total zero", () => {
  assert.equal(getMealSectionCalories([{ calories: 125 }, { calories: 210.5 }, { calories: 64 }]), 399.5);
  assert.equal(getMealSectionCalories([]), 0);
});
