/**
 * P1 request/response contracts only. These parsers are intended to be called
 * at future Fastify boundaries; this module does not register or activate API
 * routes and contains no persistence/domain services.
 */

export type GoalCategory = "nutrition" | "behavioral" | "practical";
export type GoalAssignmentType = "primary" | "secondary";
export type GoalLifecycleStatus = "active" | "paused" | "completed" | "archived";
export type MeasurementType = "age" | "height" | "weight";
export type PreferenceType = "dietary_choice" | "food_like" | "food_dislike";
export type RecommendationFeedbackCode =
  | "like"
  | "not_interested"
  | "too_expensive"
  | "takes_too_long"
  | "does_not_match_preferences"
  | "already_eaten_recently";
export type ConsentEventType = "granted" | "withdrawn";
export type OnboardingAnswerState = "not_answered" | "answered" | "explicit_none" | "skipped";

export class ContractValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super("Request validation failed");
    this.name = "ContractValidationError";
  }
}

export interface BodyMeasurementRequest {
  measurement_type: MeasurementType;
  value: number;
  unit: "years" | "cm" | "in" | "kg" | "lb";
  observed_at: string;
  corrects_measurement_id?: number;
}

export interface BodyMeasurementResponse extends BodyMeasurementRequest {
  id: number;
  source_code: string;
  provenance: Record<string, unknown>;
  created_at: string;
}

export interface GoalAssignmentRequest {
  goal_code: string;
  goal_category: GoalCategory;
  assignment_type: GoalAssignmentType;
}

export interface GoalLifecycleRequest {
  status: GoalLifecycleStatus;
}

export interface GoalAssignmentResponse extends GoalAssignmentRequest {
  id: number;
  status: GoalLifecycleStatus;
  effective_start_at: string;
  effective_end_at: string | null;
  provenance: string | null;
  created_at: string;
  updated_at: string;
}

export interface NutritionCalculationInputs {
  age: number;
  gender: "male" | "female" | "other";
  height_cm: number;
  weight_kg: number;
  activity_level: "sedentary" | "lightly_active" | "moderately_active" | "very_active" | "extra_active";
  goal: "weight_loss" | "maintenance" | "muscle_gain";
}

export interface NutritionTargetSnapshotResponse {
  id: number;
  primary_goal_code: "weight_loss" | "maintenance" | "muscle_gain";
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

export interface TargetHistoryQuery {
  from?: string;
  to?: string;
}

export interface FoodPreferenceRequest {
  preference_type: PreferenceType;
  preference_code?: string;
  food_id?: number;
  display_value?: string;
}

export interface FoodPreferenceResponse extends FoodPreferenceRequest {
  id: number;
  created_at: string;
  updated_at: string;
}

export interface LifestylePreferenceRequest {
  preference_code: string;
  schema_version: number;
  preference_value: Record<string, unknown>;
}

export interface LifestylePreferencesRequest {
  preferences: LifestylePreferenceRequest[];
}

export interface LifestylePreferenceResponse extends LifestylePreferenceRequest {
  id: number;
  created_at: string;
  updated_at: string;
}

export interface RecommendationFeedbackRequest {
  context_id: string;
  feedback_code: RecommendationFeedbackCode;
}

export interface ExistingFeedbackIdempotencyRecord {
  context_id: string;
  event_type: "set" | "withdraw";
  feedback_code: RecommendationFeedbackCode | null;
}

export interface RecommendationFeedbackResponse extends RecommendationFeedbackRequest {
  id: number;
  event_type: "set" | "withdraw";
  supersedes_feedback_id: number | null;
  created_at: string;
}

export interface ConsentEventRequest {
  purpose_code: string;
  policy_version: string;
  event_type: ConsentEventType;
  source_code: string;
  provenance?: Record<string, unknown>;
}

export interface ConsentEventResponse extends ConsentEventRequest {
  id: number;
  event_at: string;
  created_at: string;
}

export interface ConsentPurposeStatusResponse {
  purpose_code: string;
  current_status: ConsentEventType | "not_recorded";
  latest_event: ConsentEventResponse | null;
}

export interface OnboardingSectionRequest {
  section_code: string;
  answer_state: OnboardingAnswerState;
}

export interface OnboardingProgressRequest {
  flow_code: string;
  flow_version: string;
  current_stage: string;
  status: "in_progress" | "completed";
  sections: OnboardingSectionRequest[];
}

export interface OnboardingProgressResponse extends OnboardingProgressRequest {
  id: number;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

/** Database records are kept distinct from client-facing response objects. */
export interface BodyMeasurementDbRecord extends Omit<BodyMeasurementResponse, "corrects_measurement_id"> {
  user_id: number;
  corrects_measurement_id: number | null;
}

export interface UserGoalDbRecord extends GoalAssignmentResponse {
  user_id: number;
}

export interface NutritionTargetSnapshotDbRecord extends NutritionTargetSnapshotResponse {
  user_id: number;
}

export interface FoodPreferenceDbRecord extends FoodPreferenceResponse {
  user_id: number;
}

export interface UserLifestylePreferenceDbRecord extends LifestylePreferenceResponse {
  user_id: number;
}

export interface RecommendationFeedbackDbRecord extends RecommendationFeedbackResponse {
  user_id: number;
  context_id: string;
  idempotency_key: string;
}

export interface UserConsentDbRecord extends ConsentEventResponse {
  user_id: number;
  idempotency_key: string;
}

export interface OnboardingProgressDbRecord extends OnboardingProgressResponse {
  user_id: number;
}

type UnknownRecord = Record<string, unknown>;

const objectValue = (value: unknown, allowed: readonly string[], required: readonly string[] = []): UnknownRecord => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ContractValidationError(["Body must be a JSON object"]);
  }
  const record = value as UnknownRecord;
  const issues: string[] = [];
  for (const key of Object.keys(record)) if (!allowed.includes(key)) issues.push(`${key} is not allowed`);
  for (const key of required) if (!Object.prototype.hasOwnProperty.call(record, key)) issues.push(`${key} is required`);
  if (issues.length) throw new ContractValidationError(issues);
  return record;
};

const nonEmptyString = (value: unknown, field: string, maxLength = 255): string => {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > maxLength) {
    throw new ContractValidationError([`${field} must be a non-empty string of at most ${maxLength} characters`]);
  }
  return value.trim();
};

const codeValue = (value: unknown, field: string): string => {
  const code = nonEmptyString(value, field, 80);
  if (!/^[a-z][a-z0-9_]{0,79}$/.test(code)) throw new ContractValidationError([`${field} has an invalid code format`]);
  return code;
};

const positiveInteger = (value: unknown, field: string): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new ContractValidationError([`${field} must be a positive integer`]);
  }
  return value;
};

const timestampValue = (value: unknown, field: string): string => {
  const match = typeof value === "string"
    ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value)
    : null;
  if (!match) {
    throw new ContractValidationError([`${field} must be an RFC 3339 timestamp with a timezone`]);
  }
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const offsetHour = offsetHourText === undefined ? 0 : Number(offsetHourText);
  const offsetMinute = offsetMinuteText === undefined ? 0 : Number(offsetMinuteText);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (
    month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]!
    || hour > 23 || minute > 59 || second > 59
    || offsetHour > 23 || offsetMinute > 59
  ) {
    throw new ContractValidationError([`${field} contains an invalid RFC 3339 date, time, or offset component`]);
  }
  const date = new Date(value as string);
  if (!Number.isFinite(date.getTime())) throw new ContractValidationError([`${field} must be a valid timestamp`]);
  return date.toISOString();
};

const dateValue = (value: unknown, field: string): string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ContractValidationError([`${field} must use YYYY-MM-DD`]);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ContractValidationError([`${field} must be a real calendar date`]);
  }
  return value;
};

const uuidValue = (value: unknown, field: string): string => {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new ContractValidationError([`${field} must be a UUID`]);
  }
  return value.toLowerCase();
};

export const parseBodyMeasurementRequest = (input: unknown): BodyMeasurementRequest => {
  const body = objectValue(input, ["measurement_type", "value", "unit", "observed_at", "corrects_measurement_id"], ["measurement_type", "value", "unit", "observed_at"]);
  const measurementType = body.measurement_type;
  const typeUnits: Record<MeasurementType, readonly string[]> = {
    age: ["years"], height: ["cm", "in"], weight: ["kg", "lb"],
  };
  if (typeof measurementType !== "string" || !Object.prototype.hasOwnProperty.call(typeUnits, measurementType)) {
    throw new ContractValidationError(["measurement_type is unsupported"]);
  }
  if (typeof body.value !== "number" || !Number.isFinite(body.value) || body.value <= 0) {
    throw new ContractValidationError(["value must be a finite positive number"]);
  }
  if (typeof body.unit !== "string" || !typeUnits[measurementType as MeasurementType].includes(body.unit)) {
    throw new ContractValidationError(["unit is not valid for measurement_type"]);
  }
  const result: BodyMeasurementRequest = {
    measurement_type: measurementType as MeasurementType,
    value: body.value,
    unit: body.unit as BodyMeasurementRequest["unit"],
    observed_at: timestampValue(body.observed_at, "observed_at"),
  };
  if (body.corrects_measurement_id !== undefined) {
    result.corrects_measurement_id = positiveInteger(body.corrects_measurement_id, "corrects_measurement_id");
  }
  return result;
};

/** Base observation creation must not accept a correction relationship. */
export const parseBodyMeasurementCreateRequest = (input: unknown): BodyMeasurementRequest => {
  const body = objectValue(input, ["measurement_type", "value", "unit", "observed_at"], ["measurement_type", "value", "unit", "observed_at"]);
  return parseBodyMeasurementRequest(body);
};

const APPROVED_NUTRITION_GOALS = new Set(["weight_loss", "maintenance", "muscle_gain"]);

export const parseGoalAssignmentRequest = (input: unknown): GoalAssignmentRequest => {
  const body = objectValue(input, ["goal_code", "goal_category", "assignment_type"], ["goal_code", "goal_category", "assignment_type"]);
  const goalCode = codeValue(body.goal_code, "goal_code");
  if (!["nutrition", "behavioral", "practical"].includes(String(body.goal_category))) {
    throw new ContractValidationError(["goal_category is unsupported"]);
  }
  if (!["primary", "secondary"].includes(String(body.assignment_type))) {
    throw new ContractValidationError(["assignment_type is unsupported"]);
  }
  const category = body.goal_category as GoalCategory;
  const assignment = body.assignment_type as GoalAssignmentType;
  if (assignment === "primary" && (category !== "nutrition" || !APPROVED_NUTRITION_GOALS.has(goalCode))) {
    throw new ContractValidationError(["A primary goal must be one of the supported nutrition goals"]);
  }
  if (assignment === "secondary") {
    throw new ContractValidationError(["No secondary goal codes are approved yet"]);
  }
  return { goal_code: goalCode, goal_category: category, assignment_type: assignment };
};

export const parseGoalLifecycleRequest = (input: unknown): GoalLifecycleRequest => {
  const body = objectValue(input, ["status"], ["status"]);
  if (!["active", "paused", "completed", "archived"].includes(String(body.status))) {
    throw new ContractValidationError(["status is unsupported"]);
  }
  return { status: body.status as GoalLifecycleStatus };
};

export const parseTargetHistoryQuery = (input: unknown): TargetHistoryQuery => {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractValidationError(["Query must be an object"]);
  }
  const query = input as UnknownRecord;
  const issues: string[] = [];
  for (const key of Object.keys(query)) if (key !== "from" && key !== "to") issues.push(`${key} is not allowed`);
  if (issues.length) throw new ContractValidationError(issues);
  const result: TargetHistoryQuery = {};
  if (query.from !== undefined) result.from = dateValue(query.from, "from");
  if (query.to !== undefined) result.to = dateValue(query.to, "to");
  if (result.from && result.to && result.from > result.to) {
    throw new ContractValidationError(["from must be on or before to"]);
  }
  return result;
};

export const parseFoodPreferenceRequest = (input: unknown): FoodPreferenceRequest => {
  const body = objectValue(input, ["preference_type", "preference_code", "food_id", "display_value"], ["preference_type"]);
  if (!["dietary_choice", "food_like", "food_dislike"].includes(String(body.preference_type))) {
    throw new ContractValidationError(["preference_type is unsupported"]);
  }
  const preferenceType = body.preference_type as PreferenceType;
  const code = body.preference_code === undefined ? undefined : codeValue(body.preference_code, "preference_code");
  const foodId = body.food_id === undefined ? undefined : positiveInteger(body.food_id, "food_id");
  const displayValue = body.display_value === undefined ? undefined : nonEmptyString(body.display_value, "display_value");
  if (preferenceType === "dietary_choice" && (!code || foodId !== undefined || displayValue !== undefined)) {
    throw new ContractValidationError(["dietary_choice requires preference_code only"]);
  }
  if (preferenceType !== "dietary_choice" && (code !== undefined || (foodId === undefined && displayValue === undefined) || (foodId !== undefined && displayValue !== undefined))) {
    throw new ContractValidationError(["food likes/dislikes require exactly one of food_id or display_value"]);
  }
  return {
    preference_type: preferenceType,
    ...(code !== undefined ? { preference_code: code } : {}),
    ...(foodId !== undefined ? { food_id: foodId } : {}),
    ...(displayValue !== undefined ? { display_value: displayValue } : {}),
  };
};

export const parseLifestylePreferenceRequest = (input: unknown): LifestylePreferenceRequest => {
  const body = objectValue(input, ["preference_code", "schema_version", "preference_value"], ["preference_code", "schema_version", "preference_value"]);
  const code = codeValue(body.preference_code, "preference_code");
  const schemaVersion = positiveInteger(body.schema_version, "schema_version");
  if (schemaVersion > 32767) {
    throw new ContractValidationError(["schema_version must fit the database SMALLINT range (1–32767)"]);
  }
  if (body.preference_value === null || typeof body.preference_value !== "object" || Array.isArray(body.preference_value)) {
    throw new ContractValidationError(["preference_value must be a JSON object"]);
  }
  return { preference_code: code, schema_version: schemaVersion, preference_value: body.preference_value as Record<string, unknown> };
};

export const parseLifestylePreferencesRequest = (input: unknown): LifestylePreferencesRequest => {
  const body = objectValue(input, ["preferences"], ["preferences"]);
  if (!Array.isArray(body.preferences)) throw new ContractValidationError(["preferences must be an array"]);
  const preferences = body.preferences.map(parseLifestylePreferenceRequest);
  if (new Set(preferences.map((item) => item.preference_code)).size !== preferences.length) {
    throw new ContractValidationError(["preference_code values must be unique within a request"]);
  }
  return { preferences };
};

const FEEDBACK_CODES = new Set<RecommendationFeedbackCode>([
  "like", "not_interested", "too_expensive", "takes_too_long",
  "does_not_match_preferences", "already_eaten_recently",
]);

export const parseRecommendationFeedbackRequest = (input: unknown): RecommendationFeedbackRequest => {
  const body = objectValue(input, ["context_id", "feedback_code"], ["context_id", "feedback_code"]);
  const contextId = uuidValue(body.context_id, "context_id");
  if (typeof body.feedback_code !== "string" || !FEEDBACK_CODES.has(body.feedback_code as RecommendationFeedbackCode)) {
    throw new ContractValidationError(["feedback_code is unsupported"]);
  }
  return { context_id: contextId, feedback_code: body.feedback_code as RecommendationFeedbackCode };
};

/**
 * After looking up (authenticated user, Idempotency-Key), return true only for
 * an exact replay. A false result means the same key was used for a different
 * payload and the caller must return 409 without writing another event.
 */
export const feedbackIdempotencyReplayMatches = (
  existing: ExistingFeedbackIdempotencyRecord,
  request: RecommendationFeedbackRequest,
): boolean => existing.event_type === "set"
  && existing.context_id === request.context_id
  && existing.feedback_code === request.feedback_code;

export const parseIdempotencyKey = (input: unknown): string => uuidValue(input, "Idempotency-Key");

export const parseConsentEventRequest = (input: unknown): ConsentEventRequest => {
  const body = objectValue(input, ["purpose_code", "policy_version", "event_type", "source_code", "provenance"], ["purpose_code", "policy_version", "event_type", "source_code"]);
  if (!["granted", "withdrawn"].includes(String(body.event_type))) {
    throw new ContractValidationError(["event_type must be granted or withdrawn"]);
  }
  let provenance: Record<string, unknown> | undefined;
  if (body.provenance !== undefined) {
    if (body.provenance === null || typeof body.provenance !== "object" || Array.isArray(body.provenance)) {
      throw new ContractValidationError(["provenance must be a JSON object"]);
    }
    provenance = body.provenance as Record<string, unknown>;
  }
  return {
    purpose_code: codeValue(body.purpose_code, "purpose_code"),
    policy_version: nonEmptyString(body.policy_version, "policy_version", 80),
    event_type: body.event_type as ConsentEventType,
    source_code: codeValue(body.source_code, "source_code"),
    ...(provenance !== undefined ? { provenance } : {}),
  };
};

export const parseOnboardingProgressRequest = (input: unknown): OnboardingProgressRequest => {
  const body = objectValue(input, ["flow_code", "flow_version", "current_stage", "status", "sections"], ["flow_code", "flow_version", "current_stage", "status", "sections"]);
  if (!["in_progress", "completed"].includes(String(body.status))) {
    throw new ContractValidationError(["status must be in_progress or completed"]);
  }
  if (!Array.isArray(body.sections)) throw new ContractValidationError(["sections must be an array"]);
  const sections = body.sections.map((section, index): OnboardingSectionRequest => {
    const parsed = objectValue(section, ["section_code", "answer_state"], ["section_code", "answer_state"]);
    if (!["not_answered", "answered", "explicit_none", "skipped"].includes(String(parsed.answer_state))) {
      throw new ContractValidationError([`sections[${index}].answer_state is unsupported`]);
    }
    return {
      section_code: codeValue(parsed.section_code, `sections[${index}].section_code`),
      answer_state: parsed.answer_state as OnboardingAnswerState,
    };
  });
  if (new Set(sections.map((section) => section.section_code)).size !== sections.length) {
    throw new ContractValidationError(["section_code values must be unique within a request"]);
  }
  const status = body.status as "in_progress" | "completed";
  return {
    flow_code: codeValue(body.flow_code, "flow_code"),
    flow_version: nonEmptyString(body.flow_version, "flow_version", 40),
    current_stage: codeValue(body.current_stage, "current_stage"),
    status,
    sections,
  };
};
