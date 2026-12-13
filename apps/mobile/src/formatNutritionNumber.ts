export interface NutritionNumberFormatOptions {
  /** Preserve extra precision for quantities such as servings and food weights. */
  maximumFractionDigits?: 0 | 2;
}

const integerFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const preciseFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** Format API numbers and PostgreSQL DECIMAL strings without masking invalid data. */
export const formatNutritionNumber = (value: unknown, options: NutritionNumberFormatOptions = {}): string => {
  const numericValue =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())
      ? Number(value)
      : Number.NaN;
  if (!Number.isFinite(numericValue)) return "—";

  const maxFractionDigits = options.maximumFractionDigits ?? (Math.abs(numericValue) < 1 && numericValue !== 0 ? 2 : 0);
  return (maxFractionDigits === 0 ? integerFormatter : preciseFormatter).format(numericValue);
};
