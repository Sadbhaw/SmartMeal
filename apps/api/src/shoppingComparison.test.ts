import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregateInventoryForMatching } from "./shoppingInventoryMatcher.js";
import { compareRequirementsWithInventory } from "./shoppingComparison.js";
import type { FoodRequirement } from "./shoppingRequirements.js";

const requirement = (overrides: Partial<FoodRequirement> = {}): FoodRequirement => ({
  food_id: 1,
  food_name: "Apples",
  required_quantity: 100,
  unit: "g",
  ...overrides,
});

const inventory = (rows: Parameters<typeof aggregateInventoryForMatching>[0]) =>
  aggregateInventoryForMatching(rows);

test("calculates full, partial, missing, and excess-stock cases", () => {
  const result = compareRequirementsWithInventory(
    [
      requirement({ food_id: 1, required_quantity: 350 }),
      requirement({ food_id: 2, required_quantity: 150, unit: "g" }),
      requirement({ food_id: 3, required_quantity: 500, unit: "ml" }),
      requirement({ food_id: 4, required_quantity: 100, unit: "g" }),
    ],
    inventory([
      { food_id: 1, quantity_value: 300, quantity_unit: "g" },
      { food_id: 2, quantity_value: 200, quantity_unit: "g" },
      { food_id: 3, quantity_value: 200, quantity_unit: "ml" },
    ])
  );
  assert.deepEqual(result.rows.map((row) => row.status), [
    "partially_available", "fully_available", "partially_available", "missing",
  ]);
  assert.deepEqual(result.rows.map((row) => row.missing_quantity), [50, 0, 300, 100]);
  assert.deepEqual(result.summary, {
    requirement_count: 4,
    purchase_required_count: 3,
    fully_available_count: 1,
    unresolved_count: 0,
    unlinked_inventory_count: 0,
  });
});

test("preserves six-decimal quantities at comparison boundaries", () => {
  const result = compareRequirementsWithInventory(
    [requirement({ required_quantity: 0.300001 })],
    inventory([{ food_id: 1, quantity_value: 0.2, quantity_unit: "grams" }])
  );
  assert.equal(result.rows[0].available_quantity, 0.2);
  assert.equal(result.rows[0].missing_quantity, 0.100001);
});

test("treats exact stock as fully available without a purchase quantity", () => {
  const result = compareRequirementsWithInventory(
    [requirement({ required_quantity: 150 })],
    inventory([{ food_id: 1, quantity_value: 150, quantity_unit: "g" }])
  );
  assert.equal(result.rows[0].status, "fully_available");
  assert.equal(result.rows[0].missing_quantity, 0);
});

test("marks incompatible or unsupported inventory as unresolved with unknown availability", () => {
  const incompatible = compareRequirementsWithInventory(
    [requirement()],
    inventory([{ food_id: 1, quantity_value: 1, quantity_unit: "kg" }])
  );
  assert.equal(incompatible.rows[0].status, "unresolved");
  assert.equal(incompatible.rows[0].available_quantity, null);
  assert.equal(incompatible.rows[0].missing_quantity, null);

  const unsupported = compareRequirementsWithInventory(
    [requirement()],
    inventory([{ food_id: 1, quantity_value: 12, quantity_unit: "bags" }])
  );
  assert.equal(unsupported.rows[0].status, "unresolved");
  assert.equal(unsupported.rows[0].available_quantity, null);
});

test("does not subtract same-name inventory with another food ID or unlinked text", () => {
  const result = compareRequirementsWithInventory(
    [requirement({ food_id: 1 })],
    inventory([
      { food_id: 2, quantity_value: 100, quantity_unit: "g" },
      { food_id: null, quantity_value: 100, quantity_unit: "g" },
    ])
  );
  assert.equal(result.rows[0].available_quantity, 0);
  assert.equal(result.rows[0].missing_quantity, 100);
  assert.equal(result.summary.unlinked_inventory_count, 1);
});

test("returns empty summary for an empty plan", () => {
  assert.deepEqual(compareRequirementsWithInventory([], inventory([])), {
    rows: [],
    summary: {
      requirement_count: 0,
      purchase_required_count: 0,
      fully_available_count: 0,
      unresolved_count: 0,
      unlinked_inventory_count: 0,
    },
  });
});
