import { Pool, PoolClient } from "pg";
import { calculateNutritionTargets, NutritionProfile, NutritionTargets, validateProfile } from "./nutrition.js";
import { appendTargetSnapshotIfChanged } from "./nutritionTargetService.js";

export class ProfileNotFoundError extends Error {
  constructor() {
    super("Profile not found");
    this.name = "ProfileNotFoundError";
  }
}

export class ProfileValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super("Validation failed");
    this.name = "ProfileValidationError";
  }
}

export class PrimaryGoalConflictError extends Error {
  constructor(message = "Primary goal conflicts with an existing assignment") {
    super(message);
    this.name = "PrimaryGoalConflictError";
  }
}

export class ProfileService {
  constructor(private pool: Pool) {}

  private async lockUser(client: PoolClient, userId: number): Promise<void> {
    const result = await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
    if (!result.rows[0]) throw new ProfileNotFoundError();
  }

  private async assertGoalCatalogEntry(client: PoolClient, goal: NutritionProfile["goal"]): Promise<void> {
    const result = await client.query(
      `SELECT code FROM goal_catalog
       WHERE code = $1 AND category = 'nutrition' AND target_calculation_supported = TRUE`,
      [goal],
    );
    if (!result.rows[0]) throw new ProfileValidationError(["Goal is not present in the approved nutrition goal catalog"]);
  }

  private async syncPrimaryGoal(client: PoolClient, userId: number, goal: NutritionProfile["goal"]): Promise<void> {
    await this.assertGoalCatalogEntry(client, goal);
    const currentResult = await client.query(
      `SELECT id, goal_code FROM user_goals
       WHERE user_id = $1 AND assignment_type = 'primary' AND goal_category = 'nutrition' AND status = 'active'
       FOR UPDATE`,
      [userId],
    );
    const current = currentResult.rows[0];
    if (current?.goal_code === goal) return;
    if (current) {
      await client.query(
        `UPDATE user_goals SET status = 'completed',
           effective_end_at = GREATEST(clock_timestamp(), effective_start_at + INTERVAL '1 microsecond'),
           updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND user_id = $2`,
        [current.id, userId],
      );
    }
    await client.query(
      `INSERT INTO user_goals (user_id, goal_code, goal_category, assignment_type, status, provenance)
       VALUES ($1, $2, 'nutrition', 'primary', 'active', 'profile_sync')`,
      [userId, goal],
    );
  }

  async createProfile(userId: number, profile: NutritionProfile): Promise<NutritionProfile & NutritionTargets> {
    const targets = calculateNutritionTargets(profile);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await this.lockUser(client, userId);
      const result = await client.query(
        `INSERT INTO user_profiles (
        user_id, age, gender, height_cm, weight_kg, activity_level, goal,
        bmr, maintenance_calories, target_calories, target_protein_g,
        target_carbohydrates_g, target_fat_g
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *`,
        [userId, profile.age, profile.gender, profile.height_cm, profile.weight_kg, profile.activity_level, profile.goal,
          targets.bmr, targets.maintenance_calories, targets.target_calories, targets.target_protein_g,
          targets.target_carbohydrates_g, targets.target_fat_g],
      );
      await this.syncPrimaryGoal(client, userId, profile.goal);
      await appendTargetSnapshotIfChanged(client, userId, profile, targets, { reason: "profile_created", source: "profile_api" });
      await client.query("COMMIT");
      return result.rows[0];
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* retain original error */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async getProfile(userId: number): Promise<(NutritionProfile & NutritionTargets) | null> {
    const result = await this.pool.query(
      `SELECT * FROM user_profiles WHERE user_id = $1`,
      [userId]
    );

    return result.rows[0] || null;
  }

  async updateProfile(userId: number, profile: Partial<NutritionProfile>): Promise<NutritionProfile & NutritionTargets> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await this.lockUser(client, userId);
      const existingResult = await client.query(
        "SELECT * FROM user_profiles WHERE user_id = $1 FOR UPDATE",
        [userId]
      );
      const existing = existingResult.rows[0];
      if (!existing) throw new ProfileNotFoundError();

      const merged: NutritionProfile = {
        age: profile.age === undefined ? Number(existing.age) : profile.age,
        gender: profile.gender === undefined ? existing.gender : profile.gender,
        height_cm: profile.height_cm === undefined ? Number(existing.height_cm) : profile.height_cm,
        weight_kg: profile.weight_kg === undefined ? Number(existing.weight_kg) : profile.weight_kg,
        activity_level: profile.activity_level === undefined ? existing.activity_level : profile.activity_level,
        goal: profile.goal === undefined ? existing.goal : profile.goal,
      };

      const validation = validateProfile(merged);
      if (!validation.valid) throw new ProfileValidationError(validation.errors);

      const targets = calculateNutritionTargets(merged);
      const result = await client.query(
        `UPDATE user_profiles SET
          age = $2, gender = $3, height_cm = $4, weight_kg = $5,
          activity_level = $6, goal = $7,
          bmr = $8, maintenance_calories = $9, target_calories = $10,
          target_protein_g = $11, target_carbohydrates_g = $12, target_fat_g = $13,
          updated_at = CURRENT_TIMESTAMP
        WHERE user_id = $1
        RETURNING *`,
        [
          userId,
          merged.age,
          merged.gender,
          merged.height_cm,
          merged.weight_kg,
          merged.activity_level,
          merged.goal,
          targets.bmr,
          targets.maintenance_calories,
          targets.target_calories,
          targets.target_protein_g,
          targets.target_carbohydrates_g,
          targets.target_fat_g,
        ]
      );
      await this.syncPrimaryGoal(client, userId, merged.goal);
      await appendTargetSnapshotIfChanged(client, userId, merged, targets, {
        reason: "profile_updated", source: "profile_api", verifyLegacy: true,
      });
      await client.query("COMMIT");
      return result.rows[0];
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve the original error if rollback itself fails.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async profileExists(userId: number): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT 1 FROM user_profiles WHERE user_id = $1`,
      [userId]
    );
    return result.rows.length > 0;
  }
}
