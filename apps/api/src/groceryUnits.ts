const UNIT_ALIASES: Record<string, string> = {
  g: "g",
  gm: "g",
  gram: "g",
  grams: "g",
  ml: "ml",
  milliliter: "ml",
  milliliters: "ml",
  millilitre: "ml",
  millilitres: "ml",
  kg: "kg",
  kilogram: "kg",
  kilograms: "kg",
  l: "l",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  pc: "piece",
  pcs: "piece",
  piece: "piece",
  pieces: "piece",
  serving: "serving",
  servings: "serving",
};

const SUPPORTED_CANONICAL_UNITS = new Set(["g", "ml", "kg", "l", "piece", "serving"]);

/**
 * Normalize spelling/case aliases only. This deliberately performs no unit
 * conversion: g and kg remain distinct, as do g and ml.
 */
export const normalizeGroceryUnit = (unit: string): string => {
  const trimmed = unit.trim();
  return UNIT_ALIASES[trimmed.toLowerCase()] ?? trimmed;
};

export const areGroceryUnitsCompatible = (left: string, right: string): boolean =>
  normalizeGroceryUnit(left) === normalizeGroceryUnit(right);

export const isSupportedGroceryUnit = (unit: string): boolean =>
  SUPPORTED_CANONICAL_UNITS.has(normalizeGroceryUnit(unit));
