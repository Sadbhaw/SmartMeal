import { test } from "node:test";
import * as assert from "node:assert/strict";
import { LatestRequestGate, runLatestRequest, scheduleDebouncedTask } from "./latestRequest";

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};

test("LatestRequestGate ignores an earlier date response after a rapid switch", async () => {
  const gate = new LatestRequestGate();
  const oldResponse = deferred<string>();
  let displayedDateData = "";

  const oldRequest = gate.begin();
  const oldLoad = oldResponse.promise.then((data) => {
    if (gate.isCurrent(oldRequest)) displayedDateData = data;
  });

  const currentRequest = gate.begin();
  if (gate.isCurrent(currentRequest)) displayedDateData = "2026-11-06";
  oldResponse.resolve("2026-11-05");
  await oldLoad;

  assert.equal(displayedDateData, "2026-11-06");
});

test("a post-purchase inventory snapshot invalidates an older inventory load", async () => {
  const gate = new LatestRequestGate();
  const inventoryLoad = deferred<string>();
  let displayedInventory = "before purchase";

  const loadRequest = gate.begin();
  const pendingLoad = inventoryLoad.promise.then((inventory) => {
    if (gate.isCurrent(loadRequest)) displayedInventory = inventory;
  });

  gate.invalidate();
  displayedInventory = "updated by successful purchase";
  inventoryLoad.resolve("stale inventory response");
  await pendingLoad;

  assert.equal(displayedInventory, "updated by successful purchase");
});

test("LatestRequestGate ignores stale food search results and invalidates on cleanup", () => {
  const gate = new LatestRequestGate();
  const oldQuery = gate.begin();
  const newQuery = gate.begin();

  assert.equal(gate.isCurrent(oldQuery), false);
  assert.equal(gate.isCurrent(newQuery), true);

  gate.invalidate();
  assert.equal(gate.isCurrent(newQuery), false);
});

test("debounced search cancels superseded queries", async () => {
  let ran = false;
  const cancel = scheduleDebouncedTask(() => { ran = true; }, 15);
  cancel();
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(ran, false);
});

test("runLatestRequest publishes only current results and errors", async () => {
  const gate = new LatestRequestGate();
  const stale = deferred<string>();
  const oldRequest = gate.begin();
  const staleResult: string[] = [];
  const staleErrors: unknown[] = [];
  const oldRun = runLatestRequest(oldRequest, gate, () => stale.promise, (value) => staleResult.push(value), (error) => staleErrors.push(error), () => {});

  const currentRequest = gate.begin();
  const currentErrors: unknown[] = [];
  await runLatestRequest(currentRequest, gate, async () => { throw new Error("offline"); }, () => {}, (error) => currentErrors.push(error), () => {});
  stale.resolve("older query");
  await oldRun;

  assert.deepEqual(staleResult, []);
  assert.deepEqual(staleErrors, []);
  assert.equal((currentErrors[0] as Error).message, "offline");
});
