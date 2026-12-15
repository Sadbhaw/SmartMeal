import { authClient } from "./authClient";
import { createFoodSearchClient } from "./foodSearchClientCore";
export type { Food, FoodCategory, SearchResult } from "./foodSearchClientCore";

import type { Food, FoodCategory, SearchResult } from "./foodSearchClientCore";

const sharedFoodSearch = createFoodSearchClient(authClient);

class FoodClient {
  async getCategories(): Promise<FoodCategory[]> {
    const response = await authClient.send(`/api/foods/categories`, {
      method: "GET",
    });

    if (!response.ok) {
      throw new Error("Failed to fetch categories");
    }

    const data = await response.json();
    return data.data;
  }

  async searchFoods(query?: string, categoryId?: number, limit: number = 50, offset: number = 0): Promise<SearchResult> {
    return sharedFoodSearch.searchFoods(query, categoryId, limit, offset);
  }

  async getFoodById(foodId: number): Promise<Food> {
    return sharedFoodSearch.getFoodById(foodId);
  }

  async getFoodsByCategory(categoryId: number, limit: number = 50, offset: number = 0): Promise<SearchResult & { category: FoodCategory }> {
    const params = new URLSearchParams();
    params.append("limit", limit.toString());
    params.append("offset", offset.toString());

    const response = await authClient.send(`/api/foods/category/${categoryId}?${params}`, {
      method: "GET",
    });

    if (!response.ok) {
      throw new Error("Failed to fetch foods by category");
    }

    const data = await response.json();
    return {
      foods: data.data,
      pagination: data.pagination,
      category: data.category,
    };
  }
}

export const foodClient = new FoodClient();
