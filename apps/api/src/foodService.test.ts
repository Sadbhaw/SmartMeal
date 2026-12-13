import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FoodService } from "./foodService.js";
import { Pool } from "pg";

describe("FoodService user-facing data", () => {
  it("normalizes numeric fields and returns foods with fixture-like names", async () => {
    const statements: string[] = [];
    const fakePool = {
      query: async (sql: string) => {
        statements.push(sql);
        return sql.startsWith("SELECT COUNT")
          ? { rows: [{ count: "1" }] }
          : { rows: [{
              id: 3, category_id: 2, category_name: "Rice", name: "mp-update-123456",
              serving_size: "150.00", serving_unit: "g", calories_per_serving: "130.00",
              protein_g: "2.70", carbohydrates_g: "28.00", fat_g: "0.30", fiber_g: "0.40",
            }] };
      },
    } as unknown as Pool;
    const result = await new FoodService(fakePool).searchFoods();
    assert.doesNotMatch(statements[0], /mp-(?:add|update|remove|cross)/);
    assert.equal(result.foods[0].name, "mp-update-123456");
    assert.equal(result.foods[0].serving_size, 150);
    assert.equal(result.foods[0].calories_per_serving, 130);
    assert.equal(result.foods[0].category_name, "Rice");
    assert.equal(result.total, 1);
    const byId = await new FoodService(fakePool).getFoodById(3);
    assert.equal(byId?.name, "mp-update-123456");
  });
});
