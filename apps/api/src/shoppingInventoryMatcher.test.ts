import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregateInventoryForMatching, foodUnitKey } from "./shoppingInventoryMatcher.js";

test("aggregates multiple rows only by exact food ID and compatible unit", () => {
  const result = aggregateInventoryForMatching([
    { food_id: 5, quantity_value: 100, quantity_unit: "g" },
    { food_id: 5, quantity_value: 150.25, quantity_unit: "grams" },
    { food_id: 5, quantity_value: 25, quantity_unit: "Gm" },
    { food_id: 5, quantity_value: 50, quantity_unit: "g" },
    { food_id: 6, quantity_value: 900, quantity_unit: "g" },
  ]);
  assert.equal(result.quantities.get(foodUnitKey(5, "g")), 325.25);
  assert.equal(result.quantities.get(foodUnitKey(6, "g")), 900);
});

test("does not convert or combine incompatible scales and dimensions", () => {
  const result = aggregateInventoryForMatching([
    { food_id: 5, quantity_value: 1, quantity_unit: "kg" },
    { food_id: 5, quantity_value: 200, quantity_unit: "g" },
    { food_id: 5, quantity_value: 1, quantity_unit: "ml" },
  ]);
  assert.equal(result.quantities.get(foodUnitKey(5, "kg")), 1);
  assert.equal(result.quantities.get(foodUnitKey(5, "g")), 200);
  assert.equal(result.quantities.get(foodUnitKey(5, "ml")), 1);
  assert.deepEqual([...result.unitsByFoodId.get(5)!].sort(), ["g", "kg", "ml"]);
});

test("does not use names and ignores unlinked free-text inventory", () => {
  const result = aggregateInventoryForMatching([
    { food_id: null, quantity_value: 999, quantity_unit: "g" },
  ]);
  assert.equal(result.quantities.size, 0);
  assert.equal(result.unitsByFoodId.size, 0);
  assert.equal(result.unlinkedRowCount, 1);
});

test("marks unknown linked units unresolved instead of matching them", () => {
  const result = aggregateInventoryForMatching([
    { food_id: 5, quantity_value: 12, quantity_unit: "bags" },
  ]);
  assert.equal(result.quantities.size, 0);
  assert.equal(result.unsupportedFoodIds.has(5), true);
});
