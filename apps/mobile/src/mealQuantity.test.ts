import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mealQuantityHint, resolveMealQuantity, startMealQuantity, switchMealQuantity, typeMealQuantity,
} from "./mealQuantity";

const chicken = { serving_size: 100, serving_unit: "g" };
const milk = { serving_size: 240, serving_unit: "ml" };
const initial = startMealQuantity(chicken)!;
const grams = switchMealQuantity(initial, "food-unit");

test("one serving starts at 100 g while one gram logs exactly 1 g", () => {
  assert.equal(initial.mode, "servings");
  assert.equal(initial.value, "1");
  assert.deepEqual(resolveMealQuantity(initial), { amount: 100 });
  assert.equal(grams.value, "100");
  const one = typeMealQuantity(grams, "1");
  assert.deepEqual(resolveMealQuantity(one), { amount: 1 });
  assert.equal(switchMealQuantity(one, "servings").value, "0.01");
});

test("fractional servings convert to physical amounts in the selected food unit", () => {
  assert.deepEqual(resolveMealQuantity(typeMealQuantity(initial, "1.2345")), { amount: 123.45 });
  const half = typeMealQuantity(startMealQuantity(milk)!, "0.5");
  const ml = switchMealQuantity(half, "food-unit");
  assert.equal(ml.unit, "ml");
  assert.equal(ml.value, "120");
  assert.deepEqual(resolveMealQuantity(ml), { amount: 120 });
  assert.equal(switchMealQuantity(ml, "servings").value, "0.5");
});

test("selecting another food resets the amount, mode and unit", () => {
  let draft = typeMealQuantity(grams, "17.5");
  assert.equal(draft.unit, "g");
  draft = startMealQuantity(milk)!;
  assert.deepEqual(draft, { size: 240, unit: "ml", mode: "servings", value: "1" });
  assert.deepEqual(resolveMealQuantity(draft), { amount: 240 });
});

test("editing decimal strings preserves the saved quantity and unit", () => {
  const edit = startMealQuantity({ ...chicken, serving_size: "100.00" }, {
    quantity_value: "37.40", quantity_unit: "g",
  })!;
  assert.equal(edit.mode, "food-unit");
  assert.equal(edit.value, "37.4");
  assert.equal(edit.unit, "g");
  assert.deepEqual(resolveMealQuantity(edit), { amount: 37.4 });
});

test("rounded serving displays never replace saved amounts on repeated switches", () => {
  const edit = startMealQuantity(milk, { quantity_value: 1, quantity_unit: "ml" })!;
  const servings = switchMealQuantity(edit, "servings");
  assert.equal(servings.value, "0.0042");
  assert.match(mealQuantityHint(servings), /Approximate servings · Logging 1 ml/);
  assert.deepEqual(resolveMealQuantity(servings), { amount: 1 });
  assert.deepEqual(switchMealQuantity(servings, "food-unit"), { ...edit, originalAmount: undefined });
  assert.deepEqual(resolveMealQuantity(typeMealQuantity(servings, "0.25")), { amount: 60 });
  assert.ok("error" in resolveMealQuantity(typeMealQuantity(servings, "")));
});

test("rejects malformed or nonpositive inputs in both modes", () => {
  for (const draft of [initial, grams]) {
    for (const value of ["", " ", "0", "0.00", "-1", "+1", "12g", "1.2.3", "1e2", "0x10", "Infinity", "NaN", "9".repeat(400)]) {
      assert.ok("error" in resolveMealQuantity(typeMealQuantity(draft, value)), value);
    }
  }
});

test("respects decimal storage bounds and never silently rounds a sub-cent physical amount", () => {
  for (const value of ["0.01", "99999999.99"]) {
    assert.deepEqual(resolveMealQuantity(typeMealQuantity(grams, value)), { amount: Number(value) });
  }
  for (const value of ["1.001", "100000000"]) {
    assert.ok("error" in resolveMealQuantity(typeMealQuantity(grams, value)));
  }
  assert.deepEqual(resolveMealQuantity(typeMealQuantity(initial, "999999.9999")), { amount: 99999999.99 });
  for (const value of ["1.00001", "1000000"]) {
    assert.ok("error" in resolveMealQuantity(typeMealQuantity(initial, value)));
  }
  const small = startMealQuantity({ ...chicken, serving_size: 12.25 })!;
  assert.ok("error" in resolveMealQuantity(typeMealQuantity(small, "0.5")));
  assert.deepEqual(resolveMealQuantity(typeMealQuantity(small, "0.4")), { amount: 4.9 });
});

test("missing or incompatible metadata and corrupt saved amounts fail closed", () => {
  for (const size of ["", "bad", "1.001", 0, -1, NaN, Infinity, 1000000]) {
    assert.equal(startMealQuantity({ ...milk, serving_size: size }), null);
  }
  assert.equal(startMealQuantity({ ...milk, serving_unit: " " }), null);
  assert.equal(startMealQuantity(milk, { quantity_value: 1, quantity_unit: "g" }), null);
  assert.equal(startMealQuantity(milk, { quantity_value: 0, quantity_unit: "ml" }), null);
});

test("other catalog units retain their own serving size without offering g or ml", () => {
  const pieces = startMealQuantity({ serving_size: 2, serving_unit: "piece" })!;
  assert.equal(switchMealQuantity(pieces, "food-unit"), pieces);
  assert.deepEqual(resolveMealQuantity(pieces), { amount: 2 });
  assert.match(mealQuantityHint(pieces), /1 serving = 2 piece/);
});
