import { parsePositiveQuantity, supportsFoodUnitQuantity, type QuantityMode } from "./servingQuantity";

type Serving = { serving_size: number | string; serving_unit: string };
type Saved = { quantity_value: number | string; quantity_unit: string };

export type MealQuantity = {
  size: number;
  unit: string;
  mode: QuantityMode;
  value: string;
  // A displayed serving fraction may be approximate. Keep the original until typed over.
  originalAmount?: number;
};

const maxAmount = 99_999_999.99; // meal_entries.quantity_value DECIMAL(10,2)

function positiveDecimal(value: unknown): number | null {
  return typeof value === "number" || typeof value === "string"
    ? parsePositiveQuantity(String(value)) : null;
}

export function startMealQuantity(food: Serving, saved?: Saved): MealQuantity | null {
  // PostgreSQL NUMERIC values may arrive as decimal strings on the edit path.
  const size = positiveDecimal(food.serving_size);
  const unit = typeof food.serving_unit === "string" ? food.serving_unit.trim() : "";
  if (!size || size > 999_999.99 || !unit || unit.length > 50) return null;
  if (!saved) return { size, unit, mode: "servings", value: "1" };
  const amount = positiveDecimal(saved.quantity_value);
  if (!amount || amount > maxAmount || saved.quantity_unit?.trim().toLowerCase() !== unit.toLowerCase()) return null;
  return { size, unit: saved.quantity_unit, mode: "food-unit", value: String(amount) };
}

export function typeMealQuantity(draft: MealQuantity, value: string): MealQuantity {
  return { ...draft, value, originalAmount: undefined };
}

export function resolveMealQuantity(draft: MealQuantity): { amount: number } | { error: string } {
  if (draft.originalAmount !== undefined) return { amount: draft.originalAmount };
  const text = draft.value.trim();
  if (draft.mode === "food-unit") {
    const amount = parsePositiveQuantity(text);
    if (!amount) return { error: "Enter a positive quantity with up to two decimal places." };
    if (amount <= maxAmount) return { amount };
  } else {
    if (!/^\d+(?:\.\d{1,4})?$/.test(text) || !Number.isFinite(Number(text)) || Number(text) <= 0) {
      return { error: "Enter positive servings with up to four decimal places." };
    }
    // Multiply in hundredths of a food unit and ten-thousandths of a serving.
    // Reject unrepresentable products instead of rounding nutrition inputs.
    const scaled = Math.round(Number(text) * 10_000) * Math.round(draft.size * 100);
    if (scaled <= maxAmount * 1_000_000) {
      if (scaled % 10_000 !== 0) return { error: `Choose servings that give at most two decimal places in ${draft.unit}.` };
      return { amount: scaled / 1_000_000 };
    }
  }
  return { error: `The maximum quantity is 99,999,999.99 ${draft.unit}.` };
}

export function mealQuantityHint(draft: MealQuantity): string {
  const base = `1 serving = ${draft.size} ${draft.unit}`;
  const result = resolveMealQuantity(draft);
  if ("error" in result) return base;
  const ratio = result.amount / draft.size;
  if (draft.mode === "food-unit") {
    const label = ratio < 0.0001 ? "< 0.0001" : `≈ ${Number(ratio.toFixed(4))}`;
    return `${base} · ${label} servings`;
  }
  const rounded = draft.originalAmount !== undefined && Number(draft.value) !== ratio;
  return `${base} · ${rounded ? "Approximate servings · " : ""}Logging ${result.amount} ${draft.unit}`;
}

export function switchMealQuantity(draft: MealQuantity, mode: QuantityMode): MealQuantity {
  if (mode === draft.mode || !supportsFoodUnitQuantity({ serving_unit: draft.unit })) return draft;
  if (!draft.value.trim()) return { ...draft, mode };
  const result = resolveMealQuantity(draft);
  if ("error" in result) return draft;
  if (mode === "food-unit") return { ...draft, mode, value: String(result.amount), originalAmount: undefined };
  const ratio = result.amount / draft.size;
  const value = ratio < 0.0001 ? ratio.toFixed(8) : String(Number(ratio.toFixed(4)));
  return { ...draft, mode, value, originalAmount: result.amount };
}
