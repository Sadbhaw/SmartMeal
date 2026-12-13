import { isSupportedGroceryUnit, normalizeGroceryUnit } from "./groceryUnits.js";
import { foodUnitKey, type AggregatedInventory } from "./shoppingInventoryMatcher.js";
import type { FoodRequirement } from "./shoppingRequirements.js";

export type ShoppingMatchStatus =
  | "missing"
  | "partially_available"
  | "fully_available"
  | "unresolved";

export interface ShoppingComparisonRow extends FoodRequirement {
  available_quantity: number | null;
  known_compatible_quantity: number;
  missing_quantity: number | null;
  status: ShoppingMatchStatus;
  unresolved_reasons: string[];
}

export interface ShoppingComparisonSummary {
  requirement_count: number;
  purchase_required_count: number;
  fully_available_count: number;
  unresolved_count: number;
  unlinked_inventory_count: number;
}

const toMicrounits = (value: number): number | null => {
  if (!Number.isFinite(value) || value < 0) return null;
  const scaled = value * 1_000_000;
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded)) return null;
  return Math.abs(scaled - rounded) < 1e-5 ? rounded : null;
};

export const compareRequirementsWithInventory = (
  requirements: readonly FoodRequirement[],
  inventory: AggregatedInventory
): { rows: ShoppingComparisonRow[]; summary: ShoppingComparisonSummary } => {
  const rows = requirements.map((requirement): ShoppingComparisonRow => {
    const reasons: string[] = [];
    const canonicalUnit = normalizeGroceryUnit(requirement.unit);
    const required = toMicrounits(requirement.required_quantity);

    if (!isSupportedGroceryUnit(requirement.unit)) reasons.push("unsupported_requirement_unit");
    if (required === null || required <= 0) reasons.push("invalid_requirement_quantity");

    const availableUnits = inventory.unitsByFoodId.get(requirement.food_id) ?? new Set<string>();
    const hasIncompatibleRows = [...availableUnits].some((unit) => unit !== canonicalUnit);
    if (hasIncompatibleRows) reasons.push("incompatible_inventory_unit");
    if (inventory.unsupportedFoodIds.has(requirement.food_id)) reasons.push("unsupported_inventory_unit");

    const matchingValue = inventory.quantities.get(foodUnitKey(requirement.food_id, canonicalUnit)) ?? 0;
    const matchingMicrounits = toMicrounits(matchingValue);
    if (matchingMicrounits === null) reasons.push("invalid_inventory_quantity");

    const knownCompatible = matchingMicrounits === null ? 0 : matchingMicrounits;
    if (reasons.length > 0 || required === null || required <= 0) {
      return {
        ...requirement,
        available_quantity: null,
        known_compatible_quantity: knownCompatible / 1_000_000,
        missing_quantity: null,
        status: "unresolved",
        unresolved_reasons: reasons,
      };
    }

    const missing = Math.max(required - knownCompatible, 0);
    let status: ShoppingMatchStatus = "missing";
    if (missing === 0) status = "fully_available";
    else if (knownCompatible > 0) status = "partially_available";

    return {
      ...requirement,
      available_quantity: knownCompatible / 1_000_000,
      known_compatible_quantity: knownCompatible / 1_000_000,
      missing_quantity: missing / 1_000_000,
      status,
      unresolved_reasons: [],
    };
  });

  const summary = {
    requirement_count: rows.length,
    purchase_required_count: rows.filter((row) => row.status === "missing" || row.status === "partially_available").length,
    fully_available_count: rows.filter((row) => row.status === "fully_available").length,
    unresolved_count: rows.filter((row) => row.status === "unresolved").length,
    unlinked_inventory_count: inventory.unlinkedRowCount,
  };
  return { rows, summary };
};
