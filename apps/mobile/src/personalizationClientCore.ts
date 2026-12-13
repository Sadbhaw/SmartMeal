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
