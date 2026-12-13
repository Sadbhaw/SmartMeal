import assert from "node:assert/strict";
import test from "node:test";
import type { Food, SearchResult } from "./foodSearchClientCore";
import { createFoodSearchState, idleFoodSearch, type FoodSearchState } from "./foodSearchState";

const food: Food = {
  id: 1, name: "Rice", category_id: 3, description: null, serving_size: 150, serving_unit: "g",
  calories_per_serving: 195, protein_g: 4, carbohydrates_g: 42, fat_g: 0.5, fiber_g: 1,
};
const other = { ...food, id: 2, name: "Brown rice" };

function setup() {
  const states: FoodSearchState[] = [idleFoodSearch];
  const calls: {
    args: [string, number | undefined, number, number];
    succeed: (foods: Food[], more?: boolean) => void;
    fail: () => void;
  }[] = [];
  const search = createFoodSearchState((query, category, limit, offset) =>
    new Promise<SearchResult>((resolve, reject) => {
      calls.push({
        args: [query, category, limit, offset],
        succeed: (foods, more = false) => resolve({
          foods, pagination: { limit, offset, total: more ? offset + limit + 1 : offset + foods.length, hasMore: more },
        }),
        fail: () => reject(new Error("Offline")),
      });
    }), (state) => states.push(state));
  return { search, calls, states, current: () => states[states.length - 1] };
}

for (const outcome of ["success", "failure"] as const) {
  test(`a late ${outcome} cannot replace newer food results`, async () => {
    const { search, calls, current } = setup();
    const old = search.setQuery("r");
    const latest = search.setQuery("rice");
    calls[1].succeed([food]);
    await latest;
    const accepted = current();
    assert.equal(accepted.status, "results");
    assert.equal(accepted.foods[0], food);
    if (outcome === "failure") calls[0].fail();
    else calls[0].succeed([other]);
    await old;
    assert.equal(current(), accepted);
  });
}

test("clearing during a request resets to idle and discards late responses", async () => {
  const { search, calls, current } = setup();
  const pending = search.setQuery("rice");
  search.setQuery("");
  assert.deepEqual(current(), idleFoodSearch);
  calls[0].succeed([food], true);
  await pending;
  search.loadMore();
  assert.deepEqual(current(), idleFoodSearch);
  assert.equal(calls.length, 1);
});

test("category changes invalidate pending requests without clearing current loading", async () => {
  const { search, calls, current } = setup();
  const first = search.setQuery("rice");
  const second = search.setCategory(3);
  assert.deepEqual(calls[1].args, ["rice", 3, 50, 0]);
  calls[0].fail();
  await first;
  assert.equal(current().status, "loading");
  assert.equal(current().error, undefined);
  calls[1].succeed([food], true);
  await second;
  const categoryOnly = search.setQuery("");
  assert.deepEqual(calls[2].args, ["", 3, 50, 0]);
  assert.deepEqual(current().foods, []);
  assert.equal(current().nextOffset, undefined);
  calls[2].succeed([other]);
  await categoryOnly;
  assert.deepEqual(current().foods, [other]);
  search.setCategory(undefined);
  assert.deepEqual(current(), idleFoodSearch);
});

test("late pagination cannot append to a new query", async () => {
  const { search, calls, current } = setup();
  const first = search.setQuery("rice");
  calls[0].succeed([food], true);
  await first;
  const page = search.loadMore();
  const next = search.setQuery("brown");
  assert.deepEqual(calls[2].args, ["brown", undefined, 50, 0]);
  calls[2].succeed([other]);
  await next;
  calls[1].succeed([food], true);
  await page;
  assert.deepEqual(current().foods, [other]);
  assert.equal(current().nextOffset, undefined);
});

test("duplicate end events request each page once and stop at the final page", async () => {
  const { search, calls, current } = setup();
  const first = search.setCategory(3);
  calls[0].succeed([food], true);
  await first;
  const page = search.loadMore();
  search.loadMore();
  assert.equal(calls.length, 2);
  assert.equal(current().status, "loading-more");
  assert.deepEqual(current().foods, [food]);
  assert.deepEqual(calls[1].args, ["", 3, 50, 50]);
  calls[1].succeed([other]);
  await page;
  search.loadMore();
  assert.equal(calls.length, 2);
  assert.deepEqual(current().foods, [food, other]);
});

test("failed pagination retains rows and retries only the failed page", async () => {
  const { search, calls, current } = setup();
  const first = search.setQuery("rice");
  calls[0].succeed([food], true);
  await first;
  const page = search.loadMore();
  calls[1].fail();
  await page;
  assert.equal(current().status, "page-error");
  assert.equal(current().error, "Offline");
  assert.deepEqual(current().foods, [food]);
  search.loadMore();
  assert.equal(calls.length, 2);
  const retry = search.retry();
  search.retry();
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2].args, ["rice", undefined, 50, 50]);
  assert.equal(current().error, undefined);
  calls[2].succeed([other], true);
  await retry;
  assert.deepEqual(current().foods, [food, other]);
  assert.equal(current().nextOffset, 100);
});

test("first-page retry uses active filters and distinguishes empty from idle", async () => {
  const { search, calls, current, states } = setup();
  const category = search.setCategory(3);
  calls[0].succeed([food]);
  await category;
  const query = search.setQuery("missing");
  calls[1].fail();
  await query;
  assert.equal(current().error, "Offline");
  const retry = search.retry();
  assert.deepEqual(calls[2].args, ["missing", 3, 50, 0]);
  calls[2].succeed([]);
  await retry;
  assert.deepEqual(states.map(s => s.status), ["idle", "loading", "results", "loading", "error", "loading", "empty"]);
  assert.equal(current().error, undefined);
});

test("clearing a failed search removes errors and prevents obsolete retries", async () => {
  const { search, calls, current } = setup();
  const pending = search.setQuery("rice");
  calls[0].fail();
  await pending;
  search.setQuery("");
  search.retry();
  assert.deepEqual(current(), idleFoodSearch);
  assert.equal(calls.length, 1);
});

test("unmount invalidation prevents subsequent state publication", async () => {
  const { search, calls, states } = setup();
  const pending = search.setQuery("rice");
  search.invalidate();
  calls[0].succeed([food]);
  await pending;
  assert.equal(states.length, 2);
});
