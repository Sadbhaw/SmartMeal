import type { Pool } from "pg";
import type {
  BodyMeasurementRequest,
  ConsentEventRequest,
  FoodPreferenceRequest,
  GoalAssignmentRequest,
  GoalLifecycleRequest,
  LifestylePreferenceRequest,
  OnboardingProgressRequest,
  RecommendationFeedbackRequest,
} from "./personalizationContracts.js";
import { calculateNutritionTargets, type NutritionProfile } from "./nutrition.js";
import { ProfileService } from "./profileService.js";
import { NutritionTargetService } from "./nutritionTargetService.js";
import { withTransaction } from "./transactions.js";
import { buildUtcMeasurementRange, isMeasurementCorrectionLeaf } from "./measurementDateRange.js";

export class PersonalizationError extends Error {
  constructor(message: string, readonly statusCode: number, readonly code: string) {
    super(message);
    this.name = "PersonalizationError";
  }
}

const APPROVED_CONSENT_PURPOSES = ["personalization", "ai_provider_sharing"] as const;
const MEASUREMENT_SOURCE = "profile_api";

const safeMeasurement = (row: Record<string, any>) => ({
  id: Number(row.id),
  measurement_type: row.measurement_type,
  value: Number(row.value),
  unit: row.unit,
  observed_at: new Date(row.observed_at).toISOString(),
  source_code: row.source_code,
  provenance: row.provenance ?? {},
  corrects_measurement_id: row.corrects_measurement_id === null ? null : Number(row.corrects_measurement_id),
  created_at: new Date(row.created_at).toISOString(),
});

const safeGoal = (row: Record<string, any>) => ({
  id: Number(row.id),
  goal_code: row.goal_code,
  goal_category: row.goal_category,
  assignment_type: row.assignment_type,
  status: row.status,
  effective_start_at: new Date(row.effective_start_at).toISOString(),
  effective_end_at: row.effective_end_at ? new Date(row.effective_end_at).toISOString() : null,
  provenance: row.provenance ?? null,
  created_at: new Date(row.created_at).toISOString(),
  updated_at: new Date(row.updated_at).toISOString(),
});

const safePreference = (row: Record<string, any>) => ({
  id: Number(row.id),
  preference_type: row.preference_type,
  ...(row.preference_code ? { preference_code: row.preference_code } : {}),
  ...(row.food_id === null ? {} : { food_id: Number(row.food_id) }),
  ...(row.display_value ? { display_value: row.display_value } : {}),
  created_at: new Date(row.created_at).toISOString(),
  updated_at: new Date(row.updated_at).toISOString(),
});

const safeLifestyle = (row: Record<string, any>) => ({
  id: Number(row.id),
  preference_code: row.preference_code,
  schema_version: Number(row.schema_version),
  preference_value: row.preference_value,
  created_at: new Date(row.created_at).toISOString(),
  updated_at: new Date(row.updated_at).toISOString(),
});

const safeConsentEvent = (row: Record<string, any>) => ({
  id: Number(row.id),
  purpose_code: row.purpose_code,
  policy_version: row.policy_version,
  event_type: row.event_type,
  source_code: row.source_code,
  event_at: new Date(row.event_at).toISOString(),
  created_at: new Date(row.created_at).toISOString(),
});

export class PersonalizationService {
  private readonly profiles: ProfileService;
  private readonly targets: NutritionTargetService;

  constructor(private readonly pool: Pool) {
    this.profiles = new ProfileService(pool);
    this.targets = new NutritionTargetService(pool);
  }

  async listMeasurements(userId: number, filters: { measurement_type?: string; from?: string; to?: string } = {}) {
    const range = buildUtcMeasurementRange(filters.from, filters.to);
    const result = await this.pool.query(
      `SELECT * FROM body_measurements
       WHERE user_id = $1
         AND ($2::varchar IS NULL OR measurement_type = $2)
         AND ($3::timestamptz IS NULL OR observed_at >= $3::timestamptz)
         AND ($4::timestamptz IS NULL OR observed_at < $4::timestamptz)
       ORDER BY observed_at DESC, id DESC`,
      [userId, filters.measurement_type ?? null, range.fromInclusive, range.toExclusive],
    );
    return result.rows.map(safeMeasurement);
  }

  async createMeasurement(userId: number, input: BodyMeasurementRequest, correctionId?: number) {
    const observedAt = new Date(input.observed_at);
    if (observedAt.getTime() > Date.now()) throw new PersonalizationError("Future measurements are not supported", 400, "future_measurement");
    const normalizedValue = input.measurement_type === "height" && input.unit === "in" ? input.value * 2.54
      : input.measurement_type === "weight" && input.unit === "lb" ? input.value / 2.2046226218
        : input.value;
    const max = input.measurement_type === "age" ? 150 : input.measurement_type === "height" ? 300 : 600;
    if (normalizedValue <= 0 || normalizedValue >= max) {
      throw new PersonalizationError("Measurement value is outside the supported range", 400, "measurement_out_of_range");
    }
    try {
      return await withTransaction(this.pool, async (client) => {
        if (correctionId !== undefined) {
          const original = await client.query(
            "SELECT id, measurement_type FROM body_measurements WHERE id = $1 AND user_id = $2 FOR UPDATE",
            [correctionId, userId],
          );
          if (!original.rows[0]) throw new PersonalizationError("Measurement not found", 404, "not_found");
          if (original.rows[0].measurement_type !== input.measurement_type) {
            throw new PersonalizationError("Correction must keep the original measurement type", 400, "correction_type_mismatch");
          }
          const successor = await client.query(
            "SELECT 1 FROM body_measurements WHERE user_id = $1 AND corrects_measurement_id = $2 LIMIT 1",
            [userId, correctionId],
          );
          if (!isMeasurementCorrectionLeaf(successor.rows.length > 0)) {
            throw new PersonalizationError("Measurement already has a correction", 409, "correction_conflict");
          }
        }
        const result = await client.query(
          `INSERT INTO body_measurements (
             user_id, measurement_type, value, unit, observed_at, source_code, provenance, corrects_measurement_id
           ) VALUES ($1,$2,$3,$4,$5,$6,'{}'::jsonb,$7) RETURNING *`,
          [userId, input.measurement_type, input.value, input.unit, observedAt.toISOString(), MEASUREMENT_SOURCE, correctionId ?? null],
        );
        return safeMeasurement(result.rows[0]);
      });
    } catch (error) {
      if (correctionId !== undefined && (error as { code?: string }).code === "23505") {
        throw new PersonalizationError("Measurement already has a correction", 409, "correction_conflict");
      }
      throw error;
    }
  }

  async listGoals(userId: number) {
    const result = await this.pool.query(
      `SELECT id, goal_code, goal_category, assignment_type, status, effective_start_at,
              effective_end_at, provenance, created_at, updated_at
       FROM user_goals WHERE user_id = $1 ORDER BY effective_start_at DESC, id DESC`,
      [userId],
    );
    return result.rows.map(safeGoal);
  }

  async createGoalAssignment(userId: number, request: GoalAssignmentRequest) {
    if (request.assignment_type !== "primary" || request.goal_category !== "nutrition") {
      throw new PersonalizationError("Secondary goals are not approved", 400, "unsupported_goal");
    }
    const existingProfile = await this.profiles.getProfile(userId);
    if (existingProfile) {
      await this.profiles.updateProfile(userId, { goal: request.goal_code as NutritionProfile["goal"] });
      const active = (await this.listGoals(userId)).find((goal) => goal.status === "active" && goal.assignment_type === "primary");
      return active ?? null;
    }
    return withTransaction(this.pool, async (client) => {
      await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
      const profile = await client.query("SELECT user_id FROM user_profiles WHERE user_id = $1", [userId]);
      if (profile.rows[0]) throw new PersonalizationError("Profile changed concurrently; retry the goal update", 409, "profile_conflict");
      const catalog = await client.query(
        `SELECT code FROM goal_catalog WHERE code=$1 AND category='nutrition' AND target_calculation_supported=TRUE`,
        [request.goal_code],
      );
      if (!catalog.rows[0]) throw new PersonalizationError("Goal is not approved", 400, "unsupported_goal");
      const current = await client.query(
        `SELECT * FROM user_goals WHERE user_id=$1 AND assignment_type='primary'
         AND goal_category='nutrition' AND status='active' FOR UPDATE`,
        [userId],
      );
      if (current.rows[0]?.goal_code === request.goal_code) return safeGoal(current.rows[0]);
      if (current.rows[0]) {
        await client.query(
          `UPDATE user_goals SET status='completed',
           effective_end_at=GREATEST(clock_timestamp(),effective_start_at+INTERVAL '1 microsecond'),updated_at=CURRENT_TIMESTAMP
           WHERE id=$1 AND user_id=$2`, [current.rows[0].id, userId],
        );
      }
      const inserted = await client.query(
        `INSERT INTO user_goals(user_id,goal_code,goal_category,assignment_type,status,provenance)
         VALUES($1,$2,'nutrition','primary','active','goal_api') RETURNING *`,
        [userId, request.goal_code],
      );
      return safeGoal(inserted.rows[0]);
    });
  }

  async makePrimary(userId: number, goalId: number) {
    const found = await this.pool.query(
      `SELECT goal_code,goal_category,assignment_type FROM user_goals WHERE id=$1 AND user_id=$2`, [goalId, userId],
    );
    const row = found.rows[0];
    if (!row) throw new PersonalizationError("Goal not found", 404, "not_found");
    if (row.goal_category !== "nutrition" || row.assignment_type !== "primary") {
      throw new PersonalizationError("Goal is not an approved primary nutrition goal", 400, "unsupported_goal");
    }
    return this.createGoalAssignment(userId, { goal_code: row.goal_code, goal_category: "nutrition", assignment_type: "primary" });
  }

  async setGoalStatus(userId: number, goalId: number, request: GoalLifecycleRequest) {
    const current = await this.pool.query("SELECT * FROM user_goals WHERE id=$1 AND user_id=$2", [goalId, userId]);
    const row = current.rows[0];
    if (!row) throw new PersonalizationError("Goal not found", 404, "not_found");
    if (row.assignment_type === "primary" && request.status === "active") {
      return this.createGoalAssignment(userId, { goal_code: row.goal_code, goal_category: "nutrition", assignment_type: "primary" });
    }
    try {
      const result = await withTransaction(this.pool, async (client) => {
        // Keep the same lock order as ProfileService: user, profile, then goal.
        const user = await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
        if (!user.rows[0]) throw new PersonalizationError("Goal not found", 404, "not_found");
        const profile = await client.query("SELECT user_id FROM user_profiles WHERE user_id=$1 FOR UPDATE", [userId]);
        const locked = await client.query("SELECT * FROM user_goals WHERE id=$1 AND user_id=$2 FOR UPDATE", [goalId, userId]);
        if (!locked.rows[0]) throw new PersonalizationError("Goal not found", 404, "not_found");
        if (locked.rows[0].assignment_type === "primary" && profile.rows[0]) {
          throw new PersonalizationError("A profile-backed primary goal must be changed through the primary-goal update", 409, "primary_goal_in_use");
        }
        const updated = await client.query(
          `UPDATE user_goals SET status=$3,
             effective_end_at=CASE WHEN $3 IN ('completed','archived')
               THEN GREATEST(clock_timestamp(),effective_start_at+INTERVAL '1 microsecond') ELSE NULL END,
             updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND user_id=$2 RETURNING *`,
          [goalId, userId, request.status],
        );
        return safeGoal(updated.rows[0]);
      });
      return result;
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new PersonalizationError("Another active primary goal exists", 409, "goal_conflict");
      throw error;
    }
  }

  async currentTarget(userId: number) { return this.targets.getCurrent(userId); }
  async targetHistory(userId: number, from?: string, to?: string) { return this.targets.getHistory(userId, from, to); }

  async listPreferences(userId: number) {
    const result = await this.pool.query("SELECT * FROM food_preferences WHERE user_id=$1 ORDER BY preference_type,id", [userId]);
    return result.rows.map(safePreference);
  }

  async addPreference(userId: number, input: FoodPreferenceRequest) {
    return withTransaction(this.pool, async (client) => {
      const identity = input.preference_code !== undefined
        ? ["preference_code", input.preference_code] as const
        : input.food_id !== undefined ? ["food_id", input.food_id] as const : ["display_value", input.display_value] as const;
      const existing = await client.query(
        `SELECT * FROM food_preferences WHERE user_id=$1 AND preference_type=$2
          AND ${identity[0] === "display_value" ? "lower(btrim(display_value))=lower(btrim($3))" : `${identity[0]}=$3`}
         LIMIT 1 FOR UPDATE`,
        [userId, input.preference_type, identity[1]],
      );
      if (existing.rows[0]) {
        if (identity[0] === "display_value" && existing.rows[0].display_value !== input.display_value) {
          const updated = await client.query("UPDATE food_preferences SET display_value=$2,updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND user_id=$3 RETURNING *", [existing.rows[0].id, input.display_value, userId]);
          return safePreference(updated.rows[0]);
        }
        return safePreference(existing.rows[0]);
      }
      const result = await client.query(
        `INSERT INTO food_preferences(user_id,preference_type,preference_code,food_id,display_value)
         VALUES($1,$2,$3,$4,$5) RETURNING *`,
        [userId, input.preference_type, input.preference_code ?? null, input.food_id ?? null, input.display_value ?? null],
      );
      return safePreference(result.rows[0]);
    });
  }

  async removePreference(userId: number, preferenceId: number) {
    const result = await this.pool.query("DELETE FROM food_preferences WHERE id=$1 AND user_id=$2 RETURNING id", [preferenceId, userId]);
    if (!result.rows[0]) throw new PersonalizationError("Preference not found", 404, "not_found");
  }

  async getLifestyle(userId: number) {
    const [catalog, preferences] = await Promise.all([
      this.pool.query("SELECT preference_code,schema_version,product_purpose FROM lifestyle_preference_types WHERE enabled=TRUE ORDER BY preference_code,schema_version"),
      this.pool.query("SELECT * FROM user_lifestyle_preferences WHERE user_id=$1 ORDER BY preference_code", [userId]),
    ]);
    return {
      configurable: catalog.rows.length > 0,
      available_preferences: catalog.rows.map((row) => ({ ...row, schema_version: Number(row.schema_version) })),
      preferences: preferences.rows.map(safeLifestyle),
    };
  }

  async setLifestyle(userId: number, items: LifestylePreferenceRequest[]) {
    return withTransaction(this.pool, async (client) => {
      if (items.length === 0) return (await client.query("SELECT * FROM user_lifestyle_preferences WHERE user_id=$1 ORDER BY preference_code", [userId])).rows.map(safeLifestyle);
      for (const item of items) {
        const type = await client.query(
          `SELECT 1 FROM lifestyle_preference_types WHERE preference_code=$1 AND schema_version=$2 AND enabled=TRUE`,
          [item.preference_code, item.schema_version],
        );
        if (!type.rows[0]) throw new PersonalizationError("Lifestyle preference type is not currently configurable", 400, "unsupported_lifestyle_preference");
      }
      for (const item of items) {
        await client.query(
          `INSERT INTO user_lifestyle_preferences(user_id,preference_code,schema_version,preference_value)
           VALUES($1,$2,$3,$4::jsonb)
           ON CONFLICT(user_id,preference_code) DO UPDATE SET schema_version=EXCLUDED.schema_version,
             preference_value=EXCLUDED.preference_value,updated_at=CURRENT_TIMESTAMP`,
          [userId, item.preference_code, item.schema_version, JSON.stringify(item.preference_value)],
        );
      }
      return (await client.query("SELECT * FROM user_lifestyle_preferences WHERE user_id=$1 ORDER BY preference_code", [userId])).rows.map(safeLifestyle);
    });
  }

  async consentStatus(userId: number) {
    const rows = await this.pool.query(
      `SELECT DISTINCT ON (purpose_code) * FROM user_consents WHERE user_id=$1
       ORDER BY purpose_code,event_at DESC,id DESC`, [userId],
    );
    const latest = new Map<string, Record<string, any>>(rows.rows.map((row) => [row.purpose_code, row]));
    return APPROVED_CONSENT_PURPOSES.map((purpose_code) => {
      const row = latest.get(purpose_code);
      return {
        purpose_code,
        current_status: row?.event_type ?? "not_recorded",
        latest_event: row ? safeConsentEvent(row) : null,
      };
    });
  }

  async recordConsent(userId: number, input: ConsentEventRequest, idempotencyKey: string) {
    if (!APPROVED_CONSENT_PURPOSES.includes(input.purpose_code as (typeof APPROVED_CONSENT_PURPOSES)[number])) {
      throw new PersonalizationError("Consent purpose is not approved", 400, "unsupported_consent_purpose");
    }
    if (input.provenance && Object.keys(input.provenance).length > 0) {
      throw new PersonalizationError("Raw consent provenance is not accepted by this API", 400, "unsupported_consent_provenance");
    }
    return withTransaction(this.pool, async (client) => {
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
      const replay = await client.query("SELECT * FROM user_consents WHERE user_id=$1 AND idempotency_key=$2", [userId, idempotencyKey]);
      if (replay.rows[0]) {
        const row = replay.rows[0];
        if (row.purpose_code === input.purpose_code && row.policy_version === input.policy_version
          && row.event_type === input.event_type && row.source_code === input.source_code) return { ...safeConsentEvent(row), replayed: true };
        throw new PersonalizationError("Idempotency key was already used for a different consent event", 409, "idempotency_conflict");
      }
      const latest = await client.query(
        `SELECT event_type FROM user_consents WHERE user_id=$1 AND purpose_code=$2
         ORDER BY event_at DESC,id DESC LIMIT 1 FOR UPDATE`, [userId, input.purpose_code],
      );
      const current = latest.rows[0]?.event_type;
      if (input.event_type === "withdrawn" && current !== "granted") {
        throw new PersonalizationError("Consent can only be withdrawn after a grant", 409, "consent_transition_conflict");
      }
      if (input.event_type === "granted" && current === "granted") {
        throw new PersonalizationError("Consent is already granted", 409, "consent_transition_conflict");
      }
      const result = await client.query(
        `INSERT INTO user_consents(user_id,purpose_code,policy_version,event_type,source_code,provenance,idempotency_key)
         VALUES($1,$2,$3,$4,$5,'{}'::jsonb,$6) RETURNING *`,
        [userId, input.purpose_code, input.policy_version, input.event_type, input.source_code, idempotencyKey],
      );
      return { ...safeConsentEvent(result.rows[0]), replayed: false };
    });
  }

  async onboardingStatus(userId: number) {
    const progress = await this.pool.query(
      `SELECT * FROM onboarding_progress WHERE user_id=$1 ORDER BY updated_at DESC,id DESC LIMIT 1`, [userId],
    );
    if (!progress.rows[0]) return null;
    const row = progress.rows[0];
    const sections = await this.pool.query(
      `SELECT section_code,answer_state,resolved_at,updated_at FROM onboarding_section_progress
       WHERE progress_id=$1 AND user_id=$2 ORDER BY section_code`, [row.id, userId],
    );
    return {
      id: Number(row.id), flow_code: row.flow_code, flow_version: row.flow_version,
      current_stage: row.current_stage, status: row.status,
      started_at: row.started_at ? new Date(row.started_at).toISOString() : null,
      completed_at: row.completed_at ? new Date(row.completed_at).toISOString() : null,
      updated_at: new Date(row.updated_at).toISOString(),
      sections: sections.rows.map((section) => ({
        section_code: section.section_code, answer_state: section.answer_state,
        resolved_at: section.resolved_at ? new Date(section.resolved_at).toISOString() : null,
      })),
    };
  }

  async updateOnboarding(userId: number, input: OnboardingProgressRequest) {
    if (input.flow_code !== "nutrition_setup") {
      throw new PersonalizationError("Onboarding flow is not supported", 400, "unsupported_onboarding_flow");
    }
    // P1 intentionally defines no required sections; product approval must add
    // a required-section registry before any fields can become mandatory.
    const requiredSections: readonly string[] = [];
    const states = new Map(input.sections.map((section) => [section.section_code, section.answer_state]));
    if (input.status === "completed" && requiredSections.some((section) => !states.has(section) || states.get(section) === "not_answered")) {
      throw new PersonalizationError("Configured required onboarding sections are unresolved", 400, "onboarding_incomplete");
    }
    return withTransaction(this.pool, async (client) => {
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
      const progress = await client.query(
        `INSERT INTO onboarding_progress(user_id,flow_code,flow_version,current_stage,status,started_at,completed_at,updated_at)
         VALUES($1,$2,$3,$4,$5,CURRENT_TIMESTAMP,CASE WHEN $5::varchar='completed' THEN CURRENT_TIMESTAMP ELSE NULL END,CURRENT_TIMESTAMP)
         ON CONFLICT(user_id,flow_code,flow_version) DO UPDATE SET current_stage=EXCLUDED.current_stage,
           status=EXCLUDED.status,started_at=COALESCE(onboarding_progress.started_at,CURRENT_TIMESTAMP),
           completed_at=CASE WHEN EXCLUDED.status='completed' THEN CURRENT_TIMESTAMP ELSE NULL END,
           updated_at=CURRENT_TIMESTAMP RETURNING *`,
        [userId, input.flow_code, input.flow_version, input.current_stage, input.status],
      );
      for (const section of input.sections) {
        await client.query(
          `INSERT INTO onboarding_section_progress(user_id,progress_id,section_code,answer_state,resolved_at,updated_at)
           VALUES($1,$2,$3,$4,CASE WHEN $4::varchar='not_answered' THEN NULL ELSE CURRENT_TIMESTAMP END,CURRENT_TIMESTAMP)
           ON CONFLICT(progress_id,section_code) DO UPDATE SET answer_state=EXCLUDED.answer_state,
             resolved_at=EXCLUDED.resolved_at,updated_at=CURRENT_TIMESTAMP`,
          [userId, progress.rows[0].id, section.section_code, section.answer_state],
        );
      }
      const sections = await client.query(
        `SELECT section_code,answer_state,resolved_at FROM onboarding_section_progress
         WHERE progress_id=$1 AND user_id=$2 ORDER BY section_code`, [progress.rows[0].id, userId],
      );
      return {
        id: Number(progress.rows[0].id), flow_code: progress.rows[0].flow_code,
        flow_version: progress.rows[0].flow_version, current_stage: progress.rows[0].current_stage,
        status: progress.rows[0].status,
        started_at: progress.rows[0].started_at ? new Date(progress.rows[0].started_at).toISOString() : null,
        completed_at: progress.rows[0].completed_at ? new Date(progress.rows[0].completed_at).toISOString() : null,
        updated_at: new Date(progress.rows[0].updated_at).toISOString(),
        sections: sections.rows.map((section) => ({
          section_code: section.section_code, answer_state: section.answer_state,
          resolved_at: section.resolved_at ? new Date(section.resolved_at).toISOString() : null,
        })),
      };
    });
  }

  async recordFeedback(userId: number, request: RecommendationFeedbackRequest, idempotencyKey: string) {
    return withTransaction(this.pool, async (client) => {
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
      const replay = await client.query(
        "SELECT * FROM recommendation_feedback WHERE user_id=$1 AND idempotency_key=$2", [userId, idempotencyKey],
      );
      if (replay.rows[0]) {
        const row = replay.rows[0];
        if (row.event_type === "set" && row.context_id === request.context_id && row.feedback_code === request.feedback_code) {
          return { id: Number(row.id), context_id: row.context_id, feedback_code: row.feedback_code, event_type: "set", supersedes_feedback_id: null, replayed: true };
        }
        throw new PersonalizationError("Idempotency key was already used for a different feedback operation", 409, "idempotency_conflict");
      }
      const context = await client.query("SELECT id FROM recommendation_contexts WHERE id=$1 AND user_id=$2", [request.context_id, userId]);
      if (!context.rows[0]) throw new PersonalizationError("Recommendation context not found", 404, "not_found");
      const result = await client.query(
        `INSERT INTO recommendation_feedback(context_id,user_id,event_type,feedback_code,idempotency_key)
         VALUES($1,$2,'set',$3,$4) RETURNING id,context_id,feedback_code,event_type,supersedes_feedback_id`,
        [request.context_id, userId, request.feedback_code, idempotencyKey],
      );
      return { ...result.rows[0], id: Number(result.rows[0].id), replayed: false };
    });
  }

  async withdrawFeedback(userId: number, feedbackId: number, idempotencyKey: string) {
    return withTransaction(this.pool, async (client) => {
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
      const replay = await client.query(
        "SELECT * FROM recommendation_feedback WHERE user_id=$1 AND idempotency_key=$2", [userId, idempotencyKey],
      );
      if (replay.rows[0]) {
        const row = replay.rows[0];
        if (row.event_type === "withdraw" && Number(row.supersedes_feedback_id) === feedbackId) {
          return { id: Number(row.id), event_type: "withdraw", supersedes_feedback_id: feedbackId, replayed: true };
        }
        throw new PersonalizationError("Idempotency key was already used for a different feedback operation", 409, "idempotency_conflict");
      }
      const original = await client.query(
        `SELECT id,context_id,event_type FROM recommendation_feedback WHERE id=$1 AND user_id=$2 FOR UPDATE`,
        [feedbackId, userId],
      );
      if (!original.rows[0]) throw new PersonalizationError("Feedback not found", 404, "not_found");
      if (original.rows[0].event_type !== "set") throw new PersonalizationError("Only set feedback can be withdrawn", 409, "feedback_transition_conflict");
      const priorWithdrawal = await client.query(
        "SELECT id FROM recommendation_feedback WHERE supersedes_feedback_id=$1 AND user_id=$2", [feedbackId, userId],
      );
      if (priorWithdrawal.rows[0]) throw new PersonalizationError("Feedback has already been withdrawn", 409, "feedback_transition_conflict");
      const inserted = await client.query(
        `INSERT INTO recommendation_feedback(context_id,user_id,event_type,feedback_code,supersedes_feedback_id,idempotency_key)
         VALUES($1,$2,'withdraw',NULL,$3,$4) RETURNING id`,
        [original.rows[0].context_id, userId, feedbackId, idempotencyKey],
      );
      return { id: Number(inserted.rows[0].id), event_type: "withdraw", supersedes_feedback_id: feedbackId, replayed: false };
    });
  }
}
