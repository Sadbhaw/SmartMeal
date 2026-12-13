import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const migration011 = readFileSync(fileURLToPath(new URL("../db/migrations/011_create_personalization_schema.sql", import.meta.url)), "utf8");
const migration012 = readFileSync(fileURLToPath(new URL("../db/migrations/012_harden_personalization_history.sql", import.meta.url)), "utf8");
const combinedMigrations = `${migration011}\n${migration012}`;

// These are static migration-contract checks only. They do not execute DDL or
// prove PostgreSQL constraint/trigger behavior; that requires an isolated DB.
test("migration SQL keeps secondary-goal assignments catalog-backed and currently unavailable", () => {
  assert.match(migration011, /goal_catalog_category_support_check CHECK \([\s\S]*?category = 'nutrition'[\s\S]*?code IN \('weight_loss', 'maintenance', 'muscle_gain'\)[\s\S]*?target_calculation_supported/);
  assert.match(migration012, /goal_catalog_category_support_check CHECK \([\s\S]*?category = 'nutrition'[\s\S]*?code IN \('weight_loss', 'maintenance', 'muscle_gain'\)/);
  assert.ok(migration012.indexOf("DO $catalog_preflight$") < migration012.indexOf("ALTER TABLE goal_catalog DROP CONSTRAINT"));
  assert.match(migration012, /Manual review or a separately approved goal taxonomy migration is required/);
});

test("migration SQL enforces append-only histories and ordered self-references", () => {
  for (const sql of [migration011, migration012]) {
    assert.match(sql, /reject_personalization_history_mutation\(\)/);
    assert.match(sql, /body_measurements_append_only[\s\S]*?BEFORE UPDATE OR DELETE OR TRUNCATE/);
    assert.match(sql, /nutrition_target_snapshots_append_only[\s\S]*?BEFORE UPDATE OR DELETE OR TRUNCATE/);
    assert.match(sql, /recommendation_feedback_append_only[\s\S]*?BEFORE UPDATE OR DELETE OR TRUNCATE/);
  }
  assert.match(combinedMigrations, /corrects_measurement_id[\s\S]*?REFERENCES body_measurements\(id, user_id\)/);
  assert.match(combinedMigrations, /supersedes_snapshot_id[\s\S]*?REFERENCES nutrition_target_snapshots\(id, user_id\)/);
  assert.match(combinedMigrations, /supersedes_feedback_id[\s\S]*?REFERENCES recommendation_feedback\(id, user_id\)/);
  assert.match(migration012, /NEW\.effective_at <= prior_effective_at/);
  assert.ok(migration011.indexOf("CREATE TABLE IF NOT EXISTS user_consents") < migration011.indexOf("CREATE TRIGGER user_consents_append_only"));
});

test("recommendation feedback DDL defines root-only sets and same-owner/context withdrawal validation", () => {
  assert.match(migration012, /event_type = 'set' AND feedback_code IS NOT NULL AND supersedes_feedback_id IS NULL/);
  assert.match(migration012, /FOR UPDATE/);
  assert.match(migration012, /prior_context_id <> NEW\.context_id/);
  assert.match(migration012, /prior_event_type <> 'set'/);
  assert.match(migration011, /UNIQUE \(user_id, idempotency_key\)/);
});
