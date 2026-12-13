export const canGenerateShoppingSnapshot = (unresolvedCount: number): boolean =>
  Number.isInteger(unresolvedCount) && unresolvedCount === 0;

export const isValidPurchaseQuantity = (value: string): boolean => {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(trimmed)) return false;
  const quantity = Number(trimmed);
  return Number.isFinite(quantity) && quantity > 0 && Number.isSafeInteger(Math.round(quantity * 1_000_000));
};

export const formatShoppingQuantity = (value: number, unit: string): string => {
  if (!Number.isFinite(value)) return `Unavailable${unit ? ` ${unit}` : ""}`;
  const formatted = value.toFixed(6).replace(/(?:\.0+|(?:(\.\d*?)0+))$/, "$1");
  return `${formatted}${unit ? ` ${unit}` : ""}`;
};
