import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { MealService } from "./mealService.js";
import { FoodService, Food } from "./foodService.js";
import { GroceryService } from "./groceryService.js";
import {
  recommendFoods,
  RecommendationInput,
  RecommendationResult,
  CandidateFood,
  InventorySignal,
} from "./recommendationEngine.js";
import { withTransaction } from "./transactions.js";
import { PersonalizationError } from "./personalizationService.js";

export class RecommendationService {
  private mealService: MealService;
  private foodService: FoodService;
  private groceryService: GroceryService;

  constructor(pool: Pool) {
    this.pool = pool;
    this.mealService = new MealService(pool);
    this.foodService = new FoodService(pool);
    this.groceryService = new GroceryService(pool);
  }

  private readonly pool: Pool;

  /**
   * Generate deterministic meal recommendations for a user on a given date.
   *
   * - Targets come from the user's profile (Stage 2 nutrition targets).
   * - Consumed totals come from the user's logged meals for the date.
   * - Candidates are the validated food database (all foods in the table).
   * - Inventory items act as a preference bonus only; only items with a
   *   verified food_id are used. Free-text items (food_id = NULL) are
   *   excluded from nutrition calculations.
   */
  /**
   * Fetch the full validated food database using bounded pagination.
   *
   * FoodService only exposes paginated reads (searchFoods), so we page
   * through the table in fixed-size batches until the total is reached.
   */
  private async fetchAllFoods(): Promise<Food[]> {
    const pageSize = 500;
    const foods: Food[] = [];
    let offset = 0;

    while (true) {
      const page = await this.foodService.searchFoods(undefined, undefined, pageSize, offset);
      foods.push(...page.foods);
      if (page.foods.length < pageSize || foods.length >= page.total) {
        break;
      }
      offset += pageSize;
    }

    return foods;
  }

  async getRecommendations(userId: number, date: string): Promise<RecommendationResult> {
    const [summary, foods, inventory] = await Promise.all([
      this.mealService.getDailyNutritionSummary(userId, date),
      this.fetchAllFoods(),
      this.groceryService.getItems(userId),
    ]);

    if (!summary.targets || summary.target_status === "unavailable") {
      throw new PersonalizationError("Nutrition setup is required for recommendations", 409, "nutrition_setup_required");
    }
    if (summary.target_status !== "verified") {
      throw new PersonalizationError("A verified effective nutrition target is required for recommendations", 409, "nutrition_target_unverified");
    }
    const targets = summary.targets;

    const consumed = {
      calories: summary.consumed.calories,
      protein_g: summary.consumed.protein_g,
      carbohydrates_g: summary.consumed.carbohydrates_g,
      fat_g: summary.consumed.fat_g,
    };

    const candidates: CandidateFood[] = foods
      .map((f) => ({
        id: f.id,
        name: f.name,
        category_name: f.category_name,
        serving_size: Number(f.serving_size),
        serving_unit: f.serving_unit,
        calories_per_serving: Number(f.calories_per_serving),
        protein_g: Number(f.protein_g),
        carbohydrates_g: Number(f.carbohydrates_g),
        fat_g: Number(f.fat_g),
        fiber_g: f.fiber_g === null ? null : Number(f.fiber_g),
      }));

    const inventorySignals: InventorySignal[] = inventory.map((item) => ({
      food_id: item.food_id,
      name: item.name,
    }));

    const input: RecommendationInput = {
      targets,
      consumed,
      candidates,
      inventory: inventorySignals,
    };

    const result = recommendFoods(input);
    if (result.recommendations.length === 0) return result;
    const contexts = result.recommendations.map((recommendation, rank) => ({
      id: randomUUID(),
      foodId: recommendation.food.id,
      rank,
      score: recommendation.score,
      suggestedServings: recommendation.suggested_servings,
    }));
    await withTransaction(this.pool, async (client) => {
      for (const context of contexts) {
        await client.query(
          `INSERT INTO recommendation_contexts(id,user_id,food_id,ranking_version,context)
           VALUES($1,$2,$3,'deterministic_v1',$4::jsonb)`,
          [context.id, userId, context.foodId, JSON.stringify({ date, rank: context.rank, score: context.score, suggested_servings: context.suggestedServings })],
        );
      }
    });
    return {
      ...result,
      recommendations: result.recommendations.map((recommendation, index) => ({ ...recommendation, context_id: contexts[index]!.id })),
    };
  }
}
