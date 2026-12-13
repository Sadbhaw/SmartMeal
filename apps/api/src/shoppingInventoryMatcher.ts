import { isSupportedGroceryUnit, normalizeGroceryUnit } from "./groceryUnits.js";

export interface InventoryQuantityRow {
  food_id: number | null;
  quantity_value: number;
  quantity_unit: string;
}

export interface AggregatedInventory {
  quantities: Map<string, number>;
  unitsByFoodId: Map<number, Set<string>>;
  unsupportedFoodIds: Set<number>;
  unlinkedRowCount: number;
}

export const foodUnitKey = (foodId: number, unit: string): string =>
  `${foodId}:${normalizeGroceryUnit(unit)}`;

/** Aggregate inventory rows without name matching or scale conversion. */
export const aggregateInventoryForMatching = (
  rows: readonly InventoryQuantityRow[]
): AggregatedInventory => {
  const quantities = new Map<string, number>();
  const unitsByFoodId = new Map<number, Set<string>>();
  const unsupportedFoodIds = new Set<number>();
  let unlinkedRowCount = 0;

  for (const row of rows) {
    if (row.food_id === null) {
      unlinkedRowCount += 1;
      continue;
    }
    if (!Number.isSafeInteger(row.food_id) || row.food_id <= 0) continue;
    if (!Number.isFinite(row.quantity_value) || row.quantity_value < 0) {
      unsupportedFoodIds.add(row.food_id);
      continue;
    }
    if (typeof row.quantity_unit !== "string" || !isSupportedGroceryUnit(row.quantity_unit)) {
      unsupportedFoodIds.add(row.food_id);
      continue;
    }

    const unit = normalizeGroceryUnit(row.quantity_unit);
    const units = unitsByFoodId.get(row.food_id) ?? new Set<string>();
    units.add(unit);
    unitsByFoodId.set(row.food_id, units);

    const key = foodUnitKey(row.food_id, unit);
    quantities.set(key, (quantities.get(key) ?? 0) + row.quantity_value);
  }

  return { quantities, unitsByFoodId, unsupportedFoodIds, unlinkedRowCount };
};
