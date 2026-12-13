import assert from "node:assert/strict";
import test from "node:test";
import { getGroceryListPresentation, SingleFlightRequest } from "./groceryListState";

test("distinguishes initial loading from a successfully empty list", () => {
  assert.equal(getGroceryListPresentation({ loading: true, hasItems: false, hasError: false }), "loading");
  assert.equal(getGroceryListPresentation({ loading: false, hasItems: false, hasError: false }), "empty");
});

test("shows an initial error instead of a misleading empty state", () => {
  assert.equal(getGroceryListPresentation({ loading: false, hasItems: false, hasError: true }), "initial-error");
});

test("keeps existing content visible when refreshing fails", () => {
  assert.equal(getGroceryListPresentation({ loading: false, hasItems: true, hasError: true }), "content-error");
});

test("returns to content or empty presentation after a successful retry", () => {
  assert.equal(getGroceryListPresentation({ loading: false, hasItems: true, hasError: false }), "content");
  assert.equal(getGroceryListPresentation({ loading: false, hasItems: false, hasError: false }), "empty");
});

test("shares an active retry instead of starting overlapping list requests", async () => {
  const gate = new SingleFlightRequest();
  let requestCount = 0;
  let resolveRequest!: (value: string) => void;
  const operation = () => {
    requestCount += 1;
    return new Promise<string>((resolve) => { resolveRequest = resolve; });
  };

  const first = gate.run(operation);
  const repeatedTap = gate.run(operation);
  assert.equal(requestCount, 1);
  resolveRequest("updated list");
  assert.equal(await first, "updated list");
  assert.equal(await repeatedTap, "updated list");

  assert.equal(await gate.run(async () => {
    requestCount += 1;
    return "next retry";
  }), "next retry");
  assert.equal(requestCount, 2);
});
