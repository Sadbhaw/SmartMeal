import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { Pool } from "pg";
import Fastify, { type FastifyInstance } from "fastify";
import { AuthService } from "./authService.js";
import { authRoutes } from "./authRoutes.js";
import { hashPassword } from "./auth.js";
import { shoppingListRoutes } from "./shoppingListRoutes.js";
import { MealPlanService } from "./mealPlanService.js";
import { connectTestDatabase, runTestMigrations } from "./testDatabase.js";

let pool: Pool;
let app: FastifyInstance;
const suffix = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const createUser = async () => {
  const email = `stage8-shopping-${suffix()}@test.local`;
  const passwordHash = await hashPassword("test-password-8");
  const result = await pool.query(
    "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id",
    [email, passwordHash]
  );
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { email, password: "test-password-8" },
  });
  assert.equal(login.statusCode, 200);
  return {
    userId: Number(result.rows[0].id),
    token: JSON.parse(login.body).access_token as string,
  };
};

const auth = (token: string) => ({ authorization: `Bearer ${token}` });

before(async () => {
  pool = await connectTestDatabase();
  await runTestMigrations(pool);
  app = Fastify();
  authRoutes(app, new AuthService(pool));
  shoppingListRoutes(app, pool);
  await app.ready();
});

after(async () => {
  await app.close();
  await pool.end();
});

test("preview is read-only; generation snapshots requirements and preserves manual rows", async () => {
  const firstUser = await createUser();
  const otherUser = await createUser();
  const foodResult = await pool.query(
    "SELECT id, serving_size, serving_unit FROM foods WHERE serving_unit = 'g' ORDER BY id LIMIT 1"
  );
  assert.ok(foodResult.rows.length > 0, "seeded gram-based food is required");
  const food = foodResult.rows[0];
  const foodId = Number(food.id);
  const servingSize = Number(food.serving_size);
  const availableQuantity = servingSize;
  const date = "2099-11-03";
  const plans = new MealPlanService(pool);
  let plan = await plans.addPlannedFood(firstUser.userId, date, foodId, "lunch", 1.25);
  plan = await plans.addPlannedFood(firstUser.userId, date, foodId, "dinner", 2);

  const manualResponse = await app.inject({
    method: "POST",
    url: "/api/shopping-list",
    headers: auth(firstUser.token),
    payload: { name: "Manual tea", quantity_value: 1, quantity_unit: "box" },
  });
  assert.equal(manualResponse.statusCode, 201);
  const manualId = JSON.parse(manualResponse.body).data.id;

  await pool.query(
    `INSERT INTO grocery_items (user_id, food_id, name, quantity_value, quantity_unit)
     VALUES ($1, $2, $3, $4, 'g')`,
    [firstUser.userId, foodId, "Pantry chicken", availableQuantity / 2]
  );
  await pool.query(
    `INSERT INTO grocery_items (user_id, food_id, name, quantity_value, quantity_unit)
     VALUES ($1, $2, $3, $4, 'grams')`,
    [firstUser.userId, foodId, "Second linked stock", availableQuantity / 2]
  );

  const generationCount = async () => Number((await pool.query(
    "SELECT COUNT(*)::int AS count FROM shopping_list_generations WHERE user_id = $1",
    [firstUser.userId]
  )).rows[0].count);
  const beforePreview = await generationCount();
  const previewResponse = await app.inject({
    method: "POST",
    url: "/api/shopping-list/preview",
    headers: auth(firstUser.token),
    payload: { plan_date: date },
  });
  assert.equal(previewResponse.statusCode, 200);
  const preview = JSON.parse(previewResponse.body).data;
  assert.equal(preview.rows.length, 1);
  assert.equal(preview.rows[0].required_quantity, 3.25 * servingSize);
  assert.equal(preview.rows[0].available_quantity, availableQuantity);
  assert.equal(preview.rows[0].missing_quantity, 3.25 * servingSize - availableQuantity);
  assert.equal(await generationCount(), beforePreview, "preview must not write generation rows");

  const firstGenerationResponse = await app.inject({
    method: "POST",
    url: "/api/shopping-list/generations",
    headers: auth(firstUser.token),
    payload: { plan_date: date },
  });
  assert.equal(firstGenerationResponse.statusCode, 201);
  const firstGeneration = JSON.parse(firstGenerationResponse.body).data;
  assert.equal(firstGeneration.items.length, 1);
  assert.equal(Number(firstGeneration.items[0].quantity_value), 3.25 * servingSize - availableQuantity);
  assert.equal(firstGeneration.items[0].origin, "generated");

  const listAfterFirstGeneration = await app.inject({
    method: "GET", url: "/api/shopping-list", headers: auth(firstUser.token),
  });
  const firstListItems = JSON.parse(listAfterFirstGeneration.body).data;
  assert.ok(firstListItems.some((item: any) => item.id === manualId));
  assert.equal(firstListItems.filter((item: any) => item.origin === "generated").length, 1);

  const editGenerated = await app.inject({
    method: "PUT",
    url: `/api/shopping-list/${firstGeneration.items[0].id}`,
    headers: auth(firstUser.token),
    payload: { name: "Changed snapshot", quantity_value: 1, quantity_unit: "g" },
  });
  assert.equal(editGenerated.statusCode, 404);

  await plans.updatePlannedFood(firstUser.userId, date, plan.items[0].id, { servings: 4 });
  const snapshotBeforeRegeneration = await app.inject({
    method: "GET", url: "/api/shopping-list", headers: auth(firstUser.token),
  });
  assert.equal(
    Number(JSON.parse(snapshotBeforeRegeneration.body).data.find((item: any) => item.origin === "generated").quantity_value),
    3.25 * servingSize - availableQuantity,
    "existing snapshot must not change with the plan"
  );

  const secondGenerationResponse = await app.inject({
    method: "POST",
    url: "/api/shopping-list/generations",
    headers: auth(firstUser.token),
    payload: { plan_date: date },
  });
  assert.equal(secondGenerationResponse.statusCode, 201);
  const secondGeneration = JSON.parse(secondGenerationResponse.body).data;
  assert.equal(Number(secondGeneration.items[0].quantity_value), 6 * servingSize - availableQuantity);
  assert.notEqual(secondGeneration.id, firstGeneration.id);

  const history = await app.inject({
    method: "GET", url: "/api/shopping-list/generations", headers: auth(firstUser.token),
  });
  assert.equal(JSON.parse(history.body).data.length, 2);

  const oldGeneration = await app.inject({
    method: "GET",
    url: `/api/shopping-list/generations/${firstGeneration.id}`,
    headers: auth(firstUser.token),
  });
  assert.equal(oldGeneration.statusCode, 200);
  assert.equal(JSON.parse(oldGeneration.body).data.items[0].id, firstGeneration.items[0].id);

  const crossUser = await app.inject({
    method: "GET",
    url: `/api/shopping-list/generations/${firstGeneration.id}`,
    headers: auth(otherUser.token),
  });
  assert.equal(crossUser.statusCode, 404);
});

test("an empty plan previews cleanly and can create an empty snapshot", async () => {
  const user = await createUser();
  const date = "2099-11-05";
  const preview = await app.inject({
    method: "POST", url: "/api/shopping-list/preview", headers: auth(user.token),
    payload: { plan_date: date },
  });
  assert.equal(preview.statusCode, 200);
  assert.deepEqual(JSON.parse(preview.body).data.rows, []);
  const generated = await app.inject({
    method: "POST", url: "/api/shopping-list/generations", headers: auth(user.token),
    payload: { plan_date: date },
  });
  assert.equal(generated.statusCode, 201);
  assert.deepEqual(JSON.parse(generated.body).data.items, []);
});

test("unresolved linked inventory is visible in preview and blocks generation", async () => {
  const user = await createUser();
  const food = (await pool.query(
    "SELECT id FROM foods WHERE serving_unit = 'g' ORDER BY id LIMIT 1"
  )).rows[0];
  const foodId = Number(food.id);
  const date = "2099-11-04";
  await new MealPlanService(pool).addPlannedFood(user.userId, date, foodId, "lunch", 1);
  // Simulate a legacy/incompatible row. Task 8.1 prevents new rows of this shape.
  await pool.query(
    `INSERT INTO grocery_items (user_id, food_id, name, quantity_value, quantity_unit)
     VALUES ($1, $2, 'Legacy incompatible stock', 1, 'ml')`,
    [user.userId, foodId]
  );

  const preview = await app.inject({
    method: "POST", url: "/api/shopping-list/preview", headers: auth(user.token),
    payload: { plan_date: date },
  });
  assert.equal(preview.statusCode, 200);
  assert.equal(JSON.parse(preview.body).data.rows[0].status, "unresolved");
  assert.equal(JSON.parse(preview.body).data.rows[0].available_quantity, null);
  assert.equal(JSON.parse(preview.body).data.rows[0].missing_quantity, null);

  const generation = await app.inject({
    method: "POST", url: "/api/shopping-list/generations", headers: auth(user.token),
    payload: { plan_date: date },
  });
  assert.equal(generation.statusCode, 409);
});

test("preview matches legacy Gm inventory aliases and ignores unlinked rows", async () => {
  const user = await createUser();
  const food = (await pool.query(
    "SELECT id, serving_size FROM foods WHERE name = 'Chicken Breast' AND serving_unit = 'g' LIMIT 1"
  )).rows[0];
  assert.ok(food, "seeded Chicken Breast food is required");
  const foodId = Number(food.id);
  const servingSize = Number(food.serving_size);
  const date = "2099-11-08";
  await new MealPlanService(pool).addPlannedFood(user.userId, date, foodId, "lunch", 4);

  await pool.query(
    `INSERT INTO grocery_items (user_id, food_id, name, quantity_value, quantity_unit)
     VALUES ($1, $2, 'Legacy Gm stock', 100, 'Gm'),
            ($1, $2, 'Additional gram stock', 100, 'grams'),
            ($1, NULL, 'Unlinked household item one', 900, 'g'),
            ($1, NULL, 'Unlinked household item two', 800, 'g'),
            ($1, NULL, 'Unlinked household item three', 700, 'g')`,
    [user.userId, foodId]
  );

  const preview = await app.inject({
    method: "POST", url: "/api/shopping-list/preview", headers: auth(user.token),
    payload: { plan_date: date },
  });
  assert.equal(preview.statusCode, 200);
  const result = JSON.parse(preview.body).data;
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].food_id, foodId);
  assert.equal(result.rows[0].required_quantity, 4 * servingSize);
  assert.equal(result.rows[0].available_quantity, 200);
  assert.equal(result.rows[0].missing_quantity, 4 * servingSize - 200);
  assert.equal(result.rows[0].status, "partially_available");
  assert.deepEqual(result.rows[0].unresolved_reasons, []);
  assert.equal(result.summary.unresolved_count, 0);
  assert.equal(result.summary.unlinked_inventory_count, 3);
});

test("purchase confirmation updates inventory once under concurrent retries and preserves actual quantity", async () => {
  const user = await createUser();
  const food = (await pool.query(
    "SELECT id, serving_size FROM foods WHERE serving_unit = 'g' ORDER BY id LIMIT 1"
  )).rows[0];
  const foodId = Number(food.id);
  const servingSize = Number(food.serving_size);
  const date = "2099-11-06";
  await new MealPlanService(pool).addPlannedFood(user.userId, date, foodId, "lunch", 1);
  const inventory = await pool.query(
    `INSERT INTO grocery_items (user_id, food_id, name, quantity_value, quantity_unit)
     VALUES ($1, $2, 'Existing linked stock', $3, 'g') RETURNING id`,
    [user.userId, foodId, servingSize / 2]
  );
  const generatedResponse = await app.inject({
    method: "POST", url: "/api/shopping-list/generations", headers: auth(user.token),
    payload: { plan_date: date },
  });
  assert.equal(generatedResponse.statusCode, 201);
  const generatedItem = JSON.parse(generatedResponse.body).data.items[0];
  const plannedMissing = Number(generatedItem.quantity_value);
  const actualReceived = 12.345678;

  const badUnit = await app.inject({
    method: "POST", url: `/api/shopping-list/${generatedItem.id}/purchase`, headers: auth(user.token),
    payload: { received_quantity: actualReceived, unit: "ml" },
  });
  assert.equal(badUnit.statusCode, 400);
  const purchasesBeforeValidRequest = Number((await pool.query(
    "SELECT COUNT(*)::int AS count FROM shopping_list_purchases WHERE shopping_list_item_id = $1",
    [generatedItem.id]
  )).rows[0].count);
  assert.equal(purchasesBeforeValidRequest, 0, "failed purchase must roll back without a purchase row");

  const purchaseUrl = `/api/shopping-list/${generatedItem.id}/purchase`;
  const sendPurchase = () => app.inject({
    method: "POST", url: purchaseUrl, headers: auth(user.token),
    payload: { received_quantity: actualReceived, unit: "grams" },
  });
  const [first, second] = await Promise.all([sendPurchase(), sendPurchase()]);
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  const purchaseResults = [JSON.parse(first.body).data, JSON.parse(second.body).data];
  assert.deepEqual(purchaseResults.map((result) => result.already_purchased).sort(), [false, true]);
  assert.equal(Number(purchaseResults[0].received_quantity), actualReceived);
  assert.equal(Number(purchaseResults[1].received_quantity), actualReceived);

  const inventoryAfter = await pool.query(
    "SELECT quantity_value FROM grocery_items WHERE id = $1 AND user_id = $2",
    [inventory.rows[0].id, user.userId]
  );
  assert.equal(Number(inventoryAfter.rows[0].quantity_value), servingSize / 2 + actualReceived);
  assert.ok(Number(inventoryAfter.rows[0].quantity_value) < servingSize / 2 + plannedMissing);

  const repeat = await sendPurchase();
  assert.equal(JSON.parse(repeat.body).data.already_purchased, true);
  const list = await app.inject({ method: "GET", url: "/api/shopping-list", headers: auth(user.token) });
  const purchasedItem = JSON.parse(list.body).data.find((item: any) => item.id === generatedItem.id);
  assert.equal(purchasedItem.is_purchased, true);
  assert.equal(Number(purchasedItem.received_quantity), actualReceived);

  const refreshedPreview = await app.inject({
    method: "POST", url: "/api/shopping-list/preview", headers: auth(user.token),
    payload: { plan_date: date },
  });
  assert.equal(refreshedPreview.statusCode, 200);
  assert.equal(
    JSON.parse(refreshedPreview.body).data.rows[0].available_quantity,
    servingSize / 2 + actualReceived
  );
});

test("purchase creates a linked inventory row when none exists and rejects manual items", async () => {
  const user = await createUser();
  const food = (await pool.query(
    "SELECT id, serving_unit FROM foods WHERE serving_unit = 'ml' ORDER BY id LIMIT 1"
  )).rows[0];
  assert.ok(food, "seeded millilitre food is required");
  const foodId = Number(food.id);
  const date = "2099-11-07";
  await new MealPlanService(pool).addPlannedFood(user.userId, date, foodId, "snack", 1);
  const generatedResponse = await app.inject({
    method: "POST", url: "/api/shopping-list/generations", headers: auth(user.token),
    payload: { plan_date: date },
  });
  const generatedItem = JSON.parse(generatedResponse.body).data.items[0];
  assert.ok(generatedItem);
  const purchase = await app.inject({
    method: "POST", url: `/api/shopping-list/${generatedItem.id}/purchase`, headers: auth(user.token),
    payload: { received_quantity: 2.75, unit: food.serving_unit },
  });
  assert.equal(purchase.statusCode, 200);
  const inventory = await pool.query(
    `SELECT food_id, name, quantity_value, quantity_unit
     FROM grocery_items WHERE user_id = $1 AND food_id = $2`,
    [user.userId, foodId]
  );
  assert.equal(inventory.rows.length, 1);
  assert.equal(inventory.rows[0].name, (await pool.query("SELECT name FROM foods WHERE id=$1", [foodId])).rows[0].name);
  assert.equal(Number(inventory.rows[0].quantity_value), 2.75);
  assert.equal(inventory.rows[0].quantity_unit, food.serving_unit);

  const manual = await app.inject({
    method: "POST", url: "/api/shopping-list", headers: auth(user.token),
    payload: { name: "Manual item" },
  });
  const manualId = JSON.parse(manual.body).data.id;
  const manualPurchase = await app.inject({
    method: "POST", url: `/api/shopping-list/${manualId}/purchase`, headers: auth(user.token),
    payload: { received_quantity: 1, unit: "piece" },
  });
  assert.equal(manualPurchase.statusCode, 400);

  const concurrentUser = await createUser();
  const generationRows = [];
  for (const planDate of ["2099-11-09", "2099-11-10"]) {
    await new MealPlanService(pool).addPlannedFood(concurrentUser.userId, planDate, foodId, "snack", 1);
    const response = await app.inject({
      method: "POST", url: "/api/shopping-list/generations", headers: auth(concurrentUser.token),
      payload: { plan_date: planDate },
    });
    generationRows.push(JSON.parse(response.body).data.items[0]);
  }
  assert.ok(generationRows.every(Boolean));
  const concurrentPurchases = await Promise.all(
    generationRows.map((item: any, index) => app.inject({
      method: "POST", url: `/api/shopping-list/${item.id}/purchase`, headers: auth(concurrentUser.token),
      payload: { received_quantity: index === 0 ? 3.125 : 4.25, unit: food.serving_unit },
    }))
  );
  assert.ok(concurrentPurchases.every((response) => response.statusCode === 200));
  const concurrentInventory = await pool.query(
    `SELECT quantity_value FROM grocery_items WHERE user_id = $1 AND food_id = $2`,
    [concurrentUser.userId, foodId]
  );
  assert.equal(concurrentInventory.rows.length, 1, "serialized purchases should reuse the newly created stock row");
  assert.equal(Number(concurrentInventory.rows[0].quantity_value), 7.375);
});

test("purchase endpoint rejects cross-user and invalid-quantity requests", async () => {
  const user = await createUser();
  const otherUser = await createUser();
  const food = (await pool.query(
    "SELECT id FROM foods WHERE serving_unit = 'g' ORDER BY id LIMIT 1"
  )).rows[0];
  const date = "2099-11-08";
  await new MealPlanService(pool).addPlannedFood(user.userId, date, Number(food.id), "lunch", 1);
  const generated = await app.inject({
    method: "POST", url: "/api/shopping-list/generations", headers: auth(user.token),
    payload: { plan_date: date },
  });
  const generatedItem = JSON.parse(generated.body).data.items[0];
  const crossUser = await app.inject({
    method: "POST", url: `/api/shopping-list/${generatedItem.id}/purchase`, headers: auth(otherUser.token),
    payload: { received_quantity: 1, unit: "g" },
  });
  assert.equal(crossUser.statusCode, 404);
  const invalid = await app.inject({
    method: "POST", url: `/api/shopping-list/${generatedItem.id}/purchase`, headers: auth(user.token),
    payload: { received_quantity: 0, unit: "g" },
  });
  assert.equal(invalid.statusCode, 400);
});

test("a failed purchase receipt rolls back the stock change", async () => {
  const user = await createUser();
  const food = (await pool.query("SELECT id FROM foods WHERE serving_unit='g' ORDER BY id LIMIT 1")).rows[0];
  const date = "2099-11-12";
  await new MealPlanService(pool).addPlannedFood(user.userId, date, food.id, "lunch", 1);
  const generated = await app.inject({ method: "POST", url: "/api/shopping-list/generations",
    headers: auth(user.token), payload: { plan_date: date } });
  const id = generated.json().data.items[0].id;
  await pool.query(`CREATE FUNCTION test_receipt_failure() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'simulated receipt failure'; END $$;
    CREATE TRIGGER test_receipt_failure BEFORE INSERT ON shopping_list_purchases
    FOR EACH ROW EXECUTE FUNCTION test_receipt_failure()`);
  try {
    const result = await app.inject({ method: "POST", url: `/api/shopping-list/${id}/purchase`,
      headers: auth(user.token), payload: { received_quantity: 2, unit: "g" } });
    assert.equal(result.statusCode, 500);
    assert.ok(!result.body.includes("simulated receipt failure"));
    assert.equal((await pool.query("SELECT id FROM grocery_items WHERE user_id=$1", [user.userId])).rowCount, 0);
    assert.equal((await pool.query("SELECT id FROM shopping_list_purchases WHERE shopping_list_item_id=$1", [id])).rowCount, 0);
  } finally {
    await pool.query("DROP TRIGGER test_receipt_failure ON shopping_list_purchases; DROP FUNCTION test_receipt_failure()");
  }
});
