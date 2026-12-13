import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isValidPlanDate,
  buildMealPlanUrl,
  buildPlannedItemUrl,
} from "./mealPlanDateUtils";
import { getMealPlanSections, normalizeMealPlanResponse } from "./mealPlanResponse";
import { formatNutritionNumber } from "./formatNutritionNumber";

const plannedFood = (id: number, meal_type: "breakfast" | "lunch" | "dinner" | "snack", overrides: Record<string, unknown> = {}) => ({
  id, food_id: id, meal_type, servings: 1, food_name: `Food ${id}`, food_serving_size: 100,
  food_serving_unit: "g", calories_per_serving: 100, protein_g: 10, carbohydrates_g: 20,
  fat_g: 5, fiber_g: null, created_at: "2026-11-06T00:00:00Z", ...overrides,
});

const rawPlan = (plan_date: string, items: unknown[], totals_by_meal?: unknown) => ({
  id: 1, user_id: 5, plan_date, items,
  totals: { calories: 100, protein_g: 10, carbohydrates_g: 20, fat_g: 5, fiber_g: 0 },
  ...(totals_by_meal === undefined ? {} : { totals_by_meal }),
});

const mealTotals = (calories: number, protein_g = 10) => ({ calories, protein_g, carbohydrates_g: 20, fat_g: 5, fiber_g: 0 });

describe("meal plan response normalization and sections", () => {
  it("renders four empty sections from a legacy response without per-meal nutrition", () => {
    const plan = normalizeMealPlanResponse(rawPlan("2026-11-06", []));
    const sections = getMealPlanSections(plan);
    assert.deepEqual(sections.map((section) => section.category), ["breakfast", "lunch", "dinner", "snack"]);
    assert.ok(sections.every((section) => section.items.length === 0));
    assert.ok(sections.every((section) => section.nutrition === undefined));
  });

  it("groups foods when only one or several meal categories are populated", () => {
    const oneMeal = normalizeMealPlanResponse(rawPlan("2026-11-06", [plannedFood(1, "breakfast")], { breakfast: mealTotals(100) }));
    const oneSections = getMealPlanSections(oneMeal);
    assert.deepEqual(oneSections.map((section) => section.items.length), [1, 0, 0, 0]);
    const multipleMeals = normalizeMealPlanResponse(rawPlan("2026-11-06", [
      plannedFood(1, "breakfast"), plannedFood(2, "breakfast", { servings: 2 }),
      plannedFood(3, "dinner"), plannedFood(4, "snack"),
    ], { breakfast: mealTotals(300, 30), dinner: mealTotals(100), snack: mealTotals(100) }));
    const sections = getMealPlanSections(multipleMeals);
    assert.deepEqual(sections.map((section) => section.items.length), [2, 0, 1, 1]);
    assert.equal(sections[0].nutrition?.calories, 300);
    assert.equal(sections[2].nutrition?.calories, 100);
  });

  it("renders each meal category when that category alone contains food", () => {
    for (const category of ["breakfast", "lunch", "dinner", "snack"] as const) {
      const plan = normalizeMealPlanResponse(rawPlan("2026-11-06", [plannedFood(1, category)]));
      const sections = getMealPlanSections(plan);
      assert.deepEqual(sections.map((section) => section.items.length), [
        category === "breakfast" ? 1 : 0,
        category === "lunch" ? 1 : 0,
        category === "dinner" ? 1 : 0,
        category === "snack" ? 1 : 0,
      ]);
    }
  });

  it("keeps missing or invalid optional nutrients unavailable rather than showing zero", () => {
    const plan = normalizeMealPlanResponse(rawPlan("2026-11-06", [plannedFood(1, "lunch")], {
      lunch: { calories: 100, protein_g: null, carbohydrates_g: "bad", fat_g: 5 },
    }));
    const lunch = getMealPlanSections(plan)[1];
    assert.equal(lunch.nutrition?.calories, 100);
    assert.equal(lunch.nutrition?.protein_g, null);
    assert.equal(lunch.nutrition?.carbohydrates_g, null);
    assert.equal(formatNutritionNumber(lunch.nutrition?.protein_g), "—");
    assert.equal(getMealPlanSections(normalizeMealPlanResponse(rawPlan("2026-11-06", [plannedFood(2, "snack")])))[3].nutrition, undefined);
  });

  it("requires a valid items collection instead of disguising a malformed response as an empty plan", () => {
    assert.throws(() => normalizeMealPlanResponse({ plan_date: "2026-11-06" }), /missing its items list/);
    assert.throws(() => normalizeMealPlanResponse(rawPlan("2026-11-06", [null])), /invalid meal category/);
  });

  it("reflects add, edit, remove, and date changes from each newly loaded plan", () => {
    const added = normalizeMealPlanResponse(rawPlan("2026-11-06", [plannedFood(1, "lunch")], { lunch: mealTotals(100) }));
    const edited = normalizeMealPlanResponse(rawPlan("2026-11-06", [plannedFood(1, "lunch", { servings: 2 })], { lunch: mealTotals(200, 20) }));
    const removed = normalizeMealPlanResponse(rawPlan("2026-11-06", [], { lunch: mealTotals(0, 0) }));
    const anotherDate = normalizeMealPlanResponse(rawPlan("2026-11-07", [plannedFood(2, "dinner")], { dinner: mealTotals(100) }));
    assert.equal(getMealPlanSections(added)[1].items.length, 1);
    assert.equal(getMealPlanSections(edited)[1].nutrition?.calories, 200);
    assert.equal(getMealPlanSections(removed)[1].items.length, 0);
    assert.equal(anotherDate.plan_date, "2026-11-07");
    assert.equal(getMealPlanSections(anotherDate)[2].items[0].id, 2);
  });
});

describe("mealPlanDateUtils", () => {
  describe("isValidPlanDate", () => {
    it("accepts valid YYYY-MM-DD dates", () => {
      assert.equal(isValidPlanDate("2026-01-15"), true);
      assert.equal(isValidPlanDate("2024-02-29"), true); // leap year
      assert.equal(isValidPlanDate("2025-12-31"), true);
    });

    it("rejects malformed dates", () => {
      assert.equal(isValidPlanDate("2026-1-5"), false);
      assert.equal(isValidPlanDate("15-01-2026"), false);
      assert.equal(isValidPlanDate("2026/01/15"), false);
      assert.equal(isValidPlanDate("20260115"), false);
      assert.equal(isValidPlanDate("not-a-date"), false);
      assert.equal(isValidPlanDate(""), false);
    });

    it("rejects impossible calendar dates", () => {
      assert.equal(isValidPlanDate("2026-02-30"), false);
      assert.equal(isValidPlanDate("2026-13-01"), false);
      assert.equal(isValidPlanDate("2026-00-10"), false);
      assert.equal(isValidPlanDate("2026-01-00"), false);
      assert.equal(isValidPlanDate("2023-02-29"), false); // non-leap year
    });
  });

  describe("buildMealPlanUrl", () => {
    it("builds the meal plan URL", () => {
      assert.equal(
        buildMealPlanUrl("http://localhost:3000", "2026-01-15"),
        "http://localhost:3000/api/meal-plan/2026-01-15"
      );
    });
  });

  describe("buildPlannedItemUrl", () => {
    it("builds the planned item URL", () => {
      assert.equal(
        buildPlannedItemUrl("http://localhost:3000", "2026-01-15", 42),
        "http://localhost:3000/api/meal-plan/2026-01-15/items/42"
      );
    });
  });
});
