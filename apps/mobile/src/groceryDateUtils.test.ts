import assert from "node:assert/strict";
import test from "node:test";
import { formatExpiryDate, formatLocalDateOnly } from "./groceryDateUtils";

test("formats Grocery date-only values with a readable abbreviated month", () => {
  assert.equal(formatLocalDateOnly("2026-11-07", "en-GB"), "7 Nov 2026");
  assert.equal(formatExpiryDate("2026-11-07", "en-GB"), "7 Nov 2026");
});

test("uses the calendar date portion of ISO timestamps", () => {
  assert.equal(formatLocalDateOnly("2026-11-07T00:30:00.000Z", "en-GB"), "7 Nov 2026");
});

test("returns null for missing or invalid Grocery dates", () => {
  assert.equal(formatLocalDateOnly(null), null);
  assert.equal(formatLocalDateOnly(undefined), null);
  assert.equal(formatLocalDateOnly(""), null);
  assert.equal(formatLocalDateOnly("2026-02-30", "en-GB"), null);
  assert.equal(formatLocalDateOnly("not-a-date", "en-GB"), null);
});
