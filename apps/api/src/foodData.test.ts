import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeFoodRecord } from "./foodData.js";

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  category_id: 2,
  name: "Brown Rice",
  description: "Cooked",
  serving_size: "150.00",
  serving_unit: "g",
  calories_per_serving: "110.00",
  protein_g: "2.60",
  carbohydrates_g: "23.00",
  fat_g: "0.90",
  fiber_g: null,
  ...overrides,
});

describe("food record validation and normalization", () => {
  it("normalizes PostgreSQL decimal strings without changing values", () => {
    assert.deepEqual(normalizeFoodRecord(row()), {
      id: 7,
      category_id: 2,
      name: "Brown Rice",
      description: "Cooked",
      serving_size: 150,
      serving_unit: "g",
      calories_per_serving: 110,
      protein_g: 2.6,
      carbohydrates_g: 23,
      fat_g: 0.9,
      fiber_g: null,
    });
  });

  it("rejects blank identity/unit and invalid nutrition values", () => {
    for (const invalid of [
      { name: "  " }, { serving_unit: " " }, { serving_size: "0" },
      { protein_g: "-1" }, { fiber_g: "-0.1" }, { calories_per_serving: "NaN" },
    ]) assert.equal(normalizeFoodRecord(row(invalid)), null);
  });

  it("preserves legitimate catalog names that resemble historical test fixtures", () => {
    assert.equal(normalizeFoodRecord(row({ name: "mp-update-123456" }))?.name, "mp-update-123456");
  });
});
