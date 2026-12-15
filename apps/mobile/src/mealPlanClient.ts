import { authClient } from "./authClient";
import { normalizeMealPlanResponse } from "./mealPlanResponse";

/** Meal categories allowed on a planned item (matches backend MEAL_TYPES). */
export const MEAL_PLAN_CATEGORIES = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
] as const;

export type MealPlanCategory = (typeof MEAL_PLAN_CATEGORIES)[number];

/** Combined nutrition totals for a planned set of food items. */
export interface MealPlanTotals {
  calories: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
  fiber_g: number;
}

export type MealPlanMealNutrition = Partial<Record<keyof MealPlanTotals, number | null>>;
export type MealPlanTotalsByMeal = Record<MealPlanCategory, MealPlanMealNutrition | undefined>;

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
  totals: MealPlanTotals;
  totals_by_meal: MealPlanTotalsByMeal;
}

/** Payload for adding a planned food item. */
export interface AddPlannedItemInput {
  food_id: number;
  meal_type: MealPlanCategory;
  servings: number;
}

/** Payload for partially updating a planned food item. */
export interface UpdatePlannedItemInput {
  food_id?: number;
  meal_type?: MealPlanCategory;
  servings?: number;
}

class MealPlanClient {
  async getMealPlan(date: string): Promise<MealPlan> {
    const response = await authClient.send(`/api/meal-plan/${date}`, {
      method: "GET",
    });

    if (!response.ok) {
      throw new Error("Failed to fetch meal plan");
    }

    const data = await response.json();
    return normalizeMealPlanResponse(data.data);
  }

  async addPlannedItem(
    date: string,
    input: AddPlannedItemInput
  ): Promise<MealPlan> {
    const response = await authClient.send(`/api/meal-plan/${date}/items`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        food_id: input.food_id,
        meal_type: input.meal_type,
        servings: input.servings,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to add planned item");
    }

    const data = await response.json();
    return normalizeMealPlanResponse(data.data);
  }

  async updatePlannedItem(
    date: string,
    itemId: number,
    input: UpdatePlannedItemInput
  ): Promise<MealPlan> {
    const response = await authClient.send(`/api/meal-plan/${date}/items/${itemId}`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          food_id: input.food_id,
          meal_type: input.meal_type,
          servings: input.servings,
        }),
      }
    );

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to update planned item");
    }

    const data = await response.json();
    return normalizeMealPlanResponse(data.data);
  }

  async removePlannedItem(date: string, itemId: number): Promise<MealPlan> {
    const response = await authClient.send(`/api/meal-plan/${date}/items/${itemId}`,
      {
        method: "DELETE",
      }
    );

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || "Failed to remove planned item");
    }

    const data = await response.json();
    return normalizeMealPlanResponse(data.data);
  }
}

export const mealPlanClient = new MealPlanClient();
