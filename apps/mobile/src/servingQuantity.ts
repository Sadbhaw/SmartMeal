import { Food } from "./foodClient";

export type QuantityMode = "servings" | "food-unit";

export const supportsFoodUnitQuantity = (food: Pick<Food, "serving_unit">): boolean =>
  ["g", "ml"].includes(food.serving_unit.trim().toLowerCase());

/** Convert an amount in this food's own g/ml unit to persisted base servings. */
export const quantityToServings = (
  amount: number,
  servingSize: number
): number | null => {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(servingSize) || servingSize <= 0) {
    return null;
  }
  const servings = Math.round((amount / servingSize) * 10_000) / 10_000;
  return Number.isFinite(servings) && servings > 0 ? servings : null;
};

/** Convert base servings to the food-specific mass/volume quantity for display. */
export const servingsToFoodQuantity = (servings: number, servingSize: number): number | null => {
  if (!Number.isFinite(servings) || servings <= 0 || !Number.isFinite(servingSize) || servingSize <= 0) {
    return null;
  }
  return Math.round(servings * servingSize * 100) / 100;
};

export const formatFoodQuantity = (value: number): string =>
  Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "—";

export const parsePositiveQuantity = (value: string): number | null => {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
};

/** Convert between display modes while keeping the represented food amount. */
export const convertQuantityMode = (
  currentMode: QuantityMode,
  nextMode: QuantityMode,
  servingsValue: string,
  foodQuantityValue: string,
  servingSize: number,
): { servingsValue: string; foodQuantityValue: string } | null => {
  if (currentMode === nextMode) return { servingsValue, foodQuantityValue };
  if (nextMode === "food-unit") {
    const servings = Number(servingsValue);
    if (!Number.isFinite(servings) || servings <= 0) return null;
    const amount = servingsToFoodQuantity(servings, servingSize);
    return amount === null ? null : { servingsValue, foodQuantityValue: String(amount) };
  }
  const amount = parsePositiveQuantity(foodQuantityValue);
  const servings = amount === null ? null : quantityToServings(amount, servingSize);
  return servings === null ? null : { servingsValue: String(servings), foodQuantityValue };
};

/** Resolve the current display value to the servings value used by the API. */
export const resolveQuantityServings = (
  mode: QuantityMode,
  servingsValue: string,
  foodQuantityValue: string,
  servingSize: number,
): number | null => {
  if (mode === "servings") {
    const value = Number(servingsValue);
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  const amount = parsePositiveQuantity(foodQuantityValue);
  return amount === null ? null : quantityToServings(amount, servingSize);
};
