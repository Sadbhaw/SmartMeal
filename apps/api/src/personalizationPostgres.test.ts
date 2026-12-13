import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { connectTestDatabase } from "./testDatabase.js";
const migration012 = readFileSync(fileURLToPath(new URL("../db/migrations/012_harden_personalization_history.sql", import.meta.url)), "utf8");

const expectPgError = async (run: () => Promise<unknown>, code: string) => {
  await assert.rejects(run, (error: unknown) => (error as { code?: string }).code === code);
};

test("PostgreSQL enforces P1 history and feedback invariants in an isolated test database", async () => {
  const pool = await connectTestDatabase();
  const client = await pool.connect();
  const schema = `p1_review_${process.pid}`;
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}, public`);
    await client.query(`
      CREATE TABLE goal_catalog (
        code VARCHAR(80) PRIMARY KEY,
        category VARCHAR(20) NOT NULL,
        target_calculation_supported BOOLEAN NOT NULL,
        CONSTRAINT goal_catalog_category_support_check CHECK (
          (category = 'nutrition' AND code IN ('weight_loss','maintenance','muscle_gain') AND target_calculation_supported)
          OR (category IN ('behavioral','practical') AND NOT target_calculation_supported)
        )
      );
      INSERT INTO goal_catalog VALUES
        ('weight_loss','nutrition',TRUE),('maintenance','nutrition',TRUE),('muscle_gain','nutrition',TRUE);
      CREATE TABLE recommendation_contexts (
        id UUID NOT NULL, user_id INTEGER NOT NULL, UNIQUE(id,user_id)
      );
      CREATE TABLE body_measurements (
        id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, measurement_type VARCHAR(16) NOT NULL,
        corrects_measurement_id INTEGER NULL, UNIQUE(id,user_id),
        FOREIGN KEY (corrects_measurement_id,user_id) REFERENCES body_measurements(id,user_id),
        CHECK (corrects_measurement_id IS NULL OR corrects_measurement_id <> id)
      );
      CREATE UNIQUE INDEX uq_body_measurements_single_correction
        ON body_measurements(user_id,corrects_measurement_id) WHERE corrects_measurement_id IS NOT NULL;
      CREATE TABLE nutrition_target_snapshots (
        id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, effective_at TIMESTAMPTZ NOT NULL,
        supersedes_snapshot_id INTEGER NULL, UNIQUE(id,user_id),
        FOREIGN KEY (supersedes_snapshot_id,user_id) REFERENCES nutrition_target_snapshots(id,user_id),
        CHECK (supersedes_snapshot_id IS NULL OR supersedes_snapshot_id <> id)
      );
      CREATE UNIQUE INDEX uq_nutrition_target_snapshot_single_successor
        ON nutrition_target_snapshots(user_id,supersedes_snapshot_id) WHERE supersedes_snapshot_id IS NOT NULL;
      CREATE TABLE recommendation_feedback (
        id SERIAL PRIMARY KEY, context_id UUID NOT NULL, user_id INTEGER NOT NULL,
        event_type VARCHAR(12) NOT NULL, feedback_code VARCHAR(40) NULL,
        supersedes_feedback_id INTEGER NULL, idempotency_key UUID NOT NULL,
        UNIQUE(id,user_id), UNIQUE(user_id,idempotency_key),
        FOREIGN KEY(context_id,user_id) REFERENCES recommendation_contexts(id,user_id),
        FOREIGN KEY(supersedes_feedback_id,user_id) REFERENCES recommendation_feedback(id,user_id),
        CONSTRAINT recommendation_feedback_event_shape CHECK (
          (event_type='set' AND feedback_code IS NOT NULL)
          OR (event_type='withdraw' AND feedback_code IS NULL AND supersedes_feedback_id IS NOT NULL)
        )
      );
      CREATE UNIQUE INDEX uq_recommendation_feedback_one_root
        ON recommendation_feedback(user_id,context_id) WHERE supersedes_feedback_id IS NULL;
      CREATE UNIQUE INDEX uq_recommendation_feedback_one_successor
        ON recommendation_feedback(user_id,supersedes_feedback_id) WHERE supersedes_feedback_id IS NOT NULL;
      CREATE TABLE user_consents (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL);
    `);

    // Execute only corrective migration 012 against this isolated fixture;
    // migration 011 is never applied by this test.
    await client.query(migration012);

    await expectPgError(() => client.query("INSERT INTO goal_catalog VALUES ('meal_prep','practical',FALSE)"), "23514");

    const measure = await client.query("INSERT INTO body_measurements(user_id,measurement_type) VALUES (1,'weight') RETURNING id");
    const measureId = measure.rows[0].id as number;
    await client.query("INSERT INTO body_measurements(user_id,measurement_type,corrects_measurement_id) VALUES (1,'weight',$1)", [measureId]);
    await expectPgError(() => client.query("INSERT INTO body_measurements(user_id,measurement_type,corrects_measurement_id) VALUES (1,'height',$1)", [measureId]), "23514");
    await expectPgError(() => client.query("UPDATE body_measurements SET measurement_type='height' WHERE id=$1", [measureId]), "55000");
    await expectPgError(() => client.query("DELETE FROM body_measurements WHERE id=$1", [measureId]), "55000");
    await expectPgError(() => client.query("TRUNCATE body_measurements"), "55000");

    const target = await client.query("INSERT INTO nutrition_target_snapshots(user_id,effective_at) VALUES (1,'2026-01-01T00:00:00Z') RETURNING id");
    const targetId = target.rows[0].id as number;
    await client.query("INSERT INTO nutrition_target_snapshots(user_id,effective_at,supersedes_snapshot_id) VALUES (1,'2026-02-01T00:00:00Z',$1)", [targetId]);
    await expectPgError(() => client.query("INSERT INTO nutrition_target_snapshots(user_id,effective_at,supersedes_snapshot_id) VALUES (1,'2025-12-01T00:00:00Z',$1)", [targetId]), "23514");
    await expectPgError(() => client.query("UPDATE nutrition_target_snapshots SET effective_at='2027-01-01T00:00:00Z' WHERE id=$1", [targetId]), "55000");
    await expectPgError(() => client.query("TRUNCATE nutrition_target_snapshots"), "55000");

    const contextA = "10f1d7fd-5b18-445d-a0fc-a6c4671d7ac7";
    const contextB = "20f1d7fd-5b18-445d-a0fc-a6c4671d7ac7";
    const contextC = "40f1d7fd-5b18-445d-a0fc-a6c4671d7ac7";
    await client.query("INSERT INTO recommendation_contexts VALUES ($1,1),($2,1),($3,2)", [contextA, contextB, contextC]);
    const set = await client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,feedback_code,idempotency_key) VALUES ($1,1,'set','like',$2) RETURNING id", [contextA,"30f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]);
    const setId = set.rows[0].id as number;
    await expectPgError(() => client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,feedback_code,idempotency_key) VALUES ($1,1,'set','like',$2)", [contextB,"30f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]), "23505");
    await expectPgError(() => client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,feedback_code,supersedes_feedback_id,idempotency_key) VALUES ($1,1,'set','like',$2,$3)", [contextA,setId,"31f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]), "23514");
    await expectPgError(() => client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,supersedes_feedback_id,idempotency_key) VALUES ($1,1,'withdraw',$2,$3)", [contextB,setId,"32f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]), "23514");
    await expectPgError(() => client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,supersedes_feedback_id,idempotency_key) VALUES ($1,2,'withdraw',$2,$3)", [contextC,setId,"37f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]), "23514");
    const withdrawal = await client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,supersedes_feedback_id,idempotency_key) VALUES ($1,1,'withdraw',$2,$3) RETURNING id", [contextA,setId,"33f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]);
    await expectPgError(() => client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,supersedes_feedback_id,idempotency_key) VALUES ($1,1,'withdraw',$2,$3)", [contextA,setId,"34f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]), "23505");
    await expectPgError(() => client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,supersedes_feedback_id,idempotency_key) VALUES ($1,1,'withdraw',$2,$3)", [contextA,withdrawal.rows[0].id,"35f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]), "23514");
    await expectPgError(() => client.query("INSERT INTO recommendation_feedback(context_id,user_id,event_type,feedback_code,idempotency_key) VALUES ($1,1,'set','like',$2)", [contextA,"36f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"]), "23505");
    await expectPgError(() => client.query("UPDATE recommendation_feedback SET feedback_code='not_interested' WHERE id=$1", [setId]), "55000");
    await expectPgError(() => client.query("DELETE FROM recommendation_feedback WHERE id=$1", [setId]), "55000");
    await expectPgError(() => client.query("TRUNCATE recommendation_feedback"), "55000");
    await client.query("INSERT INTO user_consents(user_id) VALUES (1)");
    await expectPgError(() => client.query("DELETE FROM user_consents WHERE user_id=1"), "55000");
    await expectPgError(() => client.query("TRUNCATE user_consents"), "55000");
  } finally {
    try { await client.query("RESET search_path"); await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    finally { client.release(); await pool.end(); }
  }
});

test("migration 012 preflight blocks an incompatible catalog without changing its rows", async () => {
  const pool = await connectTestDatabase();
  const client = await pool.connect();
  const schema = `p1_preflight_${process.pid}`;
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}, public`);
    await client.query(`
      CREATE TABLE goal_catalog (
        code VARCHAR(80) PRIMARY KEY,
        category VARCHAR(20) NOT NULL,
        target_calculation_supported BOOLEAN NOT NULL,
        CONSTRAINT goal_catalog_category_support_check CHECK (
          (category = 'nutrition' AND code IN ('weight_loss','maintenance','muscle_gain') AND target_calculation_supported)
          OR (category IN ('behavioral','practical') AND NOT target_calculation_supported)
        )
      );
      INSERT INTO goal_catalog VALUES
        ('weight_loss','nutrition',TRUE),('maintenance','nutrition',TRUE),
        ('muscle_gain','nutrition',TRUE),('meal_prep','practical',FALSE);
    `);

    await assert.rejects(
      client.query(migration012),
      (error: unknown) => {
        const pgError = error as { code?: string; message?: string; hint?: string };
        return pgError.code === "23514"
          && /cannot restrict goal_catalog/i.test(pgError.message ?? "")
          && /manual review or a separately approved goal taxonomy migration/i.test(pgError.hint ?? "");
      },
    );
    await client.query("ROLLBACK");
    const rows = await client.query("SELECT code, category FROM goal_catalog ORDER BY code");
    assert.equal(rows.rowCount, 4);
    assert.ok(rows.rows.some((row) => row.code === "meal_prep" && row.category === "practical"));
    const originalConstraint = await client.query("SELECT 1 FROM pg_constraint WHERE conname='goal_catalog_category_support_check' AND conrelid='goal_catalog'::regclass");
    assert.equal(originalConstraint.rowCount, 1);
  } finally {
    try { await client.query("RESET search_path"); await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    finally { client.release(); await pool.end(); }
  }
});
