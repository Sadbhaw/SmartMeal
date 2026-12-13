/** Converts inclusive UTC calendar dates into a half-open UTC timestamp range. */
export function buildUtcMeasurementRange(from?: string, to?: string): { fromInclusive: string | null; toExclusive: string | null } {
  const valid = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  if (from && !valid(from)) throw new Error("from must be a valid UTC date");
  if (to && !valid(to)) throw new Error("to must be a valid UTC date");
  if (from && to && from > to) throw new Error("from must be on or before to");
  const start = (value: string) => `${value}T00:00:00.000Z`;
  const nextDay = (value: string) => new Date(Date.parse(start(value)) + 86_400_000).toISOString();
  return { fromInclusive: from ? start(from) : null, toExclusive: to ? nextDay(to) : null };
}

export const isMeasurementCorrectionLeaf = (hasSuccessor: boolean): boolean => !hasSuccessor;
