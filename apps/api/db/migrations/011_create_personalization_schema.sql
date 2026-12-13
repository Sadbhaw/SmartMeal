-- P1 personalization schema foundation.
-- This migration is additive. It snapshots current legacy profile state at
-- migration time; it does not infer measurement or target history.
BEGIN;

CREATE TABLE IF NOT EXISTS goal_catalog (
  code VARCHAR(80) PRIMARY KEY,
  category VARCHAR(20) NOT NULL CHECK (category IN ('nutrition', 'behavioral', 'practical')),
  display_name VARCHAR(120) NOT NULL CHECK (btrim(display_name) <> ''),
  target_calculation_supported BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT goal_catalog_category_support_check CHECK (
    category = 'nutrition'
    AND code IN ('weight_loss', 'maintenance', 'muscle_gain')
    AND target_calculation_supported
  ),
  CONSTRAINT goal_catalog_code_category_unique UNIQUE (code, category)
);

INSERT INTO goal_catalog (code, category, display_name, target_calculation_supported) VALUES
  ('weight_loss', 'nutrition', 'Weight loss', TRUE),
  ('maintenance', 'nutrition', 'Maintenance', TRUE),
  ('muscle_gain', 'nutrition', 'Muscle gain', TRUE)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_goals (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  goal_code VARCHAR(80) NOT NULL,
  goal_category VARCHAR(20) NOT NULL,
  assignment_type VARCHAR(12) NOT NULL CHECK (assignment_type IN ('primary', 'secondary')),
  status VARCHAR(12) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'completed', 'archived')),
  effective_start_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  effective_end_at TIMESTAMPTZ NULL,
  provenance VARCHAR(80) NULL CHECK (provenance IS NULL OR btrim(provenance) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_goals_catalog_fk FOREIGN KEY (goal_code, goal_category)
    REFERENCES goal_catalog(code, category) ON DELETE RESTRICT,
  CONSTRAINT user_goals_id_user_unique UNIQUE (id, user_id),
  CONSTRAINT user_goals_role_category_check CHECK (
    (assignment_type = 'primary' AND goal_category = 'nutrition')
    OR (assignment_type = 'secondary' AND goal_category IN ('behavioral', 'practical'))
  ),
  CONSTRAINT user_goals_lifecycle_dates_check CHECK (
    (status IN ('active', 'paused') AND effective_end_at IS NULL)
    OR (status IN ('completed', 'archived') AND effective_end_at IS NOT NULL)
  ),
  CONSTRAINT user_goals_end_after_start_check CHECK (
    effective_end_at IS NULL OR effective_end_at > effective_start_at
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_goals_active_primary_nutrition
  ON user_goals(user_id)
  WHERE status = 'active' AND assignment_type = 'primary' AND goal_category = 'nutrition';
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_goals_active_code
  ON user_goals(user_id, goal_code)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_user_goals_user_status
  ON user_goals(user_id, status, assignment_type);
CREATE INDEX IF NOT EXISTS idx_user_goals_user_effective
  ON user_goals(user_id, effective_start_at DESC, id DESC);

-- Existing profile.goal is the only reliable current goal. Its historical
-- start date is unknown, so the new assignment starts at this migration's
-- cutover time and is explicitly marked as a legacy backfill.
INSERT INTO user_goals (
  user_id, goal_code, goal_category, assignment_type, status,
  effective_start_at, provenance
)
SELECT p.user_id, p.goal, 'nutrition', 'primary', 'active', CURRENT_TIMESTAMP,
       'legacy_profile_backfill'
FROM user_profiles p
WHERE NOT EXISTS (
  SELECT 1 FROM user_goals g
  WHERE g.user_id = p.user_id AND g.status = 'active'
    AND g.assignment_type = 'primary' AND g.goal_category = 'nutrition'
);

CREATE TABLE IF NOT EXISTS body_measurements (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  measurement_type VARCHAR(16) NOT NULL CHECK (measurement_type IN ('age', 'height', 'weight')),
  value NUMERIC(10, 3) NOT NULL CHECK (value > 0),
  unit VARCHAR(12) NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL,
  source_code VARCHAR(40) NOT NULL CHECK (btrim(source_code) <> ''),
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(provenance) = 'object'),
  corrects_measurement_id INTEGER NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT body_measurements_unit_check CHECK (
    (measurement_type = 'age' AND unit = 'years')
    OR (measurement_type = 'height' AND unit IN ('cm', 'in'))
    OR (measurement_type = 'weight' AND unit IN ('kg', 'lb'))
  ),
  CONSTRAINT body_measurements_id_user_unique UNIQUE (id, user_id),
  CONSTRAINT body_measurements_correction_fk FOREIGN KEY (corrects_measurement_id, user_id)
    REFERENCES body_measurements(id, user_id) ON DELETE RESTRICT,
  CONSTRAINT body_measurements_not_self_correcting CHECK (
    corrects_measurement_id IS NULL OR corrects_measurement_id <> id
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_body_measurements_single_correction
  ON body_measurements(user_id, corrects_measurement_id)
  WHERE corrects_measurement_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_body_measurements_user_type_time
  ON body_measurements(user_id, measurement_type, observed_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS nutrition_target_snapshots (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  primary_goal_code VARCHAR(80) NOT NULL
    REFERENCES goal_catalog(code) ON DELETE RESTRICT,
  calculation_inputs JSONB NOT NULL CHECK (jsonb_typeof(calculation_inputs) = 'object'),
  calculator_id VARCHAR(80) NOT NULL CHECK (btrim(calculator_id) <> ''),
  calculator_version VARCHAR(80) NULL,
  bmr NUMERIC(10, 2) NOT NULL CHECK (bmr >= 0),
  maintenance_calories NUMERIC(10, 2) NOT NULL CHECK (maintenance_calories >= 0),
  target_calories NUMERIC(10, 2) NOT NULL CHECK (target_calories >= 0),
  target_protein_g NUMERIC(10, 2) NOT NULL CHECK (target_protein_g >= 0),
  target_carbohydrates_g NUMERIC(10, 2) NOT NULL CHECK (target_carbohydrates_g >= 0),
  target_fat_g NUMERIC(10, 2) NOT NULL CHECK (target_fat_g >= 0),
  effective_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reason_code VARCHAR(80) NOT NULL CHECK (btrim(reason_code) <> ''),
  source_code VARCHAR(80) NOT NULL CHECK (btrim(source_code) <> ''),
  legacy_unverified BOOLEAN NOT NULL DEFAULT FALSE,
  supersedes_snapshot_id INTEGER NULL,
  CONSTRAINT nutrition_target_snapshots_id_user_unique UNIQUE (id, user_id),
  CONSTRAINT nutrition_target_snapshots_supersedes_fk
    FOREIGN KEY (supersedes_snapshot_id, user_id)
    REFERENCES nutrition_target_snapshots(id, user_id) ON DELETE RESTRICT,
  CONSTRAINT nutrition_target_snapshots_not_self_superseding CHECK (
    supersedes_snapshot_id IS NULL OR supersedes_snapshot_id <> id
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_nutrition_target_snapshot_single_successor
  ON nutrition_target_snapshots(user_id, supersedes_snapshot_id)
  WHERE supersedes_snapshot_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nutrition_target_snapshots_user_effective
  ON nutrition_target_snapshots(user_id, effective_at DESC, id DESC);

-- Copy only the current stored profile values. The version and historical
-- effective date are unknown; this snapshot becomes effective at cutover and
-- must not be used to assert targets for earlier dates.
INSERT INTO nutrition_target_snapshots (
  user_id, primary_goal_code, calculation_inputs, calculator_id, calculator_version,
  bmr, maintenance_calories, target_calories, target_protein_g,
  target_carbohydrates_g, target_fat_g, effective_at, reason_code, source_code,
  legacy_unverified
)
SELECT p.user_id, p.goal,
       jsonb_build_object(
         'age', p.age, 'gender', p.gender, 'height_cm', p.height_cm,
         'weight_kg', p.weight_kg, 'activity_level', p.activity_level, 'goal', p.goal
       ),
       'unknown_legacy', NULL,
       p.bmr, p.maintenance_calories, p.target_calories, p.target_protein_g,
       p.target_carbohydrates_g, p.target_fat_g,
       CURRENT_TIMESTAMP, 'legacy_profile_backfill', 'migration_011', TRUE
FROM user_profiles p
WHERE NOT EXISTS (
  SELECT 1 FROM nutrition_target_snapshots s WHERE s.user_id = p.user_id
);

CREATE TABLE IF NOT EXISTS food_preferences (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preference_type VARCHAR(20) NOT NULL
    CHECK (preference_type IN ('dietary_choice', 'food_like', 'food_dislike')),
  preference_code VARCHAR(80) NULL,
  food_id INTEGER NULL REFERENCES foods(id) ON DELETE RESTRICT,
  display_value VARCHAR(255) NULL CHECK (display_value IS NULL OR btrim(display_value) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT food_preferences_shape_check CHECK (
    (preference_type = 'dietary_choice'
      AND preference_code IS NOT NULL
      AND preference_code ~ '^[a-z][a-z0-9_]{0,79}$'
      AND food_id IS NULL AND display_value IS NULL)
    OR (preference_type IN ('food_like', 'food_dislike')
      AND preference_code IS NULL
      AND ((food_id IS NOT NULL AND display_value IS NULL)
        OR (food_id IS NULL AND display_value IS NOT NULL)))
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_food_preferences_user_code
  ON food_preferences(user_id, preference_type, preference_code)
  WHERE preference_code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_food_preferences_user_food
  ON food_preferences(user_id, preference_type, food_id)
  WHERE food_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_food_preferences_user_display
  ON food_preferences(user_id, preference_type, lower(btrim(display_value)))
  WHERE display_value IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_food_preferences_user_type
  ON food_preferences(user_id, preference_type);

-- Lifestyle values are catalog-backed JSON, not arbitrary key/value data.
-- This phase seeds no types: each type needs an approved use and a versioned
-- runtime schema before any value can be stored.
CREATE TABLE IF NOT EXISTS lifestyle_preference_types (
  preference_code VARCHAR(80) NOT NULL,
  schema_version SMALLINT NOT NULL CHECK (schema_version > 0),
  product_purpose VARCHAR(255) NOT NULL CHECK (btrim(product_purpose) <> ''),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (preference_code, schema_version),
  CONSTRAINT lifestyle_preference_code_format CHECK (preference_code ~ '^[a-z][a-z0-9_]{0,79}$')
);

CREATE TABLE IF NOT EXISTS user_lifestyle_preferences (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preference_code VARCHAR(80) NOT NULL,
  schema_version SMALLINT NOT NULL,
  preference_value JSONB NOT NULL CHECK (jsonb_typeof(preference_value) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_lifestyle_preference_type_fk
    FOREIGN KEY (preference_code, schema_version)
    REFERENCES lifestyle_preference_types(preference_code, schema_version) ON DELETE RESTRICT,
  CONSTRAINT user_lifestyle_preferences_user_code_unique UNIQUE (user_id, preference_code)
);
CREATE INDEX IF NOT EXISTS idx_user_lifestyle_preferences_user
  ON user_lifestyle_preferences(user_id);

CREATE TABLE IF NOT EXISTS recommendation_contexts (
  id UUID PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  food_id INTEGER NULL REFERENCES foods(id) ON DELETE SET NULL,
  ranking_version VARCHAR(80) NULL,
  context JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(context) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT recommendation_contexts_id_user_unique UNIQUE (id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_recommendation_contexts_user_created
  ON recommendation_contexts(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS recommendation_feedback (
  id SERIAL PRIMARY KEY,
  context_id UUID NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_type VARCHAR(12) NOT NULL CHECK (event_type IN ('set', 'withdraw')),
  feedback_code VARCHAR(40) NULL CHECK (feedback_code IS NULL OR feedback_code IN (
    'like', 'not_interested', 'too_expensive', 'takes_too_long',
    'does_not_match_preferences', 'already_eaten_recently'
  )),
  supersedes_feedback_id INTEGER NULL,
  idempotency_key UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT recommendation_feedback_context_user_fk
    FOREIGN KEY (context_id, user_id)
    REFERENCES recommendation_contexts(id, user_id) ON DELETE RESTRICT,
  CONSTRAINT recommendation_feedback_id_user_unique UNIQUE (id, user_id),
  CONSTRAINT recommendation_feedback_supersedes_fk
    FOREIGN KEY (supersedes_feedback_id, user_id)
    REFERENCES recommendation_feedback(id, user_id) ON DELETE RESTRICT,
  CONSTRAINT recommendation_feedback_event_shape CHECK (
    (event_type = 'set' AND feedback_code IS NOT NULL AND supersedes_feedback_id IS NULL)
    OR (event_type = 'withdraw' AND feedback_code IS NULL AND supersedes_feedback_id IS NOT NULL)
  ),
  CONSTRAINT recommendation_feedback_not_self_superseding CHECK (
    supersedes_feedback_id IS NULL OR supersedes_feedback_id <> id
  ),
  CONSTRAINT recommendation_feedback_idempotency_unique UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_recommendation_feedback_one_root
  ON recommendation_feedback(user_id, context_id)
  WHERE supersedes_feedback_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_recommendation_feedback_one_successor
  ON recommendation_feedback(user_id, supersedes_feedback_id)
  WHERE supersedes_feedback_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_recommendation_feedback_user_context
  ON recommendation_feedback(user_id, context_id, created_at DESC);

-- Appending only to existing immutable rows makes these self-referential
-- histories acyclic. Feedback also validates withdrawal state and context.
CREATE OR REPLACE FUNCTION reject_personalization_history_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE OR REPLACE FUNCTION enforce_body_measurement_correction_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior_measurement_type VARCHAR(16);
BEGIN
  IF NEW.corrects_measurement_id IS NULL THEN RETURN NEW; END IF;
  SELECT measurement_type INTO prior_measurement_type
    FROM body_measurements
    WHERE id = NEW.corrects_measurement_id AND user_id = NEW.user_id
    FOR UPDATE;
  IF NOT FOUND OR prior_measurement_type <> NEW.measurement_type THEN
    RAISE EXCEPTION 'correction must reference an existing same-user measurement of the same type'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_target_snapshot_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior_effective_at TIMESTAMPTZ;
BEGIN
  IF NEW.supersedes_snapshot_id IS NULL THEN RETURN NEW; END IF;
  SELECT effective_at INTO prior_effective_at
    FROM nutrition_target_snapshots
    WHERE id = NEW.supersedes_snapshot_id AND user_id = NEW.user_id
    FOR UPDATE;
  IF NOT FOUND OR NEW.effective_at <= prior_effective_at THEN
    RAISE EXCEPTION 'successor snapshot must reference an existing same-user snapshot and have a later effective time'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_recommendation_feedback_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior_event_type VARCHAR(12);
  prior_context_id UUID;
BEGIN
  IF NEW.event_type = 'set' THEN
    IF NEW.supersedes_feedback_id IS NOT NULL THEN
      RAISE EXCEPTION 'set events must be root events' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  SELECT event_type, context_id
    INTO prior_event_type, prior_context_id
    FROM recommendation_feedback
    WHERE id = NEW.supersedes_feedback_id AND user_id = NEW.user_id
    FOR UPDATE;

  IF NOT FOUND OR prior_event_type <> 'set' OR prior_context_id <> NEW.context_id THEN
    RAISE EXCEPTION 'withdrawal must reference an existing set event for the same user and context'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM recommendation_feedback
    WHERE supersedes_feedback_id = NEW.supersedes_feedback_id
  ) THEN
    RAISE EXCEPTION 'feedback event has already been superseded' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS recommendation_feedback_validate_insert ON recommendation_feedback;
CREATE TRIGGER recommendation_feedback_validate_insert
  BEFORE INSERT ON recommendation_feedback
  FOR EACH ROW EXECUTE FUNCTION enforce_recommendation_feedback_insert();

DROP TRIGGER IF EXISTS body_measurements_validate_correction ON body_measurements;
CREATE TRIGGER body_measurements_validate_correction
  BEFORE INSERT ON body_measurements
  FOR EACH ROW EXECUTE FUNCTION enforce_body_measurement_correction_insert();
DROP TRIGGER IF EXISTS nutrition_target_snapshots_validate_successor ON nutrition_target_snapshots;
CREATE TRIGGER nutrition_target_snapshots_validate_successor
  BEFORE INSERT ON nutrition_target_snapshots
  FOR EACH ROW EXECUTE FUNCTION enforce_target_snapshot_insert();

DROP TRIGGER IF EXISTS body_measurements_append_only ON body_measurements;
CREATE TRIGGER body_measurements_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON body_measurements
  FOR EACH STATEMENT EXECUTE FUNCTION reject_personalization_history_mutation();
DROP TRIGGER IF EXISTS nutrition_target_snapshots_append_only ON nutrition_target_snapshots;
CREATE TRIGGER nutrition_target_snapshots_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON nutrition_target_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION reject_personalization_history_mutation();
DROP TRIGGER IF EXISTS recommendation_feedback_append_only ON recommendation_feedback;
CREATE TRIGGER recommendation_feedback_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON recommendation_feedback
  FOR EACH STATEMENT EXECUTE FUNCTION reject_personalization_history_mutation();
-- Consent events are retained for explicit future review. RESTRICT is
-- intentional: account deletion must use a reviewed retention workflow.
CREATE TABLE IF NOT EXISTS user_consents (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  purpose_code VARCHAR(80) NOT NULL CHECK (purpose_code ~ '^[a-z][a-z0-9_]{0,79}$'),
  policy_version VARCHAR(80) NOT NULL CHECK (btrim(policy_version) <> ''),
  event_type VARCHAR(12) NOT NULL CHECK (event_type IN ('granted', 'withdrawn')),
  source_code VARCHAR(40) NOT NULL CHECK (btrim(source_code) <> ''),
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(provenance) = 'object'),
  idempotency_key UUID NOT NULL,
  event_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT user_consents_idempotency_unique UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_user_consents_user_purpose_event
  ON user_consents(user_id, purpose_code, event_at DESC, id DESC);
DROP TRIGGER IF EXISTS user_consents_append_only ON user_consents;
CREATE TRIGGER user_consents_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON user_consents
  FOR EACH STATEMENT EXECUTE FUNCTION reject_personalization_history_mutation();

CREATE TABLE IF NOT EXISTS onboarding_progress (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  flow_code VARCHAR(80) NOT NULL CHECK (flow_code ~ '^[a-z][a-z0-9_]{0,79}$'),
  flow_version VARCHAR(40) NOT NULL CHECK (btrim(flow_version) <> ''),
  current_stage VARCHAR(80) NOT NULL CHECK (btrim(current_stage) <> ''),
  status VARCHAR(16) NOT NULL CHECK (status IN ('not_started', 'in_progress', 'completed', 'legacy_complete')),
  started_at TIMESTAMPTZ NULL,
  completed_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT onboarding_progress_id_user_unique UNIQUE (id, user_id),
  CONSTRAINT onboarding_progress_version_unique UNIQUE (user_id, flow_code, flow_version),
  CONSTRAINT onboarding_progress_completion_check CHECK (
    (status = 'completed' AND completed_at IS NOT NULL)
    OR (status <> 'completed' AND completed_at IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_onboarding_progress_one_open_flow
  ON onboarding_progress(user_id, flow_code)
  WHERE status IN ('not_started', 'in_progress');
CREATE INDEX IF NOT EXISTS idx_onboarding_progress_user_updated
  ON onboarding_progress(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS onboarding_section_progress (
  user_id INTEGER NOT NULL,
  progress_id INTEGER NOT NULL,
  section_code VARCHAR(80) NOT NULL CHECK (section_code ~ '^[a-z][a-z0-9_]{0,79}$'),
  answer_state VARCHAR(16) NOT NULL
    CHECK (answer_state IN ('not_answered', 'answered', 'explicit_none', 'skipped')),
  resolved_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (progress_id, section_code),
  CONSTRAINT onboarding_section_progress_owner_fk
    FOREIGN KEY (progress_id, user_id)
    REFERENCES onboarding_progress(id, user_id) ON DELETE CASCADE,
  CONSTRAINT onboarding_section_progress_resolution_check CHECK (
    (answer_state = 'not_answered' AND resolved_at IS NULL)
    OR (answer_state <> 'not_answered' AND resolved_at IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_onboarding_section_progress_user
  ON onboarding_section_progress(user_id, progress_id);

-- Existing profiled users have completed the old required profile flow. This
-- marker prevents forcing them through it again; it makes no assertion that
-- optional personalization questions or consent were answered.
INSERT INTO onboarding_progress (
  user_id, flow_code, flow_version, current_stage, status, updated_at
)
SELECT p.user_id, 'nutrition_setup', 'legacy_profile_v1', 'profile_already_complete',
       'legacy_complete', CURRENT_TIMESTAMP
FROM user_profiles p
WHERE NOT EXISTS (
  SELECT 1 FROM onboarding_progress op
  WHERE op.user_id = p.user_id AND op.flow_code = 'nutrition_setup'
);

COMMIT;
