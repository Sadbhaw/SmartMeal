import type { Food } from "./foodService.js";

const parseDbNumber = (value: unknown): number | null => {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/** Normalize PostgreSQL DECIMAL values and reject records with unusable data. */
export const normalizeFoodRecord = (row: Record<string, unknown>): Food | null => {
  const name = typeof row.name === "string" ? row.name.trim() : "";
  const servingUnit = typeof row.serving_unit === "string" ? row.serving_unit.trim() : "";
  const id = parseDbNumber(row.id);
  const categoryId = parseDbNumber(row.category_id);
  const servingSize = parseDbNumber(row.serving_size);
  const calories = parseDbNumber(row.calories_per_serving);
  const protein = parseDbNumber(row.protein_g);
  const carbohydrates = parseDbNumber(row.carbohydrates_g);
  const fat = parseDbNumber(row.fat_g);
  const fiber = row.fiber_g === null ? null : parseDbNumber(row.fiber_g);

  if (
    !Number.isInteger(id) || (id as number) <= 0 ||
    !Number.isInteger(categoryId) || (categoryId as number) <= 0 ||
    !name || !servingUnit ||
    servingSize === null || servingSize <= 0 ||
    calories === null || calories < 0 ||
    protein === null || protein < 0 ||
    carbohydrates === null || carbohydrates < 0 ||
    fat === null || fat < 0 ||
    (row.fiber_g !== null && fiber === null) ||
    (fiber !== null && fiber < 0)
  ) return null;

  return {
    id: id as number,
    category_id: categoryId as number,
    ...(typeof row.category_name === "string" ? { category_name: row.category_name.trim() } : {}),
    name,
    description: typeof row.description === "string" ? row.description : null,
    serving_size: servingSize,
    serving_unit: servingUnit,
    calories_per_serving: calories,
    protein_g: protein,
    carbohydrates_g: carbohydrates,
    fat_g: fat,
    fiber_g: fiber,
  };
};
