export interface Food {
  id: number;
  category_id: number;
  category_name?: string;
  name: string;
  description: string | null;
  serving_size: number;
  serving_unit: string;
  calories_per_serving: number;
  protein_g: number;
  carbohydrates_g: number;
  fat_g: number;
  fiber_g: number | null;
}

export interface FoodCategory { id: number; name: string; description: string | null }

export interface SearchResult {
  foods: Food[];
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}

export interface FoodSearchRequester {
  request<T>(path: string, init?: RequestInit): Promise<T>;
}

const objectValue = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid food response");
  return value as Record<string, unknown>;
};

const parseFood = (value: unknown): Food => {
  const food = objectValue(value);
  if (!Number.isSafeInteger(food.id) || !Number.isSafeInteger(food.category_id) || typeof food.name !== "string"
      || !Number.isFinite(food.serving_size) || typeof food.serving_unit !== "string"
      || ![food.calories_per_serving, food.protein_g, food.carbohydrates_g, food.fat_g].every((number) => typeof number === "number" && Number.isFinite(number))
      || (food.fiber_g !== null && typeof food.fiber_g !== "number")) throw new Error("Invalid food response");
  return food as unknown as Food;
};

export function createFoodSearchClient(requester: FoodSearchRequester) {
  return {
    async searchFoods(query?: string, categoryId?: number, limit = 50, offset = 0): Promise<SearchResult> {
      const params = new URLSearchParams();
      if (query) params.append("q", query);
      if (categoryId) params.append("category", categoryId.toString());
      params.append("limit", limit.toString());
      params.append("offset", offset.toString());
      const response = objectValue(await requester.request<unknown>(`/api/foods?${params.toString()}`));
      if (!Array.isArray(response.data)) throw new Error("Invalid food search response");
      const pagination = objectValue(response.pagination);
      if (![pagination.limit, pagination.offset, pagination.total].every((number) => Number.isSafeInteger(number) && (number as number) >= 0)
          || typeof pagination.hasMore !== "boolean") throw new Error("Invalid food search response");
      return {
        foods: response.data.map(parseFood),
        pagination: { limit: pagination.limit as number, offset: pagination.offset as number, total: pagination.total as number, hasMore: pagination.hasMore },
      };
    },
    async getFoodById(foodId: number): Promise<Food> {
      if (!Number.isSafeInteger(foodId) || foodId <= 0) throw new Error("Food ID must be a positive integer");
      const response = objectValue(await requester.request<unknown>(`/api/foods/${foodId}`));
      return parseFood(response.data);
    },
  };
}
