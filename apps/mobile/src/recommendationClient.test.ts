import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  filterDisplayableRecommendations,
  isDisplayableRecommendationName,
} from "./recommendationData";

describe("recommendationClient food-name validation", () => {
  it("rejects generated food identifiers and missing or blank names", () => {
    assert.equal(isDisplayableRecommendationName("mp-update-1793626333919"), false);
    assert.equal(isDisplayableRecommendationName("mp-add-123"), false);
    assert.equal(isDisplayableRecommendationName("  "), false);
    assert.equal(isDisplayableRecommendationName(null), false);
    assert.equal(isDisplayableRecommendationName(undefined), false);
  });

  it("filters invalid card names without changing valid recommendation data", () => {
    type TestRecommendation = {
      context_id: string;
      food: { id: number; name: string };
      suggested_servings: number;
      nutrition: { calories: number; protein_g: number };
    };
    const valid = {
      context_id: "4f16d2b8-64d0-4b6d-91d2-d4d136a19a84",
      food: { id: 74, name: "Paneer" },
      suggested_servings: 1.5,
      nutrition: { calories: 165, protein_g: 12.6 },
    };
    const invalid = {
      context_id: "c2efaa28-f3f5-4b52-a69b-94f1a5f96268",
      food: { id: 120, name: "mp-update-1793626333919" },
      suggested_servings: 1,
      nutrition: { calories: 200, protein_g: 10 },
    };

    const result = filterDisplayableRecommendations<TestRecommendation>([valid, invalid]);
    assert.deepEqual(result, [valid]);
    assert.equal(result[0].food.id, 74);
    assert.equal(result[0].suggested_servings, 1.5);
    assert.equal(result[0].context_id, "4f16d2b8-64d0-4b6d-91d2-d4d136a19a84");
  });

  it("returns no recommendations for a malformed list", () => {
    assert.deepEqual(filterDisplayableRecommendations(null), []);
  });
});
