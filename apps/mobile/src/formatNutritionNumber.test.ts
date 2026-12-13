import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatNutritionNumber } from "./formatNutritionNumber";

describe("formatNutritionNumber", () => {
  it("preserves integer values without a decimal suffix", () => {
    assert.equal(formatNutritionNumber(0), "0");
    assert.equal(formatNutritionNumber(125), "125");
  });

  it("rounds nutrition values to whole numbers and groups thousands", () => {
    assert.equal(formatNutritionNumber(2317.8), "2,318");
    assert.equal(formatNutritionNumber("120.42"), "120");
    assert.equal(formatNutritionNumber("12.50"), "13");
  });

  it("preserves useful precision below one and for explicit quantities", () => {
    assert.equal(formatNutritionNumber(0.42), "0.42");
    assert.equal(formatNutritionNumber(0.42, { maximumFractionDigits: 0 }), "0");
    assert.equal(formatNutritionNumber(1.25, { maximumFractionDigits: 2 }), "1.25");
    assert.equal(formatNutritionNumber(2, { maximumFractionDigits: 2 }), "2");
  });

  it("marks missing, nonnumeric, or non-finite values as unavailable", () => {
    assert.equal(formatNutritionNumber(null), "—");
    assert.equal(formatNutritionNumber(undefined), "—");
    assert.equal(formatNutritionNumber("12.5g"), "—");
    assert.equal(formatNutritionNumber(Number.NaN), "—");
    assert.equal(formatNutritionNumber(Number.POSITIVE_INFINITY), "—");
  });
});
