import type { MealPlanItem } from "./mealPlanService.js";
import { normalizeGroceryUnit } from "./groceryUnits.js";

export interface FoodRequirement {
  food_id: number;
  food_name: string;
  required_quantity: number;
  unit: string;
}

const SERVINGS_SCALE = 10_000n;
const SERVING_SIZE_SCALE = 100n;
const QUANTITY_SCALE = SERVINGS_SCALE * SERVING_SIZE_SCALE;

const toScaledInteger = (value: number, scale: number, label: string): bigint => {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid ${label} in meal plan`);
  }
  const scaled = value * scale;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6) {
    throw new Error(`Invalid precision for ${label} in meal plan`);
  }
  return BigInt(rounded);
};

/** Aggregate a user's already-loaded Stage 7 plan without rounding contributions. */
export const extractFoodRequirements = (items: readonly MealPlanItem[]): FoodRequirement[] => {
  const totals = new Map<string, { food_id: number; food_name: string; unit: string; quantity: bigint }>();

  for (const item of items) {
    if (!Number.isSafeInteger(item.food_id) || item.food_id <= 0) {
      throw new Error("Invalid food ID in meal plan");
    }
    if (typeof item.food_name !== "string" || item.food_name.trim().length === 0) {
      throw new Error(`Missing food name for food ID ${item.food_id}`);
    }
    if (typeof item.food_serving_unit !== "string" || item.food_serving_unit.trim().length === 0) {
      throw new Error(`Missing serving unit for food ID ${item.food_id}`);
    }

    const servings = toScaledInteger(item.servings, Number(SERVINGS_SCALE), "servings");
    const servingSize = toScaledInteger(
      item.food_serving_size,
      Number(SERVING_SIZE_SCALE),
      "food serving size"
    );
    const unit = normalizeGroceryUnit(item.food_serving_unit);
    const key = `${item.food_id}:${unit}`;
    const existing = totals.get(key);
    if (existing && existing.food_name !== item.food_name.trim()) {
      throw new Error(`Inconsistent food name for food ID ${item.food_id}`);
    }

    // Stage 7 stores servings to 4 decimals and food serving sizes to 2.
    // Their product is therefore exact at a 6-decimal quantity scale.
    const contribution = servings * servingSize;
    if (existing) {
      existing.quantity += contribution;
    } else {
      totals.set(key, {
        food_id: item.food_id,
        food_name: item.food_name.trim(),
        unit,
        quantity: contribution,
      });
    }
  }

  return [...totals.values()].map((row) => ({
    food_id: row.food_id,
    food_name: row.food_name,
    required_quantity: Number(row.quantity) / Number(QUANTITY_SCALE),
    unit: row.unit,
  }));
};
