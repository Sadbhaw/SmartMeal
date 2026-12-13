import { test } from "node:test";
import * as assert from "node:assert/strict";
import { formatFiberAmount, getCalorieBalancePresentation } from "./calorieBalancePresentation";
import { formatNutritionNumber } from "./formatNutritionNumber";

test("presents a normal remaining allowance accurately", () => {
  assert.deepEqual(getCalorieBalancePresentation(425, true), {
    state: "remaining", label: "Remaining", amount: 425, unit: "kcal",
  });
});

test("communicates an exactly reached target without a negative allowance", () => {
  assert.deepEqual(getCalorieBalancePresentation(0, true), {
    state: "reached", label: "Target reached", amount: 0, unit: "kcal remaining",
  });
});

test("presents the absolute over-target amount without showing a negative remaining value", () => {
  assert.deepEqual(getCalorieBalancePresentation(-175, true), {
    state: "over", label: "Over target", amount: 175, unit: "kcal",
  });
});

test("keeps missing targets and invalid remaining values unavailable", () => {
  assert.deepEqual(getCalorieBalancePresentation(null, false), {
    state: "unavailable", label: "Target unavailable", amount: null, unit: null,
  });
  assert.equal(getCalorieBalancePresentation(Number.NaN, true).label, "Remaining unavailable");
});

test("formats zero and positive fiber while keeping missing fiber unavailable", () => {
  assert.equal(formatFiberAmount(0), "0 g");
  assert.equal(formatFiberAmount(3.4), "3.4 g");
  assert.equal(formatFiberAmount(null), "—");
  assert.equal(formatFiberAmount(undefined), "—");
});

test("keeps zero calorie consumption distinct from missing nutrition data", () => {
  assert.equal(formatNutritionNumber(0, { maximumFractionDigits: 0 }), "0");
  assert.equal(formatNutritionNumber(null), "—");
});
