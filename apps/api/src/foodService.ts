import { Pool, QueryResult } from "pg";
import { normalizeFoodRecord } from "./foodData.js";

export interface FoodCategory {
  id: number;
  name: string;
  description: string | null;
}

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

export class FoodService {
  constructor(private pool: Pool) {}

  async getCategories(): Promise<FoodCategory[]> {
    const result = await this.pool.query(
      `SELECT id, name, description FROM food_categories ORDER BY name ASC`
    );
    return result.rows;
  }

  async getCategoryById(categoryId: number): Promise<FoodCategory | null> {
    const result = await this.pool.query(
      `SELECT id, name, description FROM food_categories WHERE id = $1`,
      [categoryId]
    );
    return result.rows[0] || null;
  }

  async searchFoods(
    query?: string,
    categoryId?: number,
    limit: number = 50,
    offset: number = 0
  ): Promise<{ foods: Food[]; total: number }> {
    let sql = `SELECT f.*, c.name AS category_name FROM foods f JOIN food_categories c ON c.id = f.category_id WHERE TRUE`;
    const params: any[] = [];
    let countSql = `SELECT COUNT(*) FROM foods f WHERE TRUE`;

    if (query && query.trim()) {
      const searchTerm = `%${query.trim()}%`;
      sql += ` AND f.name ILIKE $${params.length + 1}`;
      countSql += ` AND f.name ILIKE $${params.length + 1}`;
      params.push(searchTerm);
    }

    if (categoryId) {
      sql += ` AND f.category_id = $${params.length + 1}`;
      countSql += ` AND f.category_id = $${params.length + 1}`;
      params.push(categoryId);
    }

    sql += ` ORDER BY f.name ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const [foodsResult, countResult] = await Promise.all([
      this.pool.query(sql, params),
      this.pool.query(countSql, params.slice(0, -2)),
    ]);

    return {
      foods: foodsResult.rows
        .map((row) => normalizeFoodRecord(row))
        .filter((food): food is Food => food !== null),
      total: parseInt(countResult.rows[0].count, 10),
    };
  }

  async getFoodById(foodId: number): Promise<Food | null> {
    const result = await this.pool.query(
      `SELECT f.*, c.name AS category_name FROM foods f JOIN food_categories c ON c.id = f.category_id WHERE f.id = $1`,
      [foodId]
    );
    return result.rows.length ? normalizeFoodRecord(result.rows[0]) : null;
  }

  async getFoodsByIds(foodIds: number[]): Promise<Food[]> {
    if (foodIds.length === 0) {
      return [];
    }

    const placeholders = foodIds.map((_, i) => `$${i + 1}`).join(",");
    const result = await this.pool.query(
      `SELECT f.*, c.name AS category_name FROM foods f JOIN food_categories c ON c.id = f.category_id WHERE f.id IN (${placeholders}) ORDER BY f.name ASC`,
      foodIds
    );
    return result.rows
      .map((row) => normalizeFoodRecord(row))
      .filter((food): food is Food => food !== null);
  }

  async getFoodsByCategory(categoryId: number, limit: number = 50, offset: number = 0): Promise<{ foods: Food[]; total: number }> {
    const foodsResult = await this.pool.query(
      `SELECT f.*, c.name AS category_name FROM foods f JOIN food_categories c ON c.id = f.category_id WHERE f.category_id = $1 ORDER BY f.name ASC LIMIT $2 OFFSET $3`,
      [categoryId, limit, offset]
    );

    const countResult = await this.pool.query(
      `SELECT COUNT(*) FROM foods f WHERE f.category_id = $1`,
      [categoryId]
    );

    return {
      foods: foodsResult.rows
        .map((row) => normalizeFoodRecord(row))
        .filter((food): food is Food => food !== null),
      total: parseInt(countResult.rows[0].count, 10),
    };
  }
}
