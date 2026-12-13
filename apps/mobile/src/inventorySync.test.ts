import assert from "node:assert/strict";
import test from "node:test";
import type { InventoryItem } from "./groceryClient";
import { createInventorySync, initialInventory, type InventoryState } from "./inventorySync";

const receipt = {
  already_purchased: false, id: 1, shopping_list_item_id: 2, received_quantity: 25.5,
  unit: "g", inventory_item_id: 3, purchased_at: "2026-12-13T10:00:00Z",
};
const stock: InventoryItem[] = [{
  id: 3, user_id: 4, name: "Oats", quantity: 25.5, unit: "g", expiry_date: null,
  notes: null, food_id: 5, food_name: "Oats", created_at: receipt.purchased_at, updated_at: receipt.purchased_at,
}];

function setup() {
  const reads: { succeed: (items: InventoryItem[]) => void; fail: () => void }[] = [];
  const states: InventoryState[] = [];
  let purchases = 0;
  const sync = createInventorySync(
    () => new Promise((resolve, reject) => reads.push({
      succeed: resolve, fail: () => reject(new Error("offline")),
    })),
    state => states.push(state),
  );
  const end = sync.startSession();
  const buy = () => sync.purchase(async () => { purchases++; return receipt; });
  return { sync, reads, buy, end, states, current: () => states[states.length - 1], purchases: () => purchases };
}

test("purchase returns the confirmed receipt before inventory finishes refreshing", async () => {
  const { buy, reads, current } = setup();
  assert.equal(await buy(), receipt);
  assert.equal(reads.length, 1);
  assert.equal(current().busy, true);
  reads[0].succeed(stock);
  await Promise.resolve();
  assert.deepEqual(current(), { ...initialInventory, items: stock });
});

test("inventory failure cannot turn a recorded purchase into a failed purchase", async () => {
  const { buy, reads, current } = setup();
  const confirmed = await buy();
  reads[0].fail();
  await Promise.resolve();
  assert.equal(confirmed, receipt);
  assert.deepEqual(current(), { ...initialInventory, purchasePendingRefresh: true, failed: true });
});

test("repeated failed retries keep old stock and the warning until a successful GET", async () => {
  const { sync, buy, reads, current, purchases } = setup();
  const initial = sync.refresh();
  reads[0].succeed(stock);
  await initial;
  await buy();
  reads[1].fail();
  await Promise.resolve();
  for (const index of [2, 3]) {
    const retry = sync.refresh();
    assert.equal(current().failed, true);
    assert.equal(current().busy, true);
    reads[index].fail();
    await retry;
    assert.deepEqual(current(), { items: stock, busy: false, purchasePendingRefresh: true, failed: true });
  }
  const retry = sync.refresh();
  const updated = [{ ...stock[0], quantity: 51 }];
  reads[4].succeed(updated);
  await retry;
  assert.deepEqual(current(), { ...initialInventory, items: updated });
  assert.equal(purchases(), 1);
});

test("both retained screens share a single recovery request", async () => {
  const { sync, buy, reads, purchases } = setup();
  await buy();
  reads[0].fail();
  await Promise.resolve();
  const first = sync.refresh();
  assert.equal(sync.refresh(), first);
  assert.equal(reads.length, 2);
  reads[1].succeed(stock);
  await first;
  assert.equal(purchases(), 1);
});

test("a pre-purchase inventory response cannot overwrite recovered stock", async () => {
  const { sync, buy, reads, current } = setup();
  const previous = sync.refresh();
  await buy();
  reads[1].succeed(stock);
  await Promise.resolve();
  reads[0].succeed([]);
  await previous;
  assert.equal(current().items, stock);
});

test("a later inventory mutation supersedes an outstanding purchase refresh", async () => {
  const { sync, buy, reads, current } = setup();
  await buy();
  const newer = sync.afterMutation();
  reads[1].succeed(stock);
  await newer;
  reads[0].fail();
  await Promise.resolve();
  assert.deepEqual(current(), { ...initialInventory, items: stock });
});

test("session cleanup discards warnings, stock and obsolete recovery responses", async () => {
  const { sync, buy, reads, end, states, current } = setup();
  await buy();
  reads[0].fail();
  await Promise.resolve();
  const retry = sync.refresh();
  end();
  sync.startSession();
  const count = states.length;
  reads[1].succeed(stock);
  await retry;
  assert.equal(states.length, count);
  assert.deepEqual(current(), initialInventory);
});

test("a receipt arriving after logout cannot refresh another session", async () => {
  const { sync, reads, end } = setup();
  const pending = sync.purchase(async () => receipt);
  end();
  sync.startSession();
  assert.equal(await pending, undefined);
  assert.equal(reads.length, 0);
});

test("an ambiguous purchase failure never triggers automatic resubmission or confirmation", async () => {
  const { sync, reads, current } = setup();
  let attempts = 0;
  await assert.rejects(sync.purchase(async () => { attempts++; throw new Error("timeout"); }), /timeout/);
  assert.equal(attempts, 1);
  assert.equal(reads.length, 0);
  assert.deepEqual(current(), initialInventory);
});
