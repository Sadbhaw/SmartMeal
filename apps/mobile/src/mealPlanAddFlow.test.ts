import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { runAddFlow } from "./mealPlanAddFlow";

describe("runAddFlow", () => {
  it("returns added with no refresh error when both succeed", async () => {
    const result = await runAddFlow(
      async () => {},
      async () => {}
    );
    assert.deepEqual(result, { status: "added", refreshError: null });
  });

  it("returns add_failed when the add throws", async () => {
    const result = await runAddFlow(
      async () => {
        throw new Error("boom");
      },
      async () => {}
    );
    assert.deepEqual(result, { status: "add_failed", message: "boom" });
  });

  it("returns added with a refresh error when only the refresh throws", async () => {
    const result = await runAddFlow(
      async () => {},
      async () => {
        throw new Error("refresh failed");
      }
    );
    assert.deepEqual(result, {
      status: "added",
      refreshError: "refresh failed",
    });
  });

  it("uses a default message for non-Error add failures", async () => {
    const result = await runAddFlow(
      async () => {
        throw "nope";
      },
      async () => {}
    );
    assert.deepEqual(result, {
      status: "add_failed",
      message: "Failed to add food",
    });
  });
});