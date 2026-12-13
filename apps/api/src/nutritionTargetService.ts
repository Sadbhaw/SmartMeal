import type { Pool, PoolClient } from "pg";
import type { NutritionProfile, NutritionTargets } from "./nutrition.js";
import { withTransaction } from "./transactions.js";

export const NUTRITION_CALCULATOR_ID = "mifflin_st_jeor";
export const NUTRITION_CALCULATOR_VERSION = "1";

export interface NutritionTargetSnapshot {
  id: number;
  primary_goal_code: NutritionProfile["goal"];
  calculation_inputs: NutritionProfile;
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

type SnapshotDbRow = Record<string, any>;

const normalizeProfile = (profile: NutritionProfile): NutritionProfile => ({
  age: Number(profile.age),
  gender: profile.gender,
  height_cm: Number(profile.height_cm),
  weight_kg: Number(profile.weight_kg),
  activity_level: profile.activity_level,
  goal: profile.goal,
});

const targetValues = (targets: NutritionTargets) => ({
  bmr: Number(targets.bmr),
  maintenance_calories: Number(targets.maintenance_calories),
  target_calories: Number(targets.target_calories),
  target_protein_g: Number(targets.target_protein_g),
  target_carbohydrates_g: Number(targets.target_carbohydrates_g),
  target_fat_g: Number(targets.target_fat_g),
});

const snapshotMatches = (row: SnapshotDbRow, profile: NutritionProfile, targets: NutritionTargets): boolean => {
  const savedInputs = typeof row.calculation_inputs === "string" ? JSON.parse(row.calculation_inputs) : row.calculation_inputs;
  const nextInputs = normalizeProfile(profile);
  if (!savedInputs || typeof savedInputs !== "object"
      || Object.keys(nextInputs).some((key) => savedInputs[key] !== nextInputs[key as keyof NutritionProfile])) return false;
  const nextTargets = targetValues(targets);
  return Object.keys(nextTargets).every((key) => Number(row[key]) === nextTargets[key as keyof typeof nextTargets]);
};

export async function appendTargetSnapshotIfChanged(
  client: PoolClient,
  userId: number,
  profile: NutritionProfile,
  targets: NutritionTargets,
  options: { reason: string; source: string; verifyLegacy?: boolean },
): Promise<NutritionTargetSnapshot | null> {
  const previousResult = await client.query(
    `SELECT * FROM nutrition_target_snapshots
     WHERE user_id = $1 ORDER BY effective_at DESC, id DESC LIMIT 1 FOR UPDATE`,
    [userId],
  );
  const previous: SnapshotDbRow | undefined = previousResult.rows[0];
  if (previous && snapshotMatches(previous, profile, targets)
      && !(options.verifyLegacy && previous.legacy_unverified)) return null;

  const inputs = normalizeProfile(profile);
  const values = targetValues(targets);
  const result = await client.query(
    `INSERT INTO nutrition_target_snapshots (
       user_id, primary_goal_code, calculation_inputs, calculator_id, calculator_version,
       bmr, maintenance_calories, target_calories, target_protein_g,
       target_carbohydrates_g, target_fat_g, effective_at, reason_code, source_code,
       legacy_unverified, supersedes_snapshot_id
     )
     VALUES (
       $1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, $11,
       GREATEST(clock_timestamp(), COALESCE((
         SELECT effective_at + INTERVAL '1 microsecond'
         FROM nutrition_target_snapshots WHERE user_id = $1
         ORDER BY effective_at DESC, id DESC LIMIT 1
       ), '-infinity'::timestamptz)),
       $12, $13, FALSE, $14
     ) RETURNING *`,
    [
      userId, profile.goal, JSON.stringify(inputs), NUTRITION_CALCULATOR_ID,
      NUTRITION_CALCULATOR_VERSION, values.bmr, values.maintenance_calories,
      values.target_calories, values.target_protein_g, values.target_carbohydrates_g,
      values.target_fat_g, options.reason, options.source, previous?.id ?? null,
    ],
  );
  return serializeSnapshot(result.rows[0]);
}

export function serializeSnapshot(row: SnapshotDbRow): NutritionTargetSnapshot {
  const calculationInputs = typeof row.calculation_inputs === "string" ? JSON.parse(row.calculation_inputs) : row.calculation_inputs;
  return {
    id: Number(row.id),
    primary_goal_code: row.primary_goal_code,
    calculation_inputs: calculationInputs,
    calculator_id: row.calculator_id,
    calculator_version: row.calculator_version ?? null,
    bmr: Number(row.bmr),
    maintenance_calories: Number(row.maintenance_calories),
    target_calories: Number(row.target_calories),
    target_protein_g: Number(row.target_protein_g),
    target_carbohydrates_g: Number(row.target_carbohydrates_g),
    target_fat_g: Number(row.target_fat_g),
    effective_at: new Date(row.effective_at).toISOString(),
    created_at: new Date(row.created_at).toISOString(),
    reason_code: row.reason_code,
    source_code: row.source_code,
    legacy_unverified: Boolean(row.legacy_unverified),
    supersedes_snapshot_id: row.supersedes_snapshot_id === null ? null : Number(row.supersedes_snapshot_id),
  };
}

export class NutritionTargetService {
  constructor(private readonly pool: Pool) {}

  async getCurrent(userId: number): Promise<NutritionTargetSnapshot | null> {
    const result = await this.pool.query(
      `SELECT * FROM nutrition_target_snapshots
       WHERE user_id = $1 AND effective_at <= CURRENT_TIMESTAMP
         AND EXISTS (SELECT 1 FROM user_goals g WHERE g.user_id=$1 AND g.goal_code=nutrition_target_snapshots.primary_goal_code
           AND g.assignment_type='primary' AND g.status='active')
       ORDER BY effective_at DESC, id DESC LIMIT 1`,
      [userId],
    );
    return result.rows[0] ? serializeSnapshot(result.rows[0]) : null;
  }

  async getHistory(userId: number, from?: string, to?: string): Promise<NutritionTargetSnapshot[]> {
    const result = await this.pool.query(
      `SELECT * FROM nutrition_target_snapshots
       WHERE user_id = $1
         AND ($2::date IS NULL OR effective_at >= ($2::date::timestamp AT TIME ZONE 'UTC'))
         AND ($3::date IS NULL OR effective_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'UTC'))
       ORDER BY effective_at DESC, id DESC`,
      [userId, from ?? null, to ?? null],
    );
    return result.rows.map(serializeSnapshot);
  }

  async resolveForDate(userId: number, date: string): Promise<NutritionTargetSnapshot | null> {
    const result = await this.pool.query(
      `SELECT * FROM nutrition_target_snapshots
       WHERE user_id = $1 AND effective_at < (($2::date + INTERVAL '1 day')::timestamp AT TIME ZONE 'UTC')
       ORDER BY effective_at DESC, id DESC LIMIT 1`,
      [userId, date],
    );
    return result.rows[0] ? serializeSnapshot(result.rows[0]) : null;
  }

  async appendFromProfile(
    userId: number,
    profile: NutritionProfile,
    targets: NutritionTargets,
    options: { reason: string; source: string; verifyLegacy?: boolean },
  ): Promise<NutritionTargetSnapshot | null> {
    return withTransaction(this.pool, (client) => appendTargetSnapshotIfChanged(client, userId, profile, targets, options));
  }
}
