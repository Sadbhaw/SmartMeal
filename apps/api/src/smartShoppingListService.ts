import { Pool } from "pg";
import { MealPlanService } from "./mealPlanService.js";
import { aggregateInventoryForMatching } from "./shoppingInventoryMatcher.js";
import { compareRequirementsWithInventory } from "./shoppingComparison.js";
import { ShoppingRequirementsService } from "./shoppingRequirementsService.js";
import { areGroceryUnitsCompatible, isSupportedGroceryUnit } from "./groceryUnits.js";

export class UnresolvedShoppingRequirementsError extends Error {
  constructor() {
    super("Resolve incompatible or unsupported linked inventory units before generating the list");
    this.name = "UnresolvedShoppingRequirementsError";
  }
}

export class ShoppingPurchaseError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
    this.name = "ShoppingPurchaseError";
  }
}

export class SmartShoppingListService {
  private readonly requirementsService: ShoppingRequirementsService;

  constructor(private readonly pool: Pool) {
    this.requirementsService = new ShoppingRequirementsService(new MealPlanService(pool));
  }

  async preview(userId: number, planDate: string) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const result = await this.calculatePreview(userId, planDate, client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      try { await client.query("ROLLBACK"); } catch { /* Keep the original error. */ }
      throw err;
    } finally {
      client.release();
    }
  }

  private async calculatePreview(
    userId: number,
    planDate: string,
    queryable: Pick<Pool, "query">
  ) {
    const datedRequirements = await this.requirementsService.getRequirements(userId, planDate, queryable);
    const inventoryResult = await queryable.query(
      `SELECT food_id, quantity_value, quantity_unit
       FROM grocery_items WHERE user_id = $1`,
      [userId]
    );
    const inventory = aggregateInventoryForMatching(inventoryResult.rows.map((row) => ({
      food_id: row.food_id === null ? null : Number(row.food_id),
      quantity_value: Number(row.quantity_value),
      quantity_unit: row.quantity_unit,
    })));
    const comparison = compareRequirementsWithInventory(datedRequirements.requirements, inventory);

    return {
      plan_date: datedRequirements.plan_date,
      rows: comparison.rows,
      summary: comparison.summary,
    };
  }

  async generate(userId: number, planDate: string) {
    const client = await this.pool.connect();
    let generationId: number;
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      const preview = await this.calculatePreview(userId, planDate, client);
      if (preview.summary.unresolved_count > 0) {
        throw new UnresolvedShoppingRequirementsError();
      }
      const generation = await client.query(
        `INSERT INTO shopping_list_generations (user_id, plan_date)
         VALUES ($1, $2) RETURNING id, user_id, plan_date, created_at`,
        [userId, planDate]
      );
      generationId = generation.rows[0].id;

      for (const row of preview.rows) {
        if (row.missing_quantity === null || row.missing_quantity <= 0) continue;
        await client.query(
          `INSERT INTO shopping_list_items (
             user_id, name, quantity_value, quantity_unit, is_checked,
             food_id, generation_id
           ) VALUES ($1, $2, $3, $4, FALSE, $5, $6)`,
          [userId, row.food_name, row.missing_quantity, row.unit, row.food_id, generationId]
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Keep the original failure.
      }
      throw err;
    } finally {
      client.release();
    }

    return this.getGeneration(userId, generationId!);
  }

  async listGenerations(userId: number) {
    const result = await this.pool.query(
      `SELECT g.id, g.user_id, g.plan_date::TEXT AS plan_date, g.created_at,
              COUNT(sli.id)::INTEGER AS item_count
       FROM shopping_list_generations g
       LEFT JOIN shopping_list_items sli
         ON sli.generation_id = g.id AND sli.user_id = g.user_id
       WHERE g.user_id = $1
       GROUP BY g.id
       ORDER BY g.created_at DESC, g.id DESC`,
      [userId]
    );
    return result.rows;
  }

  async getGeneration(userId: number, generationId: number) {
    const generationResult = await this.pool.query(
      `SELECT id, user_id, plan_date::TEXT AS plan_date, created_at
       FROM shopping_list_generations WHERE id = $1 AND user_id = $2`,
      [generationId, userId]
    );
    if (generationResult.rows.length === 0) return null;

    const itemsResult = await this.pool.query(
      `SELECT sli.*, 'generated'::TEXT AS origin,
              g.plan_date::TEXT AS plan_date,
              (p.id IS NOT NULL) AS is_purchased,
              p.received_quantity, p.unit AS received_unit, p.purchased_at
       FROM shopping_list_items sli
       JOIN shopping_list_generations g
         ON g.id = sli.generation_id AND g.user_id = sli.user_id
       LEFT JOIN shopping_list_purchases p
         ON p.shopping_list_item_id = sli.id AND p.user_id = sli.user_id
       WHERE sli.generation_id = $1 AND sli.user_id = $2
       ORDER BY sli.name ASC, sli.id ASC`,
      [generationId, userId]
    );
    return { ...generationResult.rows[0], items: itemsResult.rows };
  }

  async purchase(
    userId: number,
    itemId: number,
    receivedQuantity: number,
    unit: string
  ) {
    if (!Number.isFinite(receivedQuantity) || receivedQuantity <= 0 ||
        !Number.isSafeInteger(Math.round(receivedQuantity * 1_000_000)) ||
        Math.abs(receivedQuantity * 1_000_000 - Math.round(receivedQuantity * 1_000_000)) > 1e-5) {
      throw new ShoppingPurchaseError("received_quantity must be positive with at most 6 decimal places", 400);
    }
    if (typeof unit !== "string" || unit.trim().length === 0 || unit.length > 50) {
      throw new ShoppingPurchaseError("unit must contain 1 to 50 non-whitespace characters", 400);
    }

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const itemResult = await client.query(
        `SELECT id, user_id, generation_id, food_id, name, quantity_unit
         FROM shopping_list_items WHERE id = $1 AND user_id = $2 FOR UPDATE`,
        [itemId, userId]
      );
      if (itemResult.rows.length === 0) {
        throw new ShoppingPurchaseError("Shopping-list item not found", 404);
      }
      const item = itemResult.rows[0];
      if (item.generation_id === null) {
        throw new ShoppingPurchaseError("Manual shopping-list items cannot be purchased into inventory", 400);
      }

      const existingPurchase = await client.query(
        `SELECT id, shopping_list_item_id, received_quantity, unit,
                inventory_item_id, purchased_at
         FROM shopping_list_purchases
         WHERE shopping_list_item_id = $1 AND user_id = $2`,
        [itemId, userId]
      );
      if (existingPurchase.rows.length > 0) {
        await client.query("COMMIT");
        return { already_purchased: true, ...existingPurchase.rows[0] };
      }

      if (item.food_id === null) {
        throw new ShoppingPurchaseError("The linked food no longer exists", 409);
      }
      const foodResult = await client.query(
        "SELECT id, name, serving_unit FROM foods WHERE id = $1",
        [item.food_id]
      );
      if (foodResult.rows.length === 0) {
        throw new ShoppingPurchaseError("The linked food no longer exists", 409);
      }
      const food = foodResult.rows[0];
      if (!isSupportedGroceryUnit(unit) ||
          !areGroceryUnitsCompatible(unit, food.serving_unit) ||
          !areGroceryUnitsCompatible(item.quantity_unit, food.serving_unit)) {
        throw new ShoppingPurchaseError("Purchase unit must match the generated food unit; cross-unit conversion is not supported", 400);
      }

      // Serialize purchases for this user/food so simultaneous purchases cannot
      // both observe an empty inventory and create unnecessary duplicate rows.
      await client.query("SELECT pg_advisory_xact_lock($1::INTEGER, $2::INTEGER)", [userId, item.food_id]);
      const inventoryResult = await client.query(
        `SELECT id, quantity_unit
         FROM grocery_items
         WHERE user_id = $1 AND food_id = $2
         ORDER BY created_at ASC, id ASC
         FOR UPDATE`,
        [userId, item.food_id]
      );
      const matchingInventory = inventoryResult.rows.find((row) =>
        isSupportedGroceryUnit(row.quantity_unit) &&
        areGroceryUnitsCompatible(row.quantity_unit, food.serving_unit)
      );

      let inventoryItemId: number;
      if (matchingInventory) {
        const updatedInventory = await client.query(
          `UPDATE grocery_items
           SET quantity_value = quantity_value + $3, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND user_id = $2
           RETURNING id`,
          [matchingInventory.id, userId, receivedQuantity]
        );
        inventoryItemId = updatedInventory.rows[0].id;
      } else {
        const insertedInventory = await client.query(
          `INSERT INTO grocery_items (
             user_id, food_id, name, quantity_value, quantity_unit, expiry_date, notes
           ) VALUES ($1, $2, $3, $4, $5, NULL, NULL)
           RETURNING id`,
          [userId, item.food_id, food.name, receivedQuantity, food.serving_unit]
        );
        inventoryItemId = insertedInventory.rows[0].id;
      }

      const purchaseResult = await client.query(
        `INSERT INTO shopping_list_purchases (
           shopping_list_item_id, user_id, received_quantity, unit, inventory_item_id
         ) VALUES ($1, $2, $3, $4, $5)
         RETURNING id, shopping_list_item_id, received_quantity, unit,
                   inventory_item_id, purchased_at`,
        [itemId, userId, receivedQuantity, unit, inventoryItemId]
      );
      await client.query("COMMIT");
      return { already_purchased: false, ...purchaseResult.rows[0] };
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Keep the original failure.
      }
      throw err;
    } finally {
      client.release();
    }
  }
}
