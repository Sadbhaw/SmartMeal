import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import Fastify, { type FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { createAccessToken } from "./auth.js";
import { profileRoutes } from "./profileRoutes.js";
import { calculateNutritionTargets, type NutritionProfile } from "./nutrition.js";

type Row = Record<string, unknown>;

class MemoryProfilePool {
  profiles = new Map<number, Row>();
  goals = new Map<number, Row[]>();
  snapshots = new Map<number, Row[]>();
  nextId = 1;
  transactions: string[] = [];

  async query(sql: string, values: unknown[] = []): Promise<{ rows: Row[]; rowCount: number }> {
    const statement = sql.replace(/\s+/g, " ").trim().toLowerCase();
    if (statement.startsWith("select id from users where id =")) {
      return { rows: [{ id: Number(values[0]) }], rowCount: 1 };
    }
    if (statement.startsWith("select code from goal_catalog")) {
      return { rows: ["weight_loss", "maintenance", "muscle_gain"].includes(String(values[0])) ? [{ code: values[0] }] : [], rowCount: 1 };
    }
    if (statement.startsWith("select id, goal_code from user_goals")) {
      const active = (this.goals.get(Number(values[0])) ?? []).filter((goal) => goal.status === "active");
      return { rows: active.map(({ id, goal_code }) => ({ id, goal_code })), rowCount: active.length };
    }
    if (statement.startsWith("select * from nutrition_target_snapshots")) {
      const rows = this.snapshots.get(Number(values[0])) ?? [];
      return { rows: rows.length ? [rows[rows.length - 1]!] : [], rowCount: rows.length ? 1 : 0 };
    }
    if (statement.startsWith("insert into user_goals")) {
      const userId = Number(values[0]);
      const row = { id: this.nextId++, user_id: userId, goal_code: values[1], goal_category: "nutrition", assignment_type: "primary", status: "active", effective_start_at: new Date(), effective_end_at: null, provenance: "profile_sync", created_at: new Date(), updated_at: new Date() };
      this.goals.set(userId, [...(this.goals.get(userId) ?? []), row]);
      return { rows: [row], rowCount: 1 };
    }
    if (statement.startsWith("update user_goals set status")) {
      const rows = this.goals.get(Number(values[1])) ?? [];
      const row = rows.find((goal) => goal.id === Number(values[0]));
      if (!row) return { rows: [], rowCount: 0 };
      row.status = "completed"; row.effective_end_at = new Date(); row.updated_at = new Date();
      return { rows: [row], rowCount: 1 };
    }
    if (statement.startsWith("insert into nutrition_target_snapshots")) {
      const userId = Number(values[0]);
      const previous = this.snapshots.get(userId) ?? [];
      const row = {
        id: this.nextId++, user_id: userId, primary_goal_code: values[1], calculation_inputs: JSON.parse(String(values[2])),
        calculator_id: values[3], calculator_version: values[4], bmr: values[5], maintenance_calories: values[6],
        target_calories: values[7], target_protein_g: values[8], target_carbohydrates_g: values[9], target_fat_g: values[10],
        effective_at: new Date(Date.now() + previous.length), created_at: new Date(), reason_code: values[11], source_code: values[12],
        legacy_unverified: false, supersedes_snapshot_id: values[13] ?? null,
      };
      this.snapshots.set(userId, [...previous, row]);
      return { rows: [row], rowCount: 1 };
    }
    if (statement.startsWith("select 1 from user_profiles")) {
      return { rows: this.profiles.has(Number(values[0])) ? [{ "?column?": 1 }] : [], rowCount: 1 };
    }
    if (statement.startsWith("select * from user_profiles")) {
      const row = this.profiles.get(Number(values[0]));
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (statement.startsWith("insert into user_profiles")) {
      const userId = Number(values[0]);
      if (this.profiles.has(userId)) {
        const error = Object.assign(new Error("duplicate profile"), { code: "23505" });
        throw error;
      }
      const row: Row = {
        user_id: userId,
        age: values[1], gender: values[2], height_cm: values[3], weight_kg: values[4],
        activity_level: values[5], goal: values[6], bmr: values[7],
        maintenance_calories: values[8], target_calories: values[9],
        target_protein_g: values[10], target_carbohydrates_g: values[11], target_fat_g: values[12],
      };
      this.profiles.set(userId, row);
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (statement.startsWith("update user_profiles set")) {
      const userId = Number(values[0]);
      const old = this.profiles.get(userId);
      if (!old) return { rows: [], rowCount: 0 };
      const row: Row = {
        ...old,
        age: values[1], gender: values[2], height_cm: values[3], weight_kg: values[4],
        activity_level: values[5], goal: values[6], bmr: values[7],
        maintenance_calories: values[8], target_calories: values[9],
        target_protein_g: values[10], target_carbohydrates_g: values[11], target_fat_g: values[12],
      };
      this.profiles.set(userId, row);
      return { rows: [{ ...row }], rowCount: 1 };
    }
    throw new Error(`Unexpected SQL in profile route test: ${statement}`);
  }

  async connect() {
    return {
      query: async (sql: string, values: unknown[] = []) => {
        const command = sql.trim().toUpperCase();
        if (["BEGIN", "COMMIT", "ROLLBACK"].includes(command)) {
          this.transactions.push(command);
          return { rows: [], rowCount: 0 };
        }
        return this.query(sql, values);
      },
      release: () => undefined,
    };
  }
}

const pool = new MemoryProfilePool();
let app: FastifyInstance;
const userAId = 101;
const userBId = 202;
const tokenA = createAccessToken(userAId);
const tokenB = createAccessToken(userBId);
const auth = (token: string) => ({ authorization: `Bearer ${token}` });
const profile: NutritionProfile = {
  age: 30,
  gender: "male",
  height_cm: 180,
  weight_kg: 80,
  activity_level: "moderately_active",
  goal: "maintenance",
};

const create = (token: string, payload: object = profile) => app.inject({
  method: "POST", url: "/api/profile", headers: auth(token), payload,
});

before(async () => {
  app = Fastify();
  profileRoutes(app, pool as unknown as Pool);
  await app.ready();
});

after(async () => app.close());

beforeEach(() => {
  pool.profiles.clear();
  pool.goals.clear();
  pool.snapshots.clear();
  pool.nextId = 1;
  pool.transactions.length = 0;
});

describe("profile API create and update", () => {
  it("creates a profile and returns server-calculated targets", async () => {
    const response = await create(tokenA);
    assert.equal(response.statusCode, 201);
    assert.deepEqual(response.json().data, {
      user_id: userAId,
      ...profile,
      ...calculateNutritionTargets(profile),
    });
  });

  it("keeps duplicate creation as a conflict", async () => {
    assert.equal((await create(tokenA)).statusCode, 201);
    const duplicate = await create(tokenA);
    assert.equal(duplicate.statusCode, 409);
  });

  it("updates a complete profile and recalculates all targets on the server", async () => {
    await create(tokenA);
    const changed: NutritionProfile = { ...profile, age: 35, weight_kg: 87, goal: "muscle_gain" };
    const response = await app.inject({ method: "PUT", url: "/api/profile", headers: auth(tokenA), payload: changed });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().data, { user_id: userAId, ...changed, ...calculateNutritionTargets(changed) });
    assert.deepEqual(pool.transactions, ["BEGIN", "COMMIT", "BEGIN", "COMMIT"]);
  });

  it("merges a partial update with existing values before validating and recalculating", async () => {
    await create(tokenA);
    const response = await app.inject({ method: "PUT", url: "/api/profile", headers: auth(tokenA), payload: { weight_kg: 90 } });
    const merged = { ...profile, weight_kg: 90 };
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().data, { user_id: userAId, ...merged, ...calculateNutritionTargets(merged) });
  });

  it("returns 404 when updating a profile that does not exist", async () => {
    const response = await app.inject({ method: "PUT", url: "/api/profile", headers: auth(tokenA), payload: { weight_kg: 90 } });
    assert.equal(response.statusCode, 404);
    assert.deepEqual(pool.transactions, ["BEGIN", "ROLLBACK"]);
  });

  it("rejects invalid merged values and leaves the existing profile unchanged", async () => {
    await create(tokenA);
    const response = await app.inject({ method: "PUT", url: "/api/profile", headers: auth(tokenA), payload: { weight_kg: -1 } });
    assert.equal(response.statusCode, 400);
    assert.equal(pool.profiles.get(userAId)?.weight_kg, 80);
    assert.deepEqual(pool.transactions, ["BEGIN", "COMMIT", "BEGIN", "ROLLBACK"]);
  });

  it("rejects client-supplied targets and owner IDs", async () => {
    await create(tokenA);
    const targetAttempt = await app.inject({
      method: "PUT", url: "/api/profile", headers: auth(tokenA), payload: { weight_kg: 90, target_calories: 1 },
    });
    const ownerAttempt = await app.inject({
      method: "PUT", url: "/api/profile", headers: auth(tokenA), payload: { weight_kg: 90, user_id: userBId },
    });
    assert.equal(targetAttempt.statusCode, 400);
    assert.equal(ownerAttempt.statusCode, 400);
    assert.equal(pool.profiles.get(userAId)?.weight_kg, 80);
  });

  it("scopes an update to the JWT user and cannot change another user's profile", async () => {
    await create(tokenA);
    await create(tokenB, { ...profile, weight_kg: 65 });
    const response = await app.inject({ method: "PUT", url: "/api/profile", headers: auth(tokenA), payload: { weight_kg: 95 } });
    assert.equal(response.statusCode, 200);
    assert.equal(pool.profiles.get(userAId)?.weight_kg, 95);
    assert.equal(pool.profiles.get(userBId)?.weight_kg, 65);
  });
});
