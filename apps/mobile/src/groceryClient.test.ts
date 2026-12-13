import { test, describe } from "node:test";
import assert from "node:assert";
import { formatExpiryDate, isExpired } from "./groceryDateUtils";

type GroceryItem = {
  id: number;
  user_id: number;
  name: string;
  quantity_value: number;
  quantity_unit: string;
  expiry_date: string | null | undefined;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

describe("formatExpiryDate", () => {
  test("formats YYYY-MM-DD with a readable abbreviated month", () => {
    assert.strictEqual(formatExpiryDate("2026-10-31", "en-GB"), "31 Oct 2026");
  });

  test("formats YYYY-MM-DD with single-digit month and day", () => {
    assert.strictEqual(formatExpiryDate("2026-01-05", "en-GB"), "5 Jan 2026");
  });

  test("formats YYYY-MM-DD with single-digit month", () => {
    assert.strictEqual(formatExpiryDate("2026-03-15", "en-GB"), "15 Mar 2026");
  });

  test("formats YYYY-MM-DD with single-digit day", () => {
    assert.strictEqual(formatExpiryDate("2026-12-01", "en-GB"), "1 Dec 2026");
  });

  test("returns null for null input", () => {
    assert.strictEqual(formatExpiryDate(null), null);
  });

  test("returns null for undefined input", () => {
    assert.strictEqual(formatExpiryDate(undefined), null);
  });

  test("returns null for empty string", () => {
    assert.strictEqual(formatExpiryDate(""), null);
  });

  test("returns null for invalid date string", () => {
    assert.strictEqual(formatExpiryDate("not-a-date"), null);
  });

  test("returns null for DD-MM-YYYY format (wrong input format)", () => {
    assert.strictEqual(formatExpiryDate("31-10-2026"), null);
  });

  test("handles full ISO datetime string by extracting date part", () => {
    assert.strictEqual(formatExpiryDate("2026-10-31T00:00:00.000Z", "en-GB"), "31 Oct 2026");
  });
});

describe("isExpired", () => {
  const makeItem = (expiryDate: string | null | undefined): GroceryItem => ({
    id: 1,
    user_id: 1,
    name: "Test Item",
    quantity_value: 1,
    quantity_unit: "pcs",
    expiry_date: expiryDate,
    notes: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  });

  test("returns false for null expiry_date", () => {
    assert.strictEqual(isExpired(makeItem(null)), false);
  });

  test("returns false for undefined expiry_date", () => {
    assert.strictEqual(isExpired(makeItem(undefined)), false);
  });

  // Fixed local 01:00 catches UTC date drift in time zones such as Asia/Kolkata.
  const cases = [
    ["returns false for a future date", "2026-05-15", false],
    ["returns true for a past date", "2026-03-16", true],
    ["returns true for today's date (expires today)", "2026-04-15", true],
    ["returns false for tomorrow's date", "2026-04-16", false],
    ["returns true for yesterday's date", "2026-04-14", true],
  ] as const;

  for (const [name, expiry, expected] of cases) {
    test(name, (t) => {
      t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 3, 15, 1) });
      assert.strictEqual(isExpired(makeItem(expiry)), expected);
    });
  }

  const boundaries = [
    ["local midnight", new Date(2026, 3, 16), "2026-04-16"],
    ["month-end rollover", new Date(2026, 4, 1), "2026-05-01"],
    ["year-end rollover", new Date(2027, 0, 1), "2027-01-01"],
  ] as const;

  for (const [name, midnight, expiry] of boundaries) {
    test(`expires exactly at ${name}`, (t) => {
      const item = makeItem(expiry);
      t.mock.timers.enable({ apis: ["Date"], now: midnight.getTime() - 1 });
      assert.strictEqual(isExpired(item), false);
      t.mock.timers.tick(1);
      assert.strictEqual(isExpired(item), true);
    });
  }
});
