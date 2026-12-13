-- P1 corrective hardening. This is a forward migration for databases where
-- migration 011 was already recorded before the reviewed constraints landed.
BEGIN;

-- No secondary goal vocabulary has been approved in project documentation.
-- Keep the catalog limited to the three supported nutrition goals until a
-- separate approved taxonomy migration adds secondary entries.
DO $catalog_preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM goal_catalog
    WHERE category <> 'nutrition'
       OR code NOT IN ('weight_loss', 'maintenance', 'muscle_gain')
       OR NOT target_calculation_supported
  ) THEN
    RAISE EXCEPTION 'Migration 012 cannot restrict goal_catalog: incompatible catalog rows exist.'
      USING ERRCODE = '23514',
            HINT = 'Manual review or a separately approved goal taxonomy migration is required; no catalog rows were changed.';
  END IF;
END;
$catalog_preflight$;

ALTER TABLE goal_catalog DROP CONSTRAINT IF EXISTS goal_catalog_category_support_check;
ALTER TABLE goal_catalog ADD CONSTRAINT goal_catalog_category_support_check CHECK (
  category = 'nutrition'
  AND code IN ('weight_loss', 'maintenance', 'muscle_gain')
  AND target_calculation_supported
);

ALTER TABLE recommendation_feedback DROP CONSTRAINT IF EXISTS recommendation_feedback_event_shape;
ALTER TABLE recommendation_feedback ADD CONSTRAINT recommendation_feedback_event_shape CHECK (
  (event_type = 'set' AND feedback_code IS NOT NULL AND supersedes_feedback_id IS NULL)
  OR (event_type = 'withdraw' AND feedback_code IS NULL AND supersedes_feedback_id IS NOT NULL)
);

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

  SELECT event_type, context_id INTO prior_event_type, prior_context_id
    FROM recommendation_feedback
    WHERE id = NEW.supersedes_feedback_id AND user_id = NEW.user_id
    FOR UPDATE;
  IF NOT FOUND OR prior_event_type <> 'set' OR prior_context_id <> NEW.context_id THEN
    RAISE EXCEPTION 'withdrawal must reference an existing set event for the same user and context'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM recommendation_feedback WHERE supersedes_feedback_id = NEW.supersedes_feedback_id) THEN
    RAISE EXCEPTION 'feedback event has already been superseded' USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS body_measurements_validate_correction ON body_measurements;
CREATE TRIGGER body_measurements_validate_correction
  BEFORE INSERT ON body_measurements
  FOR EACH ROW EXECUTE FUNCTION enforce_body_measurement_correction_insert();
DROP TRIGGER IF EXISTS nutrition_target_snapshots_validate_successor ON nutrition_target_snapshots;
CREATE TRIGGER nutrition_target_snapshots_validate_successor
  BEFORE INSERT ON nutrition_target_snapshots
  FOR EACH ROW EXECUTE FUNCTION enforce_target_snapshot_insert();
DROP TRIGGER IF EXISTS recommendation_feedback_validate_insert ON recommendation_feedback;
CREATE TRIGGER recommendation_feedback_validate_insert
  BEFORE INSERT ON recommendation_feedback
  FOR EACH ROW EXECUTE FUNCTION enforce_recommendation_feedback_insert();

DROP TRIGGER IF EXISTS body_measurements_append_only ON body_measurements;
CREATE TRIGGER body_measurements_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON body_measurements
  FOR EACH STATEMENT EXECUTE FUNCTION reject_personalization_history_mutation();
DROP TRIGGER IF EXISTS nutrition_target_snapshots_append_only ON nutrition_target_snapshots;
CREATE TRIGGER nutrition_target_snapshots_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON nutrition_target_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION reject_personalization_history_mutation();
DROP TRIGGER IF EXISTS recommendation_feedback_append_only ON recommendation_feedback;
CREATE TRIGGER recommendation_feedback_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON recommendation_feedback
  FOR EACH STATEMENT EXECUTE FUNCTION reject_personalization_history_mutation();
DROP TRIGGER IF EXISTS user_consents_append_only ON user_consents;
CREATE TRIGGER user_consents_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON user_consents
  FOR EACH STATEMENT EXECUTE FUNCTION reject_personalization_history_mutation();

COMMIT;
