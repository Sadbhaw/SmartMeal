import { test } from "node:test";
import * as assert from "node:assert/strict";
import { getMealDatePresentation } from "./mealDatePresentation";

test("formats today and yesterday as relative labels with localized month and day", () => {
  assert.deepEqual(getMealDatePresentation("2026-11-06", "2026-11-06", "en-US"), {
    relativeLabel: "Today",
    dateText: "Nov 6",
  });
  assert.deepEqual(getMealDatePresentation("2026-11-05", "2026-11-06", "en-US"), {
    relativeLabel: "Yesterday",
    dateText: "Nov 5",
  });
});

test("formats older dates with a localized weekday and handles month and year boundaries", () => {
  assert.deepEqual(getMealDatePresentation("2026-11-04", "2026-11-06", "en-US"), {
    relativeLabel: null,
    dateText: "Wednesday, Nov 4",
  });
  assert.equal(getMealDatePresentation("2025-12-31", "2026-01-01", "en-US").relativeLabel, "Yesterday");
  assert.equal(getMealDatePresentation("2025-12-30", "2026-01-01", "en-US").dateText, "Tuesday, Dec 30");
});

test("rejects impossible calendar dates instead of silently displaying a different day", () => {
  assert.throws(() => getMealDatePresentation("2026-02-30", "2026-03-01", "en-US"), /Invalid calendar date/);
});
