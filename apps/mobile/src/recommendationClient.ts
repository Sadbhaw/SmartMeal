import { authClient } from "./authClient";
import { filterDisplayableRecommendations } from "./recommendationData";
import { ApiRequestError } from "./authenticatedRequest";

const API_URL = process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000";

export interface RemainingNutrition {
  calories: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
}

export interface RecommendationFood {
  id: number;
  name: string;
  category_name?: string;
  serving_size: number;
  serving_unit: string;
  calories_per_serving: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
  fiber_g: number | null;
}

export interface Recommendation {
  context_id: string;
  food: RecommendationFood;
  suggested_servings: number;
  suggested_quantity: number;
  quantity_unit: string;
  nutrition: {
    calories: number;
    protein_g: number;
    carbohydrates_g: number;
    fat_g: number;
    fiber_g: number | null;
  };
  score: number;
  in_inventory: boolean;
  rationale: string;
}

export interface RecommendationsResponse {
  success: boolean;
  data: {
    date: string;
    remaining: RemainingNutrition;
    recommendations: Recommendation[];
  };
}

class RecommendationClient {
  async getRecommendations(date: string): Promise<RecommendationsResponse> {
    const token = await authClient.getAccessToken();
    if (!token) {
      throw new Error("Not authenticated");
    }

    const response = await fetch(`${API_URL}/api/recommendations?date=${date}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      const error = await response.json();
      throw new ApiRequestError(error.error || error.message || "Failed to fetch recommendations", response.status, typeof error.code === "string" ? error.code : undefined, error.errors);
    }

    const result = await response.json();
    if (!result?.data || !Array.isArray(result.data.recommendations)) {
      throw new Error("Invalid recommendations response");
    }
    return {
      ...result,
      data: {
        ...result.data,
        recommendations: filterDisplayableRecommendations<Recommendation>(result.data.recommendations),
      },
    } as RecommendationsResponse;
  }
}

export const recommendationClient = new RecommendationClient();
