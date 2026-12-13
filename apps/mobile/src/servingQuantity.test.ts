import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatFoodQuantity,
  parsePositiveQuantity,
  quantityToServings,
  servingsToFoodQuantity,
  supportsFoodUnitQuantity,
  convertQuantityMode,
  resolveQuantityServings,
} from "./servingQuantity";

describe("food serving quantity conversions", () => {
  it("converts grams or millilitres using only the selected food's serving size", () => {
    assert.equal(quantityToServings(50, 100), 0.5);
    assert.equal(servingsToFoodQuantity(0.5, 100), 50);
    assert.equal(quantityToServings(120, 240), 0.5);
    assert.equal(servingsToFoodQuantity(0.5, 240), 120);
  });

  it("does not provide mass/volume conversion for unsupported units", () => {
    assert.equal(supportsFoodUnitQuantity({ serving_unit: "g" }), true);
    assert.equal(supportsFoodUnitQuantity({ serving_unit: "ml" }), true);
    assert.equal(supportsFoodUnitQuantity({ serving_unit: "piece" }), false);
    assert.equal(quantityToServings(50, 0), null);
  });

  it("accepts positive quantities with at most two decimal places", () => {
    assert.equal(parsePositiveQuantity("12.5"), 12.5);
    assert.equal(parsePositiveQuantity("0.25"), 0.25);
    assert.equal(parsePositiveQuantity("0"), null);
    assert.equal(parsePositiveQuantity("1.234"), null);
    assert.equal(parsePositiveQuantity("bad"), null);
  });

  it("keeps physical quantity display precision to two decimals", () => {
    assert.equal(formatFoodQuantity(50.25), "50.25");
    assert.equal(formatFoodQuantity(50), "50");
  });

  it("switches between serving and food-unit modes without changing the selected amount", () => {
    const unitMode = convertQuantityMode("servings", "food-unit", "1.5", "", 240);
    assert.deepEqual(unitMode, { servingsValue: "1.5", foodQuantityValue: "360" });
    const servingMode = convertQuantityMode("food-unit", "servings", unitMode!.servingsValue, unitMode!.foodQuantityValue, 240);
    assert.deepEqual(servingMode, { servingsValue: "1.5", foodQuantityValue: "360" });
    assert.equal(resolveQuantityServings("food-unit", "1", "360", 240), 1.5);
    assert.equal(resolveQuantityServings("servings", "2", "360", 240), 2);
  });

  it("normalizes ml and g quantities to persisted servings for nutrition calculations", () => {
    const milkServings = resolveQuantityServings("food-unit", "1", "360", 240);
    const oatsServings = resolveQuantityServings("food-unit", "1", "50", 100);
    assert.equal(100 * milkServings!, 150);
    assert.equal(380 * oatsServings!, 190);
    assert.equal(resolveQuantityServings("food-unit", "1", "1.234", 100), null);
  });
});
