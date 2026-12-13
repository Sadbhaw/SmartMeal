import type { Pool } from "pg";
import type { MealPlanService } from "./mealPlanService.js";
import { extractFoodRequirements, type FoodRequirement } from "./shoppingRequirements.js";

export interface DatedFoodRequirements {
  user_id: number;
  plan_date: string;
  requirements: FoodRequirement[];
}

export class ShoppingRequirementsService {
  constructor(
    private readonly mealPlans: Pick<MealPlanService, "getPlanByDate">
  ) {}

  async getRequirements(
    userId: number,
    planDate: string,
    queryable?: Pick<Pool, "query">
  ): Promise<DatedFoodRequirements> {
    const plan = await this.mealPlans.getPlanByDate(userId, planDate, queryable);
    return {
      user_id: userId,
      plan_date: plan.plan_date,
      requirements: extractFoodRequirements(plan.items),
    };
  }
}
