import { ApiRequestError } from "./authenticatedRequest";

export const PRIMARY_GOALS = ["weight_loss", "maintenance", "muscle_gain"] as const;
export type PrimaryGoalCode = typeof PRIMARY_GOALS[number];
export type GoalStatus = "active" | "paused" | "completed" | "archived";
export interface GoalAssignment {
  id: number;
  goal_code: PrimaryGoalCode;
  goal_category: "nutrition";
  assignment_type: "primary";
  status: GoalStatus;
  effective_start_at: string;
  effective_end_at: string | null;
  provenance: unknown;
  created_at: string;
  updated_at: string;
}
export type TargetAvailability = "available" | "unverified_legacy" | "setup_required";
export interface NutritionTargetSnapshot {
  id: number;
  primary_goal_code: PrimaryGoalCode;
  calculation_inputs: Record<string, unknown>;
  calculator_id: string;
  calculator_version: string | null;
  bmr: number;
  maintenance_calories: number;
  target_calories: number;
  target_protein_g: number;
  target_carbohydrates_g: number;
  target_fat_g: number;
  effective_at: string;
  created_at: string;
  reason_code: string;
  source_code: string;
  legacy_unverified: boolean;
  supersedes_snapshot_id: number | null;
}
export interface CurrentTargetResponse {
  target: NutritionTargetSnapshot | null;
  availability: TargetAvailability;
}

export type MeasurementType = "age" | "height" | "weight";
export type MeasurementUnit = "years" | "cm" | "in" | "kg" | "lb";
export interface MeasurementCreateRequest {
  measurement_type: MeasurementType;
  value: number;
  unit: MeasurementUnit;
  observed_at: string;
}
export interface BodyMeasurement {
  id: number;
  measurement_type: MeasurementType;
  value: number;
  unit: MeasurementUnit;
  observed_at: string;
  source_code: string;
  provenance: Record<string, unknown>;
  corrects_measurement_id: number | null;
  created_at: string;
}
export type FoodPreferenceType = "dietary_choice" | "food_like" | "food_dislike";
export interface FoodPreference {
  id: number;
  preference_type: FoodPreferenceType;
  preference_code?: string;
  food_id?: number;
  display_value?: string;
  created_at: string;
  updated_at: string;
}
export type CatalogFoodPreferenceType = "food_like" | "food_dislike";
export interface CatalogFoodPreferenceRequest {
  preference_type: CatalogFoodPreferenceType;
  food_id: number;
}

export interface JsonRequester {
  request<T>(path: string, init?: RequestInit): Promise<T>;
}
interface Envelope<T> { data: T }

export const isUtcDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const record = (value: unknown, label: string): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid ${label} response`);
  return value as Record<string, unknown>;
};
const validIso = (value: unknown, label: string): string => {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) throw new Error(`Invalid ${label} response`);
  return value;
};
const parseGoal = (value: unknown): GoalAssignment => {
  const item = record(value, "goal");
  if (!Number.isSafeInteger(item.id) || !PRIMARY_GOALS.includes(item.goal_code as PrimaryGoalCode)
      || item.goal_category !== "nutrition" || item.assignment_type !== "primary"
      || !["active", "paused", "completed", "archived"].includes(String(item.status))) throw new Error("Invalid goal response");
  return {
    id: item.id as number,
    goal_code: item.goal_code as PrimaryGoalCode,
    goal_category: "nutrition",
    assignment_type: "primary",
    status: item.status as GoalStatus,
    effective_start_at: validIso(item.effective_start_at, "goal"),
    effective_end_at: item.effective_end_at === null ? null : validIso(item.effective_end_at, "goal"),
    provenance: item.provenance ?? null,
    created_at: validIso(item.created_at, "goal"),
    updated_at: validIso(item.updated_at, "goal"),
  };
};
const parseTarget = (value: unknown): NutritionTargetSnapshot => {
  const item = record(value, "target");
  const numeric = ["id", "bmr", "maintenance_calories", "target_calories", "target_protein_g", "target_carbohydrates_g", "target_fat_g"] as const;
  if (!PRIMARY_GOALS.includes(item.primary_goal_code as PrimaryGoalCode)
      || numeric.some((key) => typeof item[key] !== "number" || !Number.isFinite(item[key] as number))
      || !Number.isSafeInteger(item.id)
      || typeof item.calculator_id !== "string" || typeof item.legacy_unverified !== "boolean"
      || (item.calculator_version !== null && typeof item.calculator_version !== "string")
      || (item.supersedes_snapshot_id !== null && !Number.isSafeInteger(item.supersedes_snapshot_id))
      || !item.calculation_inputs || typeof item.calculation_inputs !== "object" || Array.isArray(item.calculation_inputs)
      || typeof item.reason_code !== "string" || typeof item.source_code !== "string") throw new Error("Invalid target response");
  return {
    ...(item as unknown as NutritionTargetSnapshot),
    effective_at: validIso(item.effective_at, "target"),
    created_at: validIso(item.created_at, "target"),
  };
};

const parseMeasurement = (value: unknown): BodyMeasurement => {
  const item = record(value, "measurement");
  const units: Record<MeasurementType, MeasurementUnit[]> = { age: ["years"], height: ["cm", "in"], weight: ["kg", "lb"] };
  if (!Number.isSafeInteger(item.id) || !["age", "height", "weight"].includes(String(item.measurement_type))
      || typeof item.value !== "number" || !Number.isFinite(item.value) || item.value <= 0
      || !units[item.measurement_type as MeasurementType]?.includes(item.unit as MeasurementUnit)
      || (item.corrects_measurement_id !== null && !Number.isSafeInteger(item.corrects_measurement_id))
      || typeof item.source_code !== "string" || !item.provenance || typeof item.provenance !== "object" || Array.isArray(item.provenance)) {
    throw new Error("Invalid measurement response");
  }
  return {
    id: item.id as number,
    measurement_type: item.measurement_type as MeasurementType,
    value: item.value,
    unit: item.unit as MeasurementUnit,
    observed_at: validIso(item.observed_at, "measurement"),
    source_code: item.source_code,
    provenance: item.provenance as Record<string, unknown>,
    corrects_measurement_id: item.corrects_measurement_id as number | null,
    created_at: validIso(item.created_at, "measurement"),
  };
};

const parseFoodPreference = (value: unknown): FoodPreference => {
  const item = record(value, "food preference");
  if (!Number.isSafeInteger(item.id) || (item.id as number) <= 0
      || !["dietary_choice", "food_like", "food_dislike"].includes(String(item.preference_type))) {
    throw new Error("Invalid food preference response");
  }
  const result: FoodPreference = {
    id: item.id as number,
    preference_type: item.preference_type as FoodPreferenceType,
    created_at: validIso(item.created_at, "food preference"),
    updated_at: validIso(item.updated_at, "food preference"),
  };
  if (item.preference_type === "dietary_choice") {
    if (typeof item.preference_code !== "string" || !/^[a-z][a-z0-9_]{0,79}$/.test(item.preference_code)
        || item.food_id !== undefined || item.display_value !== undefined) throw new Error("Invalid dietary preference response");
    result.preference_code = item.preference_code;
  } else {
    const hasFoodId = item.food_id !== undefined;
    const hasDisplayValue = item.display_value !== undefined;
    if (item.preference_code !== undefined || hasFoodId === hasDisplayValue) throw new Error("Invalid food preference response");
    if (hasFoodId) {
      if (!Number.isSafeInteger(item.food_id) || (item.food_id as number) <= 0) throw new Error("Invalid food preference response");
      result.food_id = item.food_id as number;
    } else {
      if (typeof item.display_value !== "string" || !item.display_value.trim() || item.display_value.length > 255) throw new Error("Invalid food preference response");
      result.display_value = item.display_value;
    }
  }
  return result;
};

export function createPersonalizationClient(requester: JsonRequester) {
  const envelope = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const response = await requester.request<Envelope<T>>(path, init);
    return response.data;
  };
  return {
    async getGoals(): Promise<GoalAssignment[]> {
      const data = await envelope<unknown>("/api/profile/goals");
      if (!Array.isArray(data)) throw new Error("Invalid goals response");
      return data.map(parseGoal);
    },
    async assignPrimaryGoal(goalCode: PrimaryGoalCode): Promise<GoalAssignment> {
      if (!PRIMARY_GOALS.includes(goalCode)) throw new Error("Unsupported primary goal");
      const data = await envelope<unknown>("/api/profile/goals", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal_code: goalCode, goal_category: "nutrition", assignment_type: "primary" }),
      });
      return parseGoal(data);
    },
    async setGoalStatus(id: number, status: GoalStatus): Promise<GoalAssignment> {
      const data = await envelope<unknown>(`/api/profile/goals/${id}/status`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
      });
      return parseGoal(data);
    },
    async makePrimary(id: number): Promise<GoalAssignment> {
      return parseGoal(await envelope<unknown>(`/api/profile/goals/${id}/make-primary`, { method: "POST" }));
    },
    async getCurrentTarget(): Promise<CurrentTargetResponse> {
      const data = record(await envelope<unknown>("/api/profile/targets/current"), "current target");
      const availability = data.availability;
      if (!["available", "unverified_legacy", "setup_required"].includes(String(availability))) throw new Error("Invalid target availability response");
      const target = data.target === null ? null : parseTarget(data.target);
      if ((availability === "setup_required") !== (target === null)) throw new Error("Inconsistent target availability response");
      if (target && ((availability === "unverified_legacy") !== target.legacy_unverified)) throw new Error("Inconsistent target verification response");
      return { availability: availability as TargetAvailability, target };
    },
    async getTargetHistory(range: { from?: string; to?: string } = {}): Promise<NutritionTargetSnapshot[]> {
      if (range.from && !isUtcDate(range.from)) throw new Error("from must be a valid UTC date (YYYY-MM-DD)");
      if (range.to && !isUtcDate(range.to)) throw new Error("to must be a valid UTC date (YYYY-MM-DD)");
      if (range.from && range.to && range.from > range.to) throw new Error("from must be on or before to");
      const query = new URLSearchParams();
      if (range.from) query.set("from", range.from);
      if (range.to) query.set("to", range.to);
      const data = await envelope<unknown>(`/api/profile/targets/history${query.size ? `?${query.toString()}` : ""}`);
      if (!Array.isArray(data)) throw new Error("Invalid target history response");
      return data.map(parseTarget);
    },
    async listMeasurements(filters: { measurement_type?: MeasurementType; from?: string; to?: string } = {}): Promise<BodyMeasurement[]> {
      if (filters.from && !isUtcDate(filters.from)) throw new Error("from must be a valid UTC date (YYYY-MM-DD)");
      if (filters.to && !isUtcDate(filters.to)) throw new Error("to must be a valid UTC date (YYYY-MM-DD)");
      if (filters.from && filters.to && filters.from > filters.to) throw new Error("from must be on or before to");
      const query = new URLSearchParams();
      if (filters.measurement_type) query.set("measurement_type", filters.measurement_type);
      if (filters.from) query.set("from", filters.from);
      if (filters.to) query.set("to", filters.to);
      const data = await envelope<unknown>(`/api/profile/measurements${query.size ? `?${query.toString()}` : ""}`);
      if (!Array.isArray(data)) throw new Error("Invalid measurement list response");
      return data.map(parseMeasurement);
    },
    async createMeasurement(input: MeasurementCreateRequest): Promise<BodyMeasurement> {
      const data = await envelope<unknown>("/api/profile/measurements", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      return parseMeasurement(data);
    },
    async correctMeasurement(id: number, input: MeasurementCreateRequest): Promise<BodyMeasurement> {
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Measurement ID must be a positive integer");
      const data = await envelope<unknown>(`/api/profile/measurements/${id}/corrections`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      return parseMeasurement(data);
    },
    async getFoodPreferences(): Promise<FoodPreference[]> {
      const data = await envelope<unknown>("/api/profile/preferences");
      if (!Array.isArray(data)) throw new Error("Invalid food preference list response");
      return data.map(parseFoodPreference);
    },
    async addCatalogFoodPreference(input: CatalogFoodPreferenceRequest): Promise<FoodPreference> {
      if (!(input.preference_type === "food_like" || input.preference_type === "food_dislike")
          || !Number.isSafeInteger(input.food_id) || input.food_id <= 0) throw new Error("Invalid catalog food preference");
      const data = await envelope<unknown>("/api/profile/preferences", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preference_type: input.preference_type, food_id: input.food_id }),
      });
      return parseFoodPreference(data);
    },
    async deleteFoodPreference(id: number): Promise<void> {
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Food preference ID must be a positive integer");
      const response = record(await requester.request<unknown>(`/api/profile/preferences/${id}`, { method: "DELETE" }), "food preference deletion");
      if (response.status !== "success") throw new Error("Invalid food preference deletion response");
    },
  };
}

export const getPersonalizationErrorMessage = (error: unknown): string => {
  if (error instanceof ApiRequestError) {
    if (error.status === 400) return error.message || "Please check the submitted information.";
    if (error.status === 401) return "Your session has expired. Please sign in again.";
    if (error.status === 404) return error.message || "The requested profile item was not found.";
    if (error.status === 409) return error.message || "This change conflicts with the latest server state. Refresh and try again.";
  }
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
};
