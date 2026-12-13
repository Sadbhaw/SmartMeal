/**
 * Stage 6 — Deterministic Meal Recommendation Engine (core).
 *
 * This module is a pure, stateless, deterministic engine. It has NO database,
 * API, or AI dependency: it accepts normalized inputs (Stage 2 nutrition
 * targets, consumed totals, candidate foods, and grocery inventory signals)
 * and returns ranked food recommendations that respect the user's remaining
 * daily nutrition targets.
 *
 * Design rules (documented, deterministic):
 *
 * 1. REMAINING NUTRITION
 *    remaining = target - consumed, rounded to 2 decimals (matches
 *    mealService.getDailyNutritionSummary). Remaining values are NOT clamped
 *    to zero so callers can detect over-consumption (negative remaining).
 *
 * 2. SERVING QUANTITY
 *    - A suggested portion targets a modest share of remaining calories and is
 *      capped using the food's kcal per 100 g/ml plus remaining macro budgets.
 *    - Suggested servings are bounded: MIN_SERVINGS <= servings <= MAX_SERVINGS.
 *    - Servings are snapped to the nearest SERVING_INCREMENT (0.5) so the
 *      quantity is always a clean half-integer multiple of a serving.
 *    - The suggested quantity is the largest valid serving count (<= max,
 *      multiple of the increment) that keeps the food's calories within the
 *      remaining calorie budget, but never below MIN_SERVINGS. If even the
 *      minimum exceeds the budget, the minimum is used (calorie fit is a soft
 *      constraint; validity is hard).
 *    - Nutrition totals are computed from the EXACT suggested quantity using
 *      the same 2-decimal rounding as mealService, so reported totals always
 *      match the returned quantity exactly.
 *
 * 3. HARD CONSTRAINTS (a candidate is excluded if any fails)
 *    - Food data must be finite and non-negative.
 *    - Calories per serving must be > 0 (a zero-calorie food cannot be a
 *      meaningful recommendation and would divide by zero).
 *    - The food must be able to fit within the remaining calorie budget at
 *      the minimum serving (calories * MIN_SERVINGS <= remainingCalories).
 *      If remainingCalories <= 0, no food can be recommended.
 *
 * 4. SCORING (higher is better)
 *    score = 100 * fitScore + 50 * proteinScore + 25 * macroBalanceScore
 *            + 10 * fiberScore + 20 * inventoryBonus
 *    - fitScore (0..1): how well the suggested calories fill the remaining
 *      calorie budget (closer to 100% is better, without overshooting).
 *    - proteinScore (0..1): protein delivered per calorie, normalized against
 *      the best protein density among candidates.
 *    - macroBalanceScore (0..1): how close the food's macro calorie split is
 *      to the user's target macro split (lower deviation = higher score).
 *    - fiberScore (0..1): fiber per serving normalized against the best fiber
 *      density among candidates (0 when no fiber data).
 *    - inventoryBonus (0..1): 1 when the food is in the user's grocery
 *      inventory, else 0. This is a BONUS only (weight 20) — it never
 *      overrides the hard constraints or the primary nutrition fit.
 *
 * 5. RANKING & TIE-BREAKING
 *    Candidates are sorted by score descending. Ties are broken
 *    deterministically by: protein_g descending, then calories_per_serving
 *    ascending, then name ascending, then id ascending — so identical inputs
 *    always produce identical ordering.
 */

export interface NutritionTargets {
  calories: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
}

export interface ConsumedNutrition {
  calories: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
}

export interface RemainingNutrition {
  calories: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
}

/** A candidate food, normalized from the validated food database. */
export interface CandidateFood {
  id: number;
  name: string;
  category_name?: string;
  serving_size: number;
  serving_unit: string;
  calories_per_serving: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
  fiber_g: number | null;
}

/** A grocery inventory signal. Only items with a verified food_id are used. */
export interface InventorySignal {
  food_id: number | null;
  name: string;
}

export interface RecommendationInput {
  targets: NutritionTargets;
  consumed: ConsumedNutrition;
  candidates: CandidateFood[];
  inventory: InventorySignal[];
}

export interface Recommendation {
  food: CandidateFood;
  suggested_servings: number;
  suggested_quantity: number;
  quantity_unit: string;
  nutrition: {
    calories: number;
    protein_g: number;
    carbohydrates_g: number;
    fat_g: number;
    fiber_g: number | null;
  };
  score: number;
  in_inventory: boolean;
  rationale: string;
}

export interface RecommendationResult {
  remaining: RemainingNutrition;
  recommendations: Recommendation[];
}

// Absolute safety bounds. Food-specific limits below normally produce smaller
// portions; MAX_SERVINGS is never used as the default quantity.
export const MIN_SERVINGS = 0.5;
export const MAX_SERVINGS = 4;
export const SERVING_INCREMENT = 0.5;
const MAX_PORTION_CALORIES = 400;
const MIN_PORTION_CALORIES = 150;
const PORTION_REMAINING_CALORIE_FRACTION = 0.2;
const MACRO_PORTION_FRACTION = 0.4;

// Scoring weights (see module docs).
const WEIGHT_FIT = 100;
const WEIGHT_PROTEIN = 50;
const WEIGHT_MACRO = 25;
const WEIGHT_FIBER = 10;
const WEIGHT_INVENTORY = 20;

// Macro calorie densities (Atwater factors), used for macro-balance scoring.
const CAL_PER_PROTEIN = 4;
const CAL_PER_CARBS = 4;
const CAL_PER_FAT = 9;

const round2 = (n: number): number => Math.round(n * 100) / 100;

const isFiniteNumber = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);

/**
 * remaining = target - consumed, rounded to 2 decimals. Not clamped so
 * over-consumption (negative remaining) is visible to callers.
 */
export function calculateRemainingNutrition(
  targets: NutritionTargets,
  consumed: ConsumedNutrition
): RemainingNutrition {
  return {
    calories: round2(targets.calories - consumed.calories),
    protein_g: round2(targets.protein_g - consumed.protein_g),
    carbohydrates_g: round2(targets.carbohydrates_g - consumed.carbohydrates_g),
    fat_g: round2(targets.fat_g - consumed.fat_g),
  };
}

/**
 * Returns true when the candidate food has valid, usable data. A food is
 * invalid if any nutrition/serving value is non-finite or negative, or if
 * calories_per_serving is not strictly positive.
 */
export function validateCandidate(food: CandidateFood): boolean {
  const numericFields = [
    food.id,
    food.serving_size,
    food.calories_per_serving,
    food.protein_g,
    food.carbohydrates_g,
    food.fat_g,
  ];
  for (const value of numericFields) {
    if (!isFiniteNumber(value) || value < 0) return false;
  }
  if (food.fiber_g !== null && (!isFiniteNumber(food.fiber_g) || food.fiber_g < 0)) {
    return false;
  }
  if (food.calories_per_serving <= 0) return false;
  if (food.serving_size <= 0) return false;
  if (typeof food.serving_unit !== "string" || food.serving_unit.trim().length === 0) return false;
  if (typeof food.name !== "string" || food.name.trim().length === 0) return false;
  return true;
}

/**
 * Derive a food-specific portion from its physical serving size, energy
 * density, and the user's remaining calorie/macro budgets.
 */
export function calculateSuggestedServings(
  food: CandidateFood,
  remaining: RemainingNutrition
): number {
  const isMassOrVolumeServing = ["g", "ml"].includes(food.serving_unit.trim().toLowerCase());
  const energyDensity = isMassOrVolumeServing
    ? (food.calories_per_serving / food.serving_size) * 100
    : null;
  const densityLimit = energyDensity === null ? MAX_SERVINGS : energyDensity >= 400 ? 1
    : energyDensity >= 250 ? 1.5
    : energyDensity >= 150 ? 2
    : energyDensity >= 80 ? 3
    : MAX_SERVINGS;
  const categoryLimits: Record<string, number> = {
    "nuts & seeds": 1,
    snacks: 1.5,
    fruits: 2,
    rice: 2,
    "meat & fish": 2,
    dairy: 2,
    beverages: 2,
    "grains & cereals": 2.5,
    "roti & breads": 2,
    "dal & legumes": 2.5,
    vegetables: 4,
  };
  const categoryLimit = food.category_name
    ? categoryLimits[food.category_name.trim().toLowerCase()] ?? MAX_SERVINGS
    : MAX_SERVINGS;
  const physicalQuantityLimit = isMassOrVolumeServing
    ? Math.max(MIN_SERVINGS, 250 / food.serving_size)
    : MAX_SERVINGS;
  const macros = [
    [food.protein_g, remaining.protein_g],
    [food.carbohydrates_g, remaining.carbohydrates_g],
    [food.fat_g, remaining.fat_g],
  ] as const;
  const macroLimit = macros.reduce((limit, [perServing, budget]) =>
    perServing > 0 ? Math.min(limit, (Math.max(0, budget) * MACRO_PORTION_FRACTION) / perServing) : limit,
  MAX_SERVINGS);
  const targetPortionCalories = Math.min(
    MAX_PORTION_CALORIES,
    Math.max(MIN_PORTION_CALORIES, remaining.calories * PORTION_REMAINING_CALORIE_FRACTION)
  );
  const targetServings = targetPortionCalories / food.calories_per_serving;
  const maxServings = Math.min(
    MAX_SERVINGS,
    categoryLimit,
    physicalQuantityLimit,
    densityLimit,
    remaining.calories / food.calories_per_serving,
    macroLimit,
    targetServings
  );
  // Snap down so the result respects the calorie target and food-specific cap.
  const steps = Math.floor(Math.max(0, maxServings) / SERVING_INCREMENT + 1e-9);
  const snapped = round2(steps * SERVING_INCREMENT);
  return Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, snapped));
}

/**
 * Compute the nutrition totals for a given serving count, using the same
 * 2-decimal rounding as mealService so totals always match the quantity.
 */
export function computeNutritionForServings(
  food: CandidateFood,
  servings: number
): Recommendation["nutrition"] {
  return {
    calories: round2(food.calories_per_serving * servings),
    protein_g: round2(food.protein_g * servings),
    carbohydrates_g: round2(food.carbohydrates_g * servings),
    fat_g: round2(food.fat_g * servings),
    fiber_g: food.fiber_g === null ? null : round2(food.fiber_g * servings),
  };
}

/**
 * Macro calorie split of a food, as fractions of its total calories.
 * Returns null when the food has no meaningful calorie content.
 */
function macroSplit(food: CandidateFood): { protein: number; carbs: number; fat: number } | null {
  const total =
    food.protein_g * CAL_PER_PROTEIN +
    food.carbohydrates_g * CAL_PER_CARBS +
    food.fat_g * CAL_PER_FAT;
  if (total <= 0) return null;
  return {
    protein: (food.protein_g * CAL_PER_PROTEIN) / total,
    carbs: (food.carbohydrates_g * CAL_PER_CARBS) / total,
    fat: (food.fat_g * CAL_PER_FAT) / total,
  };
}

/**
 * Target macro calorie split, as fractions of total target calories.
 * Returns null when targets have no meaningful calorie content.
 */
function targetMacroSplit(targets: NutritionTargets): { protein: number; carbs: number; fat: number } | null {
  const total =
    targets.protein_g * CAL_PER_PROTEIN +
    targets.carbohydrates_g * CAL_PER_CARBS +
    targets.fat_g * CAL_PER_FAT;
  if (total <= 0) return null;
  return {
    protein: (targets.protein_g * CAL_PER_PROTEIN) / total,
    carbs: (targets.carbohydrates_g * CAL_PER_CARBS) / total,
    fat: (targets.fat_g * CAL_PER_FAT) / total,
  };
}

interface ScoredCandidate {
  food: CandidateFood;
  suggested_servings: number;
  suggested_quantity: number;
  nutrition: Recommendation["nutrition"];
  in_inventory: boolean;
  score: number;
}

/**
 * Main entry point. Pure and deterministic: identical inputs always produce
 * identical output (including ordering).
 */
export function recommendFoods(input: RecommendationInput): RecommendationResult {
  const remaining = calculateRemainingNutrition(input.targets, input.consumed);

  // If there is no calorie budget left, no food can be recommended.
  if (remaining.calories <= 0) {
    return { remaining, recommendations: [] };
  }

  const inventoryFoodIds = new Set<number>();
  for (const item of input.inventory) {
    if (item.food_id !== null && Number.isFinite(item.food_id)) {
      inventoryFoodIds.add(item.food_id);
    }
  }

  // Keep only valid candidates that can fit within the remaining calorie
  // budget at the minimum serving (hard constraint).
  const validCandidates = input.candidates.filter(
    (food) =>
      validateCandidate(food) &&
      food.calories_per_serving * MIN_SERVINGS <= remaining.calories &&
      food.protein_g * MIN_SERVINGS <= remaining.protein_g &&
      food.carbohydrates_g * MIN_SERVINGS <= remaining.carbohydrates_g &&
      food.fat_g * MIN_SERVINGS <= remaining.fat_g
  );

  if (validCandidates.length === 0) {
    return { remaining, recommendations: [] };
  }

  // Precompute normalization denominators (best protein density, best fiber
  // density) and the target macro split.
  const bestProteinDensity = validCandidates.reduce(
    (best, food) => Math.max(best, food.protein_g / food.calories_per_serving),
    0
  );
  const bestFiberDensity = validCandidates.reduce(
    (best, food) => Math.max(best, (food.fiber_g ?? 0) / food.calories_per_serving),
    0
  );
  const targetSplit = targetMacroSplit(input.targets);

  const scored: ScoredCandidate[] = validCandidates.map((food) => {
    const suggested_servings = calculateSuggestedServings(food, remaining);
    const suggested_quantity = round2(suggested_servings * food.serving_size);
    const nutrition = computeNutritionForServings(food, suggested_servings);
    const in_inventory = inventoryFoodIds.has(food.id);

    // fitScore: how well the suggested calories fill the remaining budget.
    const fitScore = Math.min(1, nutrition.calories / remaining.calories);

    // proteinScore: protein per calorie, normalized against the best.
    const proteinDensity = food.protein_g / food.calories_per_serving;
    const proteinScore =
      bestProteinDensity > 0 ? proteinDensity / bestProteinDensity : 0;

    // macroBalanceScore: 1 - normalized deviation from the target split.
    let macroBalanceScore = 0;
    if (targetSplit) {
      const split = macroSplit(food);
      if (split) {
        const deviation =
          Math.abs(split.protein - targetSplit.protein) +
          Math.abs(split.carbs - targetSplit.carbs) +
          Math.abs(split.fat - targetSplit.fat);
        // Max possible deviation is 2 (one macro at 0, another at 1).
        macroBalanceScore = Math.max(0, 1 - deviation / 2);
      }
    }

    // fiberScore: fiber per calorie, normalized against the best.
    const fiberDensity = (food.fiber_g ?? 0) / food.calories_per_serving;
    const fiberScore = bestFiberDensity > 0 ? fiberDensity / bestFiberDensity : 0;

    const score = round2(
      WEIGHT_FIT * fitScore +
        WEIGHT_PROTEIN * proteinScore +
        WEIGHT_MACRO * macroBalanceScore +
        WEIGHT_FIBER * fiberScore +
        WEIGHT_INVENTORY * (in_inventory ? 1 : 0)
    );

    return {
      food,
      suggested_servings,
      suggested_quantity,
      nutrition,
      in_inventory,
      score,
    };
  });

  // Deterministic sort: score desc, then protein desc, then calories asc,
  // then name asc, then id asc.
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.food.protein_g !== a.food.protein_g) return b.food.protein_g - a.food.protein_g;
    if (a.food.calories_per_serving !== b.food.calories_per_serving) {
      return a.food.calories_per_serving - b.food.calories_per_serving;
    }
    if (a.food.name !== b.food.name) return a.food.name < b.food.name ? -1 : 1;
    return a.food.id - b.food.id;
  });

  const recommendations: Recommendation[] = scored.map((c) => ({
    food: c.food,
    suggested_servings: c.suggested_servings,
    suggested_quantity: c.suggested_quantity,
    quantity_unit: c.food.serving_unit,
    nutrition: c.nutrition,
    score: c.score,
    in_inventory: c.in_inventory,
    rationale: buildRationale(c, remaining),
  }));

  return { remaining, recommendations };
}

/**
 * Build a deterministic, human-readable rationale string. This is the
 * always-present deterministic rationale (the optional AI explanation layer
 * from the roadmap is a separate, non-blocking enhancement and is NOT part of
 * this engine).
 */
function buildRationale(
  candidate: ScoredCandidate,
  remaining: RemainingNutrition
): string {
  const parts: string[] = [];
  parts.push(
    `Fits remaining budget: ${candidate.nutrition.calories} of ${remaining.calories} kcal left.`
  );
  parts.push(
    `Adds ${candidate.nutrition.protein_g}g protein, ${candidate.nutrition.carbohydrates_g}g carbs, ${candidate.nutrition.fat_g}g fat.`
  );
  if (candidate.nutrition.fiber_g !== null) {
    parts.push(`${candidate.nutrition.fiber_g}g fiber.`);
  }
  if (candidate.in_inventory) {
    parts.push("You already have this in your groceries.");
  }
  return parts.join(" ");
}
