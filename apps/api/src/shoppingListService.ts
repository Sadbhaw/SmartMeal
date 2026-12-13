import { Pool } from "pg";

export interface ShoppingListItem {
  id: number;
  user_id: number;
  name: string;
  quantity_value: number | null;
  quantity_unit: string | null;
  is_checked: boolean;
  created_at: string;
  updated_at: string;
  food_id: number | null;
  generation_id: number | null;
  origin: "manual" | "generated";
  plan_date: string | null;
  is_purchased?: boolean;
  received_quantity?: number | null;
  received_unit?: string | null;
  purchased_at?: string | null;
}

export class ShoppingListService {
  constructor(private pool: Pool) {}

  async getItems(userId: number): Promise<ShoppingListItem[]> {
    const result = await this.pool.query(
      `SELECT sli.*,
              CASE WHEN sli.generation_id IS NULL THEN 'manual' ELSE 'generated' END AS origin,
              g.plan_date::TEXT AS plan_date,
              (p.id IS NOT NULL) AS is_purchased,
              p.received_quantity, p.unit AS received_unit, p.purchased_at
       FROM shopping_list_items sli
       LEFT JOIN shopping_list_generations g ON g.id = sli.generation_id AND g.user_id = sli.user_id
       LEFT JOIN shopping_list_purchases p ON p.shopping_list_item_id = sli.id AND p.user_id = sli.user_id
       WHERE sli.user_id = $1
         AND (sli.generation_id IS NULL OR sli.generation_id = (
           SELECT id FROM shopping_list_generations
           WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1
         ))
       ORDER BY sli.is_checked ASC, sli.name ASC, sli.created_at ASC`,
      [userId]
    );
    return result.rows;
  }

  async getItemById(userId: number, itemId: number): Promise<ShoppingListItem | null> {
    const result = await this.pool.query(
      `SELECT sli.*,
              CASE WHEN sli.generation_id IS NULL THEN 'manual' ELSE 'generated' END AS origin,
              g.plan_date::TEXT AS plan_date,
              (p.id IS NOT NULL) AS is_purchased,
              p.received_quantity, p.unit AS received_unit, p.purchased_at
       FROM shopping_list_items sli
       LEFT JOIN shopping_list_generations g ON g.id = sli.generation_id AND g.user_id = sli.user_id
       LEFT JOIN shopping_list_purchases p ON p.shopping_list_item_id = sli.id AND p.user_id = sli.user_id
       WHERE sli.id = $1 AND sli.user_id = $2`,
      [itemId, userId]
    );
    return result.rows[0] || null;
  }

  async createItem(
    userId: number,
    name: string,
    quantityValue: number | null,
    quantityUnit: string | null,
    isChecked: boolean
  ): Promise<ShoppingListItem> {
    const result = await this.pool.query(
      `INSERT INTO shopping_list_items (
         user_id, name, quantity_value, quantity_unit, is_checked
       ) VALUES ($1, $2, $3, $4, $5)
       RETURNING *, 'manual'::TEXT AS origin, NULL::TEXT AS plan_date,
                 FALSE AS is_purchased, NULL::NUMERIC AS received_quantity,
                 NULL::TEXT AS received_unit, NULL::TIMESTAMP AS purchased_at`,
      [userId, name, quantityValue, quantityUnit, isChecked]
    );
    return result.rows[0];
  }

  async updateItem(
    userId: number,
    itemId: number,
    name: string,
    quantityValue: number | null,
    quantityUnit: string | null,
    isChecked: boolean
  ): Promise<ShoppingListItem> {
    const result = await this.pool.query(
      `UPDATE shopping_list_items SET
         name = $2,
         quantity_value = $3,
         quantity_unit = $4,
         is_checked = $5,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND user_id = $6 AND generation_id IS NULL
       RETURNING *, 'manual'::TEXT AS origin, NULL::TEXT AS plan_date,
                 FALSE AS is_purchased, NULL::NUMERIC AS received_quantity,
                 NULL::TEXT AS received_unit, NULL::TIMESTAMP AS purchased_at`,
      [itemId, name, quantityValue, quantityUnit, isChecked, userId]
    );

    if (result.rowCount === 0) {
      throw new Error("Shopping list item not found");
    }

    return result.rows[0];
  }

  async deleteItem(userId: number, itemId: number): Promise<void> {
    const result = await this.pool.query(
      `DELETE FROM shopping_list_items WHERE id = $1 AND user_id = $2 AND generation_id IS NULL`,
      [itemId, userId]
    );

    if (result.rowCount === 0) {
      throw new Error("Shopping list item not found");
    }
  }
}
