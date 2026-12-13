import test from "node:test";
import assert from "node:assert/strict";
import { addPlanDays, formatPlanDate, getPlanMonth, getPlanWeek, startOfPlanWeek } from "./mealPlanDateUtils";

test("plan date helpers navigate local calendar dates across month and year boundaries", () => {
  assert.equal(addPlanDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addPlanDays("2026-03-08", 1), "2026-03-09");
});

test("plan week is Monday through Sunday and contains selected date", () => {
  assert.equal(startOfPlanWeek("2026-11-06"), "2026-11-02");
  assert.deepEqual(getPlanWeek("2026-11-06"), [
    "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08",
  ]);
});

test("month grid spans complete weeks and formats calendar dates without UTC shifting", () => {
  const month = getPlanMonth("2026-11-19");
  assert.equal(month.length, 42);
  assert.equal(month[0], "2026-10-26");
  assert.equal(month[month.length - 1], "2026-12-06");
  const label = formatPlanDate("2026-11-06", { weekday: "long", month: "long", day: "numeric" });
  assert.match(label, /Friday/);
  assert.match(label, /November/);
  assert.match(label, /6/);
});
