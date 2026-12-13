import assert from "node:assert/strict";
import { test } from "node:test";
import { canGenerateShoppingSnapshot, formatShoppingQuantity, isValidPurchaseQuantity } from "./shoppingListData.js";

test("snapshot generation is blocked while any comparison is unresolved", () => {
  assert.equal(canGenerateShoppingSnapshot(0), true);
  assert.equal(canGenerateShoppingSnapshot(1), false);
  assert.equal(canGenerateShoppingSnapshot(-1), false);
});

test("formats quantities without exposing floating point artifacts", () => {
  assert.equal(formatShoppingQuantity(1.25, "g"), "1.25 g");
  assert.equal(formatShoppingQuantity(0.100001, "ml"), "0.100001 ml");
  assert.equal(formatShoppingQuantity(Number.NaN, "g"), "Unavailable g");
});

test("validates positive purchase quantities to six decimal places", () => {
  assert.equal(isValidPurchaseQuantity("0.000001"), true);
  assert.equal(isValidPurchaseQuantity("2.5"), true);
  assert.equal(isValidPurchaseQuantity("0"), false);
  assert.equal(isValidPurchaseQuantity("-1"), false);
  assert.equal(isValidPurchaseQuantity("1.1234567"), false);
  assert.equal(isValidPurchaseQuantity("1e2"), false);
});
