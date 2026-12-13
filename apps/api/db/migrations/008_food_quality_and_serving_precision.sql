-- Enforce the quality rules already satisfied by the current foods dataset.
ALTER TABLE foods
  ADD CONSTRAINT foods_name_nonblank CHECK (btrim(name) <> ''),
  ADD CONSTRAINT foods_serving_unit_nonblank CHECK (btrim(serving_unit) <> ''),
  ADD CONSTRAINT foods_fiber_nonnegative CHECK (fiber_g IS NULL OR fiber_g >= 0);

-- Keep existing serving counts exact while allowing useful g/ml conversions.
ALTER TABLE meal_plan_items
  ALTER COLUMN servings TYPE DECIMAL(12, 4)
  USING servings::DECIMAL(12, 4);
