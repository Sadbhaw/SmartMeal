export const inventoryStatusBadgeColors = {
  expired: { foreground: "#A83232", background: "#FDECEC" },
  expiring: { foreground: "#8A5700", background: "#FFF4D8" },
  in_stock: { foreground: "#176B4D", background: "#E8F5EF" },
  out_of_stock: { foreground: "#4B5563", background: "#EEF0F1" },
} as const;

const linearize = (channel: number): number => {
  const normalized = channel / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
};

const relativeLuminance = (hexColor: string): number => {
  const hex = hexColor.replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    throw new Error(`Expected a six-digit hex color, received ${hexColor}`);
  }
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
};

export const getContrastRatio = (foreground: string, background: string): number => {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
};

export const createInventoryAccessibleLabel = (
  name: string,
  quantity: number,
  unit: string,
  status: string,
  expiry: string | null,
  notes: string | null,
): string => [
  name,
  `Quantity: ${quantity} ${unit}`,
  `Status: ${status}`,
  expiry ? `Expires: ${expiry}` : null,
  notes ? `Notes: ${notes}` : null,
].filter((part): part is string => part !== null).join(". ");

export const createShoppingCheckboxLabel = (name: string): string =>
  `Mark ${name} as complete`;
