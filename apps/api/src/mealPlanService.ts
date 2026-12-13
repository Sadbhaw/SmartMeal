import { Pool } from "pg";
import {
  calculatePlannedNutrition,
  PlannedFoodItem,
  PlannedNutritionTotals,
} from "./mealPlanNutrition.js";

/**
 * Stage 7 — Meal Plan Service (Task 3).
 *
 * CRUD for a user's planned meals on a given date. A plan is a single row in
 * `meal_plans` (one per user per date, enforced by migration 006) with zero or
 * more rows in `meal_plan_items`. Planned meals are intentionally separate from
 * actual consumed meal entries (`meal_entries`).
 *
 * Conventions mirror the existing services (mealService, groceryService):
 *   - The service receives a `pg` Pool and exposes async methods.
 *   - Errors are plain `Error`s with stable, human-readable messages.
 *   - Nutrition values are read from the `foods` table (authoritative) and
 *     combined with `calculatePlannedNutrition` (no duplicated math).
 *   - Multi-step writes (auto-create plan + insert item) run in a transaction
 *     with the client always released, including on failure.
 */

/** Meal categories allowed on a planned item (matches migration 006 CHECK). */
export const MEAL_PLAN_CATEGORIES = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
] as const;

export type MealPlanCategory = (typeof MEAL_PLAN_CATEGORIES)[number];

export const MAX_PERSISTED_SERVINGS = 99_999_999.9999;
export const isValidPlannedServings = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value > 0 &&
  value <= MAX_PERSISTED_SERVINGS &&
  Math.abs(value * 10_000 - Math.round(value * 10_000)) < 1e-7;

/** A single planned food item with its food's per-serving nutrition. */
export interface MealPlanItem {
  id: number;
  food_id: number;
  meal_type: MealPlanCategory;
  servings: number;
  food_name: string;
  food_serving_size: number;
  food_serving_unit: string;
  calories_per_serving: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
  fiber_g: number | null;
  created_at: string;
}

/** A user's plan for a date, its items, and the combined nutrition totals. */
export interface MealPlan {
  id: number | null;
  user_id: number;
  plan_date: string;
  items: MealPlanItem[];
  totals: PlannedNutritionTotals;
  totals_by_meal: Record<MealPlanCategory, PlannedNutritionTotals>;
}

const ZERO_TOTALS: PlannedNutritionTotals = {
  calories: 0,
  protein_g: 0,
  carbohydrates_g: 0,
  fat_g: 0,
  fiber_g: 0,
};
const zeroTotalsByMeal = (): Record<MealPlanCategory, PlannedNutritionTotals> => ({
  breakfast: { ...ZERO_TOTALS }, lunch: { ...ZERO_TOTALS },
  dinner: { ...ZERO_TOTALS }, snack: { ...ZERO_TOTALS },
});

/**
 * Fields that may be changed on an existing planned item. `foodId` is optional
 * so callers can update only servings and/or meal type.
 */
export interface UpdatePlannedFoodInput {
  foodId?: number;
  mealType?: MealPlanCategory;
  servings?: number;
}

export class MealPlanService {
  constructor(private pool: Pool) {}

  /**
   * Return the user's plan for a date. When no plan row exists, an empty plan
   * representation is returned WITHOUT inserting a database row.
   */
  async getPlanByDate(
    userId: number,
    date: string,
    queryable: Pick<Pool, "query"> = this.pool
  ): Promise<MealPlan> {
    const planResult = await queryable.query(
      `SELECT id, user_id, TO_CHAR(plan_date, 'YYYY-MM-DD') AS plan_date
       FROM meal_plans WHERE user_id = $1 AND plan_date = $2`,
      [userId, date]
    );

    const planRow = planResult.rows[0];

    if (!planRow) {
      return {
        id: null,
        user_id: userId,
        plan_date: date,
        items: [],
        totals: { ...ZERO_TOTALS },
        totals_by_meal: zeroTotalsByMeal(),
      };
    }

    const items = await this.loadItems(planRow.id, queryable);
    return {
      id: planRow.id,
      user_id: planRow.user_id,
      plan_date: planRow.plan_date,
      items,
      totals: this.computeTotals(items),
      totals_by_meal: this.computeTotalsByMeal(items),
    };
  }

  /**
   * Add a planned food. Validates the food, meal type, and servings, then
   * creates the plan (if it does not exist) and the item in a single
   * transaction. Returns the updated plan.
   */
  async addPlannedFood(
    userId: number,
    date: string,
    foodId: number,
    mealType: string,
    servings: number
  ): Promise<MealPlan> {
    await this.validateFood(foodId);
    this.validateMealType(mealType);
    this.validateServings(servings);

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      // Auto-create the plan for this date if it does not exist.
      const planResult = await client.query(
        `INSERT INTO meal_plans (user_id, plan_date)
         VALUES ($1, $2)
         ON CONFLICT (user_id, plan_date) DO UPDATE SET user_id = EXCLUDED.user_id
         RETURNING id`,
        [userId, date]
      );
      const planId = planResult.rows[0].id;

      await client.query(
        `INSERT INTO meal_plan_items (plan_id, food_id, meal_type, servings)
         VALUES ($1, $2, $3, $4)`,
        [planId, foodId, mealType, servings]
      );

      await client.query("COMMIT");
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignore rollback failures; the client will be released below.
      }
      throw err;
    } finally {
      client.release();
    }

    return this.getPlanByDate(userId, date);
  }

  /**
   * Update an existing planned item. Ownership is validated through the user's
   * meal plan, so one user can never update another user's item. Returns the
   * updated plan.
   */
  async updatePlannedFood(
    userId: number,
    date: string,
    itemId: number,
    updates: UpdatePlannedFoodInput
  ): Promise<MealPlan> {
    const planId = await this.getOwnedPlanId(userId, date);
    if (planId === null) {
      throw new Error("Meal plan item not found");
    }

    const ownership = await this.pool.query(
      `SELECT id FROM meal_plan_items WHERE id = $1 AND plan_id = $2`,
      [itemId, planId]
    );
    if (ownership.rows.length === 0) {
      throw new Error("Meal plan item not found");
    }

    const hasFood = updates.foodId !== undefined;
    const hasMealType = updates.mealType !== undefined;
    const hasServings = updates.servings !== undefined;

    if (!hasFood && !hasMealType && !hasServings) {
      return this.getPlanByDate(userId, date);
    }

    if (hasFood) {
      await this.validateFood(updates.foodId as number);
    }
    if (hasMealType) {
      this.validateMealType(updates.mealType as string);
    }
    if (hasServings) {
      this.validateServings(updates.servings as number);
    }

    const result = await this.pool.query(
      `UPDATE meal_plan_items SET
         food_id = COALESCE($2, food_id),
         meal_type = COALESCE($3, meal_type),
         servings = COALESCE($4, servings),
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND plan_id = $5
       RETURNING id`,
      [
        itemId,
        hasFood ? updates.foodId : null,
        hasMealType ? updates.mealType : null,
        hasServings ? updates.servings : null,
        planId,
      ]
    );

    if (result.rowCount === 0) {
      throw new Error("Meal plan item not found");
    }

    return this.getPlanByDate(userId, date);
  }

  /**
   * Remove a planned item. Ownership is validated through the user's meal
   * plan, so one user can never delete another user's item. Returns the
   * updated plan.
   */
  async removePlannedFood(
    userId: number,
    date: string,
    itemId: number
  ): Promise<MealPlan> {
    const planId = await this.getOwnedPlanId(userId, date);
    if (planId === null) {
      throw new Error("Meal plan item not found");
    }

    const result = await this.pool.query(
      `DELETE FROM meal_plan_items WHERE id = $1 AND plan_id = $2`,
      [itemId, planId]
    );

    if (result.rowCount === 0) {
      throw new Error("Meal plan item not found");
    }

    return this.getPlanByDate(userId, date);
  }

  /**
   * Resolve the user's plan id for a date, or null when no plan exists. Used to
   * scope item lookups to the caller's own plan (ownership validation).
   */
  private async getOwnedPlanId(
    userId: number,
    date: string
  ): Promise<number | null> {
    const result = await this.pool.query(
      `SELECT id FROM meal_plans WHERE user_id = $1 AND plan_date = $2`,
      [userId, date]
    );
    return result.rows.length > 0 ? result.rows[0].id : null;
  }

  /** Load and normalize all items for a plan, joined with food nutrition. */
  private async loadItems(planId: number, queryable: Pick<Pool, "query"> = this.pool): Promise<MealPlanItem[]> {
    const result = await queryable.query(
      `SELECT
         mpi.id,
         mpi.food_id,
         mpi.meal_type,
         mpi.servings,
         mpi.created_at,
         f.name AS food_name,
         f.serving_size AS food_serving_size,
         f.serving_unit AS food_serving_unit,
         f.calories_per_serving,
         f.protein_g,
         f.carbohydrates_g,
         f.fat_g,
         f.fiber_g
       FROM meal_plan_items mpi
       JOIN foods f ON mpi.food_id = f.id
       WHERE mpi.plan_id = $1
       ORDER BY mpi.created_at ASC, mpi.id ASC`,
      [planId]
    );

    return result.rows.map((row) => ({
      id: row.id,
      food_id: row.food_id,
      meal_type: row.meal_type,
      servings: Number(row.servings),
      food_name: row.food_name,
      food_serving_size: Number(row.food_serving_size),
      food_serving_unit: row.food_serving_unit,
      calories_per_serving: Number(row.calories_per_serving),
      protein_g: Number(row.protein_g),
      carbohydrates_g: Number(row.carbohydrates_g),
      fat_g: Number(row.fat_g),
      fiber_g: row.fiber_g === null ? null : Number(row.fiber_g),
      created_at: row.created_at,
    }));
  }

  /** Combine item nutrition using the shared, authoritative helper. */
  private computeTotals(items: MealPlanItem[]): PlannedNutritionTotals {
    const plannedItems: PlannedFoodItem[] = items.map((item) => ({
      calories_per_serving: item.calories_per_serving,
      protein_g: item.protein_g,
      carbohydrates_g: item.carbohydrates_g,
      fat_g: item.fat_g,
      fiber_g: item.fiber_g,
      servings: item.servings,
    }));
    return calculatePlannedNutrition(plannedItems);
  }

  /** Per-meal summaries use the same authoritative calculator as plan totals. */
  private computeTotalsByMeal(items: MealPlanItem[]): Record<MealPlanCategory, PlannedNutritionTotals> {
    const result = zeroTotalsByMeal();
    for (const category of MEAL_PLAN_CATEGORIES) {
      result[category] = this.computeTotals(items.filter((item) => item.meal_type === category));
    }
    return result;
  }

  /** Ensure the food exists; throws "Food not found" otherwise. */
  private async validateFood(foodId: number): Promise<void> {
    const result = await this.pool.query(
      `SELECT id FROM foods WHERE id = $1`,
      [foodId]
    );
    if (result.rows.length === 0) {
      throw new Error("Food not found");
    }
  }

  /** Ensure the meal type is one of the allowed categories. */
  private validateMealType(mealType: string): void {
    if (!MEAL_PLAN_CATEGORIES.includes(mealType as MealPlanCategory)) {
      throw new Error(
        "Invalid meal type. Must be one of: breakfast, lunch, dinner, snack"
      );
    }
  }

  /** Ensure servings fits the persisted DECIMAL(12,4) contract. */
  private validateServings(servings: number): void {
    if (!isValidPlannedServings(servings)) {
      throw new Error("Servings must be positive with at most four decimal places");
    }
  }
}
