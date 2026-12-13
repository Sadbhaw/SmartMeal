import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isValidFoodId,
  isValidServings,
  buildAddItemPayload,
  resolveInitialSelectedDate,
  completeFoodSearchHandoff,
  createFoodDetailsHandoff,
  createMealPlanInitialAddItem,
} from "./mealPlanAddItem";
import { supportsFoodUnitQuantity, resolveQuantityServings } from "./servingQuantity";

describe("mealPlanAddItem", () => {
  describe("isValidFoodId", () => {
    it("accepts positive whole numbers", () => {
      assert.equal(isValidFoodId(1), true);
      assert.equal(isValidFoodId(42), true);
      assert.equal(isValidFoodId(1000000), true);
    });

    it("rejects non-positive and non-integer numbers", () => {
      assert.equal(isValidFoodId(0), false);
      assert.equal(isValidFoodId(-5), false);
      assert.equal(isValidFoodId(1.5), false);
    });

    it("rejects non-number values", () => {
      assert.equal(isValidFoodId("42"), false);
      assert.equal(isValidFoodId(null), false);
      assert.equal(isValidFoodId(undefined), false);
      assert.equal(isValidFoodId(NaN), false);
      assert.equal(isValidFoodId(Infinity), false);
    });
  });

  describe("isValidServings", () => {
    it("accepts positive finite numbers", () => {
      assert.equal(isValidServings(1), true);
      assert.equal(isValidServings(0.5), true);
    assert.equal(isValidServings(0.0001), true);
    assert.equal(isValidServings(0.00001), false);
      assert.equal(isValidServings(3), true);
    });

    it("rejects zero, negative, and non-finite values", () => {
      assert.equal(isValidServings(0), false);
      assert.equal(isValidServings(-1), false);
      assert.equal(isValidServings(NaN), false);
      assert.equal(isValidServings(Infinity), false);
    });
  });

  describe("buildAddItemPayload", () => {
    it("builds the addPlannedItem request body", () => {
      assert.deepEqual(
        buildAddItemPayload(42, "lunch", 2),
        { food_id: 42, meal_type: "lunch", servings: 2 }
      );
    });
  });

  describe("resolveInitialSelectedDate", () => {
    it("preserves a valid date", () => {
      assert.equal(
        resolveInitialSelectedDate("2026-01-15", "2026-01-01"),
        "2026-01-15"
      );
    });

    it("falls back when the date is missing or invalid", () => {
      assert.equal(
        resolveInitialSelectedDate(undefined, "2026-01-01"),
        "2026-01-01"
      );
      assert.equal(
        resolveInitialSelectedDate("", "2026-01-01"),
        "2026-01-01"
      );
      assert.equal(
        resolveInitialSelectedDate("not-a-date", "2026-01-01"),
        "2026-01-01"
      );
    });
  });

  it("keeps the selected date, meal category, and food when search returns to a remounted plan", () => {
    const food = { id: 47, name: "Paneer", serving_size: 30 };
    assert.deepEqual(
      completeFoodSearchHandoff({ date: "2026-11-02", mealType: "dinner" }, food),
      { date: "2026-11-02", mealType: "dinner", food, servings: 1 }
    );
  });

  it("preserves Chicken Breast gram metadata from food search into the selector props", () => {
    const chicken = { id: 73, name: "Chicken Breast", serving_size: 100, serving_unit: "g" };
    const handoff = completeFoodSearchHandoff({ date: "2026-11-06", mealType: "lunch" }, chicken);
    const dialogItem = createMealPlanInitialAddItem(handoff.food, handoff.date, handoff.mealType, handoff.servings);
    assert.deepEqual(dialogItem, { foodId: 73, foodName: "Chicken Breast", foodServingSize: 100, foodServingUnit: "g", date: "2026-11-06", mealType: "lunch", servings: 1 });
    assert.equal(supportsFoodUnitQuantity({ serving_unit: dialogItem.foodServingUnit }), true);
  });

  it("preserves Milk millilitre metadata and leaves unsupported units conditional", () => {
    const milk = createMealPlanInitialAddItem({ id: 74, name: "Milk", serving_size: 240, serving_unit: "ml" }, "2026-11-06", "breakfast");
    const piece = createMealPlanInitialAddItem({ id: 75, name: "Egg, whole", serving_size: 1, serving_unit: "piece" }, "2026-11-06", "breakfast");
    assert.equal(supportsFoodUnitQuantity({ serving_unit: milk.foodServingUnit }), true);
    assert.equal(supportsFoodUnitQuantity({ serving_unit: piece.foodServingUnit }), false);
  });

  it("converts Chicken Breast grams to normalized servings for persisted nutrition", () => {
    const servings = resolveQuantityServings("food-unit", "1", "150", 100);
    assert.equal(servings, 1.5);
    assert.equal(165 * servings!, 247.5);
    assert.equal(31 * servings!, 46.5);
  });

  it("preserves Food Details servings, category, date, and food ID in the add handoff", () => {
    const food = { id: 52, name: "Rice" };
    assert.deepEqual(
      createFoodDetailsHandoff(food, 2.5, "lunch", "2026-11-03"),
      {
        date: "2026-11-03",
        mealType: "lunch",
        food,
        servings: 2.5,
        returnToProfile: true,
      }
    );
  });

  it("rejects an invalid Food Details serving count before opening the add flow", () => {
    assert.equal(createFoodDetailsHandoff({ id: 52, name: "Rice" }, 0, "lunch", "2026-11-03"), null);
  });
});
