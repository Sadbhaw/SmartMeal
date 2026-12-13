import assert from "node:assert/strict";
import { test } from "node:test";
import { areGroceryUnitsCompatible, normalizeGroceryUnit } from "./groceryUnits.js";

test("normalizes safe spelling and case aliases without changing unit scale", () => {
  assert.equal(normalizeGroceryUnit("Gm"), "g");
  assert.equal(normalizeGroceryUnit("gm"), "g");
  assert.equal(normalizeGroceryUnit(" GRAMS "), "g");
  assert.equal(normalizeGroceryUnit("millilitres"), "ml");
  assert.equal(normalizeGroceryUnit("pieces"), "piece");
  assert.equal(areGroceryUnitsCompatible("g", "grams"), true);
  assert.equal(areGroceryUnitsCompatible("Gm", "g"), true);
  assert.equal(areGroceryUnitsCompatible("gram", "Gm"), true);
  assert.equal(areGroceryUnitsCompatible("L", "litres"), true);
});

test("does not treat different dimensions or scales as interchangeable", () => {
  assert.equal(areGroceryUnitsCompatible("g", "ml"), false);
  assert.equal(areGroceryUnitsCompatible("kg", "g"), false);
  assert.equal(areGroceryUnitsCompatible("l", "ml"), false);
});

test("keeps normalized custom units exact instead of guessing equivalence", () => {
  assert.equal(areGroceryUnitsCompatible("bag", " bag "), true);
  assert.equal(areGroceryUnitsCompatible("bag", "BAG"), false);
  assert.equal(areGroceryUnitsCompatible("bag", "pack"), false);
});
