import type { BodyMeasurement, MeasurementCreateRequest, MeasurementType, MeasurementUnit } from "./personalizationClientCore";
import { isUtcDate } from "./personalizationClientCore";

export const measurementLabels: Record<MeasurementType, string> = { age: "Age", height: "Height", weight: "Weight" };
export const measurementUnits: Record<MeasurementType, MeasurementUnit[]> = {
  age: ["years"], height: ["cm", "in"], weight: ["kg", "lb"],
};
export const measurementUnitLabels: Record<MeasurementUnit, string> = {
  years: "years", cm: "cm", in: "in", kg: "kg", lb: "lb",
};

export const formatMeasurementValue = (measurement: Pick<BodyMeasurement, "measurement_type" | "value" | "unit">): string =>
  `${measurement.value.toLocaleString("en-US", { maximumFractionDigits: measurement.measurement_type === "age" ? 0 : 2 })} ${measurementUnitLabels[measurement.unit]}`;

export const validateMeasurementValue = (type: MeasurementType, raw: string, unit?: MeasurementUnit): string | null => {
  if (!raw.trim()) return "Enter a value.";
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return "Enter a positive number.";
  if (type === "age" && !Number.isInteger(value)) return "Age must be a whole number of years.";
  const normalized = type === "height" && unit === "in" ? value * 2.54
    : type === "weight" && unit === "lb" ? value / 2.2046226218 : value;
  const max = type === "age" ? 150 : type === "height" ? 300 : 600;
  if (normalized >= max) return "Value is outside the supported measurement range.";
  return null;
};

export const validateUtcDateRange = (from: string, to: string): string | null => {
  if (from && !isUtcDate(from)) return "From must be a valid UTC date (YYYY-MM-DD).";
  if (to && !isUtcDate(to)) return "To must be a valid UTC date (YYYY-MM-DD).";
  if (from && to && from > to) return "From must be on or before To.";
  return null;
};

export const serializeUtcDateTime = (date: string, time: string): string | null => {
  if (!isUtcDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const value = new Date(`${date}T${time}:00.000Z`);
  return Number.isFinite(value.getTime()) && value.toISOString().startsWith(`${date}T${time}:`) ? value.toISOString() : null;
};

export const latestByObservedAt = (measurements: BodyMeasurement[], type: MeasurementType): BodyMeasurement | null =>
  measurements.filter((item) => item.measurement_type === type)
    .reduce<BodyMeasurement | null>((latest, item) => !latest || item.observed_at > latest.observed_at ? item : latest, null);

/** Call only with complete, unfiltered history. */
export const correctionChainLeaves = (completeHistory: BodyMeasurement[]): Set<number> => {
  const superseded = new Set(completeHistory.flatMap((item) => item.corrects_measurement_id === null ? [] : [item.corrects_measurement_id]));
  return new Set(completeHistory.filter((item) => !superseded.has(item.id)).map((item) => item.id));
};

export const correctionRelationships = (measurements: BodyMeasurement[]) => {
  const byId = new Map(measurements.map((item) => [item.id, item]));
  const successors = new Map<number, BodyMeasurement>();
  for (const item of measurements) if (item.corrects_measurement_id !== null) successors.set(item.corrects_measurement_id, item);
  return measurements.map((item) => ({
    measurement: item,
    corrects: item.corrects_measurement_id === null ? null : byId.get(item.corrects_measurement_id) ?? null,
    correctedBy: successors.get(item.id) ?? null,
  }));
};

export const makeMeasurementRequest = (type: MeasurementType, value: number, unit: MeasurementUnit, observedAt: string): MeasurementCreateRequest => ({
  measurement_type: type, value, unit, observed_at: observedAt,
});
