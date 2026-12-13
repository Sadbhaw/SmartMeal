-- 007_add_updated_at_to_meal_plan_items.sql
-- Adds the missing updated_at column to meal_plan_items, matching the
-- convention used by every other table in the codebase and required by
-- MealPlanService.updatePlannedFood.

ALTER TABLE meal_plan_items
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;