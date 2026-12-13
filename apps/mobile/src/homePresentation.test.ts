import assert from "node:assert/strict";
import test from "node:test";
import { formatPlannedFoodNames, formatRecommendationBudgetRationale } from "./homePresentation";

test("planned food summary names the first food and counts additional items", () => {
  assert.equal(formatPlannedFoodNames([]), "");
  assert.equal(formatPlannedFoodNames(["Oatmeal"]), "Oatmeal");
  assert.equal(formatPlannedFoodNames(["Oatmeal", "Berries", "Yogurt"]), "Oatmeal · +2 more");
});

test("recommendation budget rationale separates food calories from remaining calories", () => {
  assert.equal(
    formatRecommendationBudgetRationale("Fits remaining budget: 247.5 of 2319 kcal left.", 247.5, 2319),
    "Adds 248 kcal to your daily plan. You have 2,319 kcal remaining.",
  );
});

test("recommendation budget presentation leaves unrelated or unavailable rationale intact", () => {
  assert.equal(formatRecommendationBudgetRationale("Good source of protein.", 120, 900), "Good source of protein.");
  const legacyRationale = "Fits remaining budget: 247.5 of 2319 kcal left.";
  assert.equal(formatRecommendationBudgetRationale(legacyRationale, 247.5, null), legacyRationale);
});
