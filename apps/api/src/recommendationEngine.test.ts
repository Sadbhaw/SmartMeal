describe("recommendFoods", () => {
  it("is deterministic across repeated calls", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [
        food({ id: 1, name: "Chicken" }),
        food({ id: 2, name: "Rice" }),
        food({ id: 3, name: "Broccoli" }),
      ],
      inventory: [],
    };
    const a = recommendFoods(input);
    const b = recommendFoods(input);
    assert.deepStrictEqual(a, b);
  });

  it("prefers inventory items via bonus without overriding hard constraints", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [
        food({ id: 1, name: "Chicken" }),
        food({ id: 2, name: "Rice" }),
      ],
      inventory: [{ food_id: 2, name: "Rice" }],
    };
    const result = recommendFoods(input);
    const rice = result.recommendations.find((r) => r.food.id === 2)!;
    const chicken = result.recommendations.find((r) => r.food.id === 1)!;
    assert.strictEqual(rice.in_inventory, true);
    assert.strictEqual(chicken.in_inventory, false);
    assert.ok(rice.score > chicken.score);
  });

  it("only uses verified food_id inventory signals (free-text name ignored)", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [food({ id: 1, name: "Chicken" })],
      inventory: [{ food_id: null, name: "Chicken" }],
    };
    const result = recommendFoods(input);
    assert.strictEqual(result.recommendations[0].in_inventory, false);
  });

  it("excludes invalid candidates", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [
        food({ id: 1, name: "Good" }),
        food({ id: 2, name: "ZeroCal", calories_per_serving: 0 }),
        food({ id: 3, name: "Neg", protein_g: -1 }),
      ],
      inventory: [],
    };
    const result = recommendFoods(input);
    assert.deepStrictEqual(result.recommendations.map((r) => r.food.id), [1]);
  });

  it("excludes foods that cannot fit the remaining budget at min serving", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [
        food({ id: 1, name: "Small", calories_per_serving: 100 }),
        food({ id: 2, name: "Huge", calories_per_serving: 3000 }),
      ],
      inventory: [],
    };
    const result = recommendFoods(input);
    assert.deepStrictEqual(result.recommendations.map((r) => r.food.id), [1]);
  });

  it("returns empty recommendations when no calorie budget remains", () => {
    const result = recommendFoods({
      targets: TARGETS,
      consumed: { calories: 2000, protein_g: 150, carbohydrates_g: 250, fat_g: 70 },
      candidates: [food({ id: 1, name: "Chicken" })],
      inventory: [],
    });
    assert.strictEqual(result.recommendations.length, 0);
    assert.strictEqual(result.remaining.calories, 0);
  });

  it("returns empty recommendations when candidates are empty", () => {
    const result = recommendFoods({
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [],
      inventory: [],
    });
    assert.strictEqual(result.recommendations.length, 0);
  });

  it("reports nutrition totals that exactly match the suggested quantity", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [food({ id: 1, name: "Chicken", calories_per_serving: 200 })],
      inventory: [],
    };
    const result = recommendFoods(input);
    const rec = result.recommendations[0];
    const expected = computeNutritionForServings(rec.food, rec.suggested_servings);
    assert.deepStrictEqual(rec.nutrition, expected);
    assert.ok(rec.nutrition.calories <= result.remaining.calories);
  });

  it("keeps servings within bounds and on the increment", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [
        food({ id: 1, name: "A", calories_per_serving: 50 }),
        food({ id: 2, name: "B", calories_per_serving: 500 }),
      ],
      inventory: [],
    };
    const result = recommendFoods(input);
    for (const rec of result.recommendations) {
      assert.ok(rec.suggested_servings >= MIN_SERVINGS);
      assert.ok(rec.suggested_servings <= MAX_SERVINGS);
      assert.strictEqual(rec.suggested_servings % 0.5, 0);
    }
  });

  it("breaks ties deterministically by name ascending", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [
        food({ id: 1, name: "Zebra" }),
        food({ id: 2, name: "Apple" }),
      ],
      inventory: [],
    };
    const result = recommendFoods(input);
    assert.strictEqual(result.recommendations[0].food.name, "Apple");
    assert.strictEqual(result.recommendations[1].food.name, "Zebra");
  });

  it("generates a deterministic rationale string", () => {
    const input = {
      targets: TARGETS,
      consumed: CONSUMED,
      candidates: [food({ id: 1, name: "Chicken" })],
      inventory: [{ food_id: 1, name: "Chicken" }],
    };
    const a = recommendFoods(input);
    const b = recommendFoods(input);
    assert.strictEqual(a.recommendations[0].rationale, b.recommendations[0].rationale);
    assert.ok(a.recommendations[0].rationale.length > 0);
    assert.ok(a.recommendations[0].rationale.includes("groceries"));
  });
});

import { describe, it } from "node:test";
import assert from "node:assert";
import {
  calculateRemainingNutrition,
  calculateSuggestedServings,
  computeNutritionForServings,
  recommendFoods,
  validateCandidate,
  MIN_SERVINGS,
  MAX_SERVINGS,
  type CandidateFood,
  type NutritionTargets,
  type ConsumedNutrition,
} from "./recommendationEngine.js";

const TARGETS: NutritionTargets = {
  calories: 2000,
  protein_g: 150,
  carbohydrates_g: 250,
  fat_g: 70,
};

const CONSUMED: ConsumedNutrition = {
  calories: 800,
  protein_g: 60,
  carbohydrates_g: 100,
  fat_g: 30,
};

function food(overrides: Partial<CandidateFood> & Pick<CandidateFood, "id" | "name">): CandidateFood {
  return {
    serving_size: 100,
    serving_unit: "g",
    calories_per_serving: 200,
    protein_g: 20,
    carbohydrates_g: 20,
    fat_g: 8,
    fiber_g: 5,
    ...overrides,
  };
}

describe("calculateRemainingNutrition", () => {
  it("subtracts consumed from target and rounds to 2 decimals", () => {
    const remaining = calculateRemainingNutrition(TARGETS, CONSUMED);
    assert.strictEqual(remaining.calories, 1200);
    assert.strictEqual(remaining.protein_g, 90);
    assert.strictEqual(remaining.carbohydrates_g, 150);
    assert.strictEqual(remaining.fat_g, 40);
  });

  it("does not clamp negative remaining (over-consumption visible)", () => {
    const remaining = calculateRemainingNutrition(TARGETS, {
      calories: 2500,
      protein_g: 150,
      carbohydrates_g: 250,
      fat_g: 70,
    });
    assert.strictEqual(remaining.calories, -500);
  });

  it("rounds fractional differences to 2 decimals", () => {
    const remaining = calculateRemainingNutrition(
      { calories: 100, protein_g: 10, carbohydrates_g: 10, fat_g: 10 },
      { calories: 99.5, protein_g: 9.25, carbohydrates_g: 9.75, fat_g: 9.9 }
    );
    assert.strictEqual(remaining.calories, 0.5);
    assert.strictEqual(remaining.protein_g, 0.75);
    assert.strictEqual(remaining.carbohydrates_g, 0.25);
    assert.strictEqual(remaining.fat_g, 0.1);
  });
});

describe("validateCandidate", () => {
  it("accepts a valid food", () => {
    assert.strictEqual(validateCandidate(food({ id: 1, name: "Chicken" })), true);
  });

  it("rejects zero-calorie food", () => {
    assert.strictEqual(
      validateCandidate(food({ id: 1, name: "Zero", calories_per_serving: 0 })),
      false
    );
  });

  it("rejects negative values", () => {
    assert.strictEqual(
      validateCandidate(food({ id: 1, name: "Neg", protein_g: -5 })),
      false
    );
  });

  it("rejects non-finite values", () => {
    assert.strictEqual(
      validateCandidate(food({ id: 1, name: "NaN", calories_per_serving: NaN })),
      false
    );
  });

  it("rejects zero serving size", () => {
    assert.strictEqual(
      validateCandidate(food({ id: 1, name: "NoSize", serving_size: 0 })),
      false
    );
  });

  it("rejects missing serving units and missing macro values", () => {
    assert.equal(validateCandidate(food({ id: 1, name: "No unit", serving_unit: " " })), false);
    assert.equal(validateCandidate(food({ id: 2, name: "No protein", protein_g: undefined as never })), false);
  });

  it("rejects empty name", () => {
    assert.strictEqual(validateCandidate(food({ id: 1, name: "  " })), false);
  });

  it("accepts null fiber", () => {
    assert.strictEqual(
      validateCandidate(food({ id: 1, name: "NoFiber", fiber_g: null })),
      true
    );
  });
});

describe("calculateSuggestedServings", () => {
  const remaining = { calories: 1200, protein_g: 90, carbohydrates_g: 150, fat_g: 40 };

  it("derives a portion from calorie and macro budgets", () => {
    assert.strictEqual(calculateSuggestedServings(food({ id: 1, name: "Meal" }), remaining), 1);
  });

  it("never goes below MIN_SERVINGS", () => {
    assert.strictEqual(calculateSuggestedServings(
      food({ id: 1, name: "Small budget", calories_per_serving: 100, protein_g: 1, carbohydrates_g: 1, fat_g: 1 }),
      { calories: 50, protein_g: 1, carbohydrates_g: 1, fat_g: 1 }
    ), MIN_SERVINGS);
  });

  it("retains an absolute safety maximum for very low-density foods", () => {
    assert.strictEqual(calculateSuggestedServings(
      food({ id: 1, name: "Low density", serving_size: 1, serving_unit: "piece", calories_per_serving: 100, protein_g: 0, carbohydrates_g: 0, fat_g: 0 }),
      { calories: 100000, protein_g: 0, carbohydrates_g: 0, fat_g: 0 }
    ), MAX_SERVINGS);
  });

  it("snaps down so calories do not exceed the remaining budget", () => {
    assert.strictEqual(calculateSuggestedServings(
      food({ id: 1, name: "Budget", calories_per_serving: 200, protein_g: 0, carbohydrates_g: 0, fat_g: 0 }),
      { calories: 450, protein_g: 0, carbohydrates_g: 0, fat_g: 0 }
    ), 0.5);
  });

  it("chooses different sensible quantities for nuts, dairy, rice, chicken, vegetables, and fruit", () => {
    const examples = [
      food({ id: 1, name: "Almonds", category_name: "Nuts & Seeds", serving_size: 28, calories_per_serving: 164, protein_g: 6, carbohydrates_g: 6, fat_g: 14 }),
      food({ id: 2, name: "Milk", category_name: "Dairy", serving_size: 240, serving_unit: "ml", calories_per_serving: 149, protein_g: 7.7, carbohydrates_g: 12, fat_g: 8 }),
      food({ id: 3, name: "Rice", category_name: "Rice", serving_size: 150, calories_per_serving: 130, protein_g: 2.7, carbohydrates_g: 28, fat_g: 0.3 }),
      food({ id: 4, name: "Chicken", category_name: "Meat & Fish", calories_per_serving: 165, protein_g: 31, carbohydrates_g: 0, fat_g: 3.6 }),
      food({ id: 5, name: "Broccoli", category_name: "Vegetables", serving_size: 91, calories_per_serving: 34, protein_g: 2.8, carbohydrates_g: 7, fat_g: 0.4 }),
      food({ id: 6, name: "Banana", category_name: "Fruits", serving_size: 118, calories_per_serving: 105, protein_g: 1.3, carbohydrates_g: 27, fat_g: 0.3 }),
    ];
    const quantities = examples.map((item) => calculateSuggestedServings(item, remaining));
    assert.deepStrictEqual(quantities, [1, 1, 1.5, 1, 2.5, 2]);
    assert.ok(new Set(quantities).size > 1);
  });

  it("adapts when the remaining calorie budget changes", () => {
    const item = food({ id: 1, name: "Rice", category_name: "Rice", calories_per_serving: 130, carbohydrates_g: 28 });
    const small = calculateSuggestedServings(item, { calories: 300, protein_g: 90, carbohydrates_g: 150, fat_g: 40 });
    const large = calculateSuggestedServings(item, remaining);
    assert.ok(small < large);
  });

  it("adapts to a smaller remaining carbohydrate budget", () => {
    const item = food({ id: 1, name: "Rice", category_name: "Rice", calories_per_serving: 130, carbohydrates_g: 28 });
    const highMacroBudget = calculateSuggestedServings(item, remaining);
    const lowMacroBudget = calculateSuggestedServings(item, { ...remaining, carbohydrates_g: 40 });
    assert.ok(lowMacroBudget < highMacroBudget);
  });

  it("adapts portions to different daily nutrition targets", () => {
    const item = food({ id: 1, name: "Meal", category_name: "Rice" });
    const lowTarget = recommendFoods({
      targets: { calories: 1500, protein_g: 50, carbohydrates_g: 100, fat_g: 30 },
      consumed: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0 },
      candidates: [item], inventory: [],
    }).recommendations[0].suggested_servings;
    const highTarget = recommendFoods({
      targets: { calories: 2500, protein_g: 200, carbohydrates_g: 300, fat_g: 100 },
      consumed: { calories: 0, protein_g: 0, carbohydrates_g: 0, fat_g: 0 },
      candidates: [item], inventory: [],
    }).recommendations[0].suggested_servings;
    assert.ok(lowTarget < highTarget);
  });
});

describe("computeNutritionForServings", () => {
  it("scales nutrition by servings and rounds to 2 decimals", () => {
    const f = food({ id: 1, name: "X" });
    const n = computeNutritionForServings(f, 1.5);
    assert.strictEqual(n.calories, 300);
    assert.strictEqual(n.protein_g, 30);
    assert.strictEqual(n.carbohydrates_g, 30);
    assert.strictEqual(n.fat_g, 12);
    assert.strictEqual(n.fiber_g, 7.5);
  });

  it("keeps null fiber as null", () => {
    const f = food({ id: 1, name: "X", fiber_g: null });
    const n = computeNutritionForServings(f, 2);
    assert.strictEqual(n.fiber_g, null);
  });
});
