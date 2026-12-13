import assert from "node:assert/strict";
import test from "node:test";
import { buildUtcMeasurementRange, isMeasurementCorrectionLeaf } from "./measurementDateRange.js";
import { ContractValidationError, parseBodyMeasurementCreateRequest } from "./personalizationContracts.js";
import { PersonalizationError, PersonalizationService } from "./personalizationService.js";
import type { Pool, PoolClient } from "pg";

test("builds inclusive UTC calendar-day filters as half-open instants", () => {
  assert.deepEqual(buildUtcMeasurementRange("2024-02-29", "2024-03-01"), {
    fromInclusive: "2024-02-29T00:00:00.000Z",
    toExclusive: "2024-03-02T00:00:00.000Z",
  });
  assert.deepEqual(buildUtcMeasurementRange(undefined, "2025-01-31"), {
    fromInclusive: null, toExclusive: "2025-02-01T00:00:00.000Z",
  });
});

test("measurement service binds explicit UTC instants rather than SQL date casts", async () => {
  let received: unknown[] = [];
  const pool = { query: async (_sql: string, values: unknown[]) => { received = values; return { rows: [] }; } } as unknown as Pool;
  await new PersonalizationService(pool).listMeasurements(9, { from: "2026-04-01", to: "2026-04-02" });
  assert.deepEqual(received, [9, null, "2026-04-01T00:00:00.000Z", "2026-04-03T00:00:00.000Z"]);
});

test("rejects invalid UTC dates and reversed date ranges", () => {
  assert.throws(() => buildUtcMeasurementRange("2025-02-30"), /valid UTC date/);
  assert.throws(() => buildUtcMeasurementRange("2025-03-02", "2025-03-01"), /on or before/);
});

test("base measurement creation rejects correction relationship fields", () => {
  assert.throws(() => parseBodyMeasurementCreateRequest({
    measurement_type: "weight", value: 70, unit: "kg", observed_at: "2025-01-01T00:00:00Z", corrects_measurement_id: 4,
  }), ContractValidationError);
});

test("correction eligibility is limited to records without a successor", () => {
  assert.equal(isMeasurementCorrectionLeaf(false), true);
  assert.equal(isMeasurementCorrectionLeaf(true), false);
});

test("service rejects correction of a non-leaf as a stable 409 without inserting", async () => {
  const statements: string[] = [];
  let reads = 0;
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql === "BEGIN" || sql === "ROLLBACK" || sql === "COMMIT") return { rows: [] };
      reads++;
      if (reads === 1) return { rows: [{ id: 7, measurement_type: "weight" }] };
      if (reads === 2) return { rows: [{ "?column?": 1 }] };
      throw new Error("Unexpected database query");
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client } as unknown as Pool;
  const service = new PersonalizationService(pool);
  await assert.rejects(service.createMeasurement(4, {
    measurement_type: "weight", value: 72, unit: "kg", observed_at: "2026-01-01T00:00:00.000Z",
  }, 7), (error: unknown) => error instanceof PersonalizationError && error.statusCode === 409 && error.code === "correction_conflict");
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO body_measurements")), false);
  assert.ok(statements.includes("ROLLBACK"));
});

test("service permits correcting a correction when that chain record is a leaf", async () => {
  let reads = 0;
  let insertValues: unknown[] = [];
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      if (sql === "BEGIN" || sql === "ROLLBACK" || sql === "COMMIT") return { rows: [] };
      reads++;
      if (reads === 1) return { rows: [{ id: 8, measurement_type: "weight" }] };
      if (reads === 2) return { rows: [] };
      if (sql.includes("INSERT INTO body_measurements")) {
        insertValues = values ?? [];
        return { rows: [{ id: 9, measurement_type: "weight", value: "72", unit: "kg", observed_at: "2026-01-02T00:00:00.000Z", source_code: "profile_api", provenance: {}, corrects_measurement_id: 8, created_at: "2026-01-02T00:00:00.000Z" }] };
      }
      throw new Error("Unexpected database query");
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client } as unknown as Pool;
  const result = await new PersonalizationService(pool).createMeasurement(4, {
    measurement_type: "weight", value: 72, unit: "kg", observed_at: "2026-01-02T00:00:00.000Z",
  }, 8);
  assert.equal(result.corrects_measurement_id, 8);
  assert.equal(insertValues[6], 8);
});
