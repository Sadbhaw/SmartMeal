import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
  createInventoryAccessibleLabel,
  createShoppingCheckboxLabel,
  getContrastRatio,
  inventoryStatusBadgeColors,
} from "./groceryAccessibility";

test("inventory accessible label includes stock details without requiring repeated focus", () => {
  assert.equal(
    createInventoryAccessibleLabel("Milk", 2, "L", "Expiring Soon", "12-11-2026", "Use this week"),
    "Milk. Quantity: 2 L. Status: Expiring Soon. Expires: 12-11-2026. Notes: Use this week",
  );
  assert.equal(
    createInventoryAccessibleLabel("Rice", 1, "kg", "In Stock", null, null),
    "Rice. Quantity: 1 kg. Status: In Stock",
  );
});

test("shopping checkbox label is item-specific", () => {
  assert.equal(createShoppingCheckboxLabel("Fresh apples"), "Mark Fresh apples as complete");
});

test("all inventory badge colors meet 4.5:1 small-text contrast", () => {
  for (const [status, palette] of Object.entries(inventoryStatusBadgeColors)) {
    assert.ok(
      getContrastRatio(palette.foreground, palette.background) >= 4.5,
      `${status} badge contrast was ${getContrastRatio(palette.foreground, palette.background).toFixed(2)}:1`,
    );
  }
});
