import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import Fastify from "fastify";
import type { Response as InjectResponse } from "light-my-request";
import { authRoutes } from "./authRoutes.js";
import { hashToken } from "./auth.js";
import { AuthService } from "./authService.js";
import { createAccessToken } from "./auth.js";
import { foodRoutes } from "./foodRoutes.js";
import { mealRoutes } from "./mealRoutes.js";
import { registerPersonalizationRoutes } from "./personalizationRoutes.js";
import { profileRoutes } from "./profileRoutes.js";
import { registerRecommendationRoutes } from "./recommendationRoutes.js";
import { calculateNutritionTargets, type NutritionProfile } from "./nutrition.js";
import { MealService } from "./mealService.js";
import { connectTestDatabase, runTestMigrations } from "./testDatabase.js";

const dateDaysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const isoOn = (date: string, hour: number) => `${date}T${String(hour).padStart(2, "0")}:00:00.000Z`;

test("P2 personalization services and routes against isolated PostgreSQL migrations 001–012", async (t) => {
  const pool = await connectTestDatabase();
  const app = Fastify();
  try {
    await runTestMigrations(pool);
    const ledger = await pool.query("SELECT name FROM migrations ORDER BY name");
    assert.equal(ledger.rowCount, 12, "the disposable database must have migrations 001–012");
    assert.ok(ledger.rows.some((row) => row.name === "012_harden_personalization_history.sql"));

    const auth = new AuthService(pool);
    const suffix = randomUUID();
    const userA = await auth.registerUser(`p2a_${suffix}@example.test`, "P2test-password-123!");
    const userB = await auth.registerUser(`p2b_${suffix}@example.test`, "P2test-password-123!");
    const userC = await auth.registerUser(`p2c_${suffix}@example.test`, "P2test-password-123!");
    const userD = await auth.registerUser(`p2d_${suffix}@example.test`, "P2test-password-123!");
    const userRollback = await auth.registerUser(`p2r_${suffix}@example.test`, "P2test-password-123!");
    const userGoalRace = await auth.registerUser(`p2gr_${suffix}@example.test`, "P2test-password-123!");
    const userGoalActivationRace = await auth.registerUser(`p2ga_${suffix}@example.test`, "P2test-password-123!");
    const tokenA = createAccessToken(userA);
    const tokenB = createAccessToken(userB);
    const tokenRollback = createAccessToken(userRollback);
    profileRoutes(app, pool);
    foodRoutes(app, pool);
    mealRoutes(app, pool);
    registerRecommendationRoutes(app, pool);
    registerPersonalizationRoutes(app, pool);
    await app.ready();

    const request = async (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token?: string, payload?: unknown, headers: Record<string, string> = {}): Promise<InjectResponse> =>
      await app.inject({ method, url, headers: { ...(payload !== undefined ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, ...(payload !== undefined ? { payload: JSON.stringify(payload) } : {}) });

    await t.test("authentication, no-profile access, strict validation, and setup-required recommendations", async () => {
      assert.equal((await request("GET", "/api/profile/goals")).statusCode, 401);
      const current = await request("GET", "/api/profile/targets/current", tokenB);
      assert.equal(current.statusCode, 200);
      assert.equal(current.json().data.target, null);
      assert.equal(current.json().data.availability, "setup_required");
      const recs = await request("GET", `/api/recommendations?date=${dateDaysAgo(0)}`, tokenB);
      assert.equal(recs.statusCode, 409);
      assert.equal(recs.json().code, "nutrition_setup_required");
      const injected = await request("POST", "/api/profile/goals", tokenB, {
        goal_code: "maintenance", goal_category: "nutrition", assignment_type: "primary", user_id: userA,
      });
      assert.equal(injected.statusCode, 400);
      const badDate = await request("GET", "/api/profile/targets/history?from=2025-02-30", tokenB);
      assert.equal(badDate.statusCode, 400);
    });

    const profile: NutritionProfile = {
      age: 32, gender: "male", height_cm: 182, weight_kg: 82,
      activity_level: "moderately_active", goal: "maintenance",
    };
    await t.test("profile creation/update atomically synchronize goal and immutable snapshots", async () => {
      const created = await request("POST", "/api/profile", tokenA, profile);
      assert.equal(created.statusCode, 201);
      assert.equal(Number(created.json().data.target_calories), calculateNutritionTargets(profile).target_calories);
      const counts = await pool.query(
        `SELECT (SELECT COUNT(*) FROM user_goals WHERE user_id=$1 AND status='active' AND assignment_type='primary')::int AS goals,
                (SELECT COUNT(*) FROM nutrition_target_snapshots WHERE user_id=$1)::int AS snapshots`, [userA],
      );
      assert.equal(counts.rows[0].goals, 1);
      assert.equal(counts.rows[0].snapshots, 1);

      const unchanged = await request("PUT", "/api/profile", tokenA, { weight_kg: profile.weight_kg });
      assert.equal(unchanged.statusCode, 200);
      const afterNoop = await pool.query("SELECT COUNT(*)::int AS count FROM nutrition_target_snapshots WHERE user_id=$1", [userA]);
      assert.equal(afterNoop.rows[0].count, 1, "unchanged inputs do not create duplicate snapshots");

      const changed = await request("PUT", "/api/profile", tokenA, { weight_kg: 83 });
      assert.equal(changed.statusCode, 200);
      const history = await request("GET", "/api/profile/targets/history", tokenA);
      assert.equal(history.statusCode, 200);
      assert.equal(history.json().data.length, 2);
      assert.equal(history.json().data[0].supersedes_snapshot_id, history.json().data[1].id);
      assert.equal(history.json().data[0].legacy_unverified, false);
      assert.equal("user_id" in history.json().data[0], false);

      const goal = await request("POST", "/api/profile/goals", tokenA, {
        goal_code: "muscle_gain", goal_category: "nutrition", assignment_type: "primary",
      });
      assert.equal(goal.statusCode, 201);
      const unsupported = await request("POST", "/api/profile/goals", tokenA, {
        goal_code: "meal_prep", goal_category: "practical", assignment_type: "secondary",
      });
      assert.equal(unsupported.statusCode, 400);
      const active = await request("GET", "/api/profile/goals", tokenA);
      assert.equal(active.statusCode, 200);
      assert.equal(active.json().data.filter((item: { status: string; assignment_type: string }) => item.status === "active" && item.assignment_type === "primary").length, 1);
      const snapshotCount = await pool.query("SELECT COUNT(*)::int AS count FROM nutrition_target_snapshots WHERE user_id=$1", [userA]);
      assert.equal(snapshotCount.rows[0].count, 3);
    });

    await t.test("profile, goal changes and historical snapshots stay within the authenticated account", async () => {
      const goals = (await request("GET", "/api/profile/goals", tokenA)).json().data;
      const id = goals[0].id;
      assert.equal((await request("GET", "/api/profile", tokenB)).statusCode, 404);
      assert.equal((await request("PUT", "/api/profile", tokenB, { weight_kg: 79 })).statusCode, 404);
      assert.deepEqual((await request("GET", "/api/profile/targets/history", tokenB)).json().data, []);
      assert.deepEqual((await request("GET", "/api/profile/goals", tokenB)).json().data, []);
      assert.equal((await request("PATCH", `/api/profile/goals/${id}/status`, tokenB, {status: "paused"})).statusCode, 404);
      assert.equal((await request("POST", `/api/profile/goals/${id}/make-primary`, tokenB)).statusCode, 404);
      assert.deepEqual((await request("GET", "/api/profile/goals", tokenA)).json().data, goals);
      assert.equal((await request("GET", "/api/profile/targets/history", tokenA)).json().data.length, 3);
      assert.equal((await request("POST", "/api/meals", tokenA, { food_id: 1, meal_type_id: 1,
        quantity_unit: "g", quantity_value: "invalid", logged_date: dateDaysAgo(0) })).statusCode, 400);
    });

    await t.test("primary goal activation and concurrent profile creation preserve one active goal", async () => {
      const firstActivation = await request("POST", "/api/profile/goals", tokenB, {
        goal_code: "maintenance", goal_category: "nutrition", assignment_type: "primary",
      });
      assert.equal(firstActivation.statusCode, 201, "primary goal activation is supported without a profile");
      const firstGoalId = firstActivation.json().data.id as number;

      const competingActivations = await Promise.all([
        request("POST", "/api/profile/goals", createAccessToken(userGoalActivationRace), {
          goal_code: "weight_loss", goal_category: "nutrition", assignment_type: "primary",
        }),
        request("POST", "/api/profile/goals", createAccessToken(userGoalActivationRace), {
          goal_code: "muscle_gain", goal_category: "nutrition", assignment_type: "primary",
        }),
      ]);
      assert.ok(competingActivations.every((response) => response.statusCode === 201));
      const activationInvariant = await pool.query(
        "SELECT COUNT(*)::int AS count FROM user_goals WHERE user_id=$1 AND assignment_type='primary' AND status='active'",
        [userGoalActivationRace],
      );
      assert.equal(activationInvariant.rows[0].count, 1, "concurrent activations serialize to one active primary goal");

      const raceUserToken = createAccessToken(userGoalRace);
      const initialGoal = await request("POST", "/api/profile/goals", raceUserToken, {
        goal_code: "maintenance", goal_category: "nutrition", assignment_type: "primary",
      });
      assert.equal(initialGoal.statusCode, 201);
      const [profileResponse, lifecycleResponse] = await Promise.all([
        request("POST", "/api/profile", raceUserToken, { ...profile, goal: "muscle_gain" }),
        request("PATCH", `/api/profile/goals/${initialGoal.json().data.id}/status`, raceUserToken, { status: "completed" }),
      ]);
      assert.equal(profileResponse.statusCode, 201);
      assert.ok([200, 409].includes(lifecycleResponse.statusCode), "the lifecycle operation either serializes first or observes the profile");
      const finalState = await pool.query(
        `SELECT p.goal AS profile_goal, g.goal_code, COUNT(*) OVER()::int AS active_count
         FROM user_profiles p JOIN user_goals g ON g.user_id=p.user_id
         WHERE p.user_id=$1 AND g.assignment_type='primary' AND g.status='active'`, [userGoalRace],
      );
      assert.equal(finalState.rows.length, 1);
      assert.equal(finalState.rows[0].active_count, 1);
      assert.equal(finalState.rows[0].goal_code, finalState.rows[0].profile_goal);
      await pool.query(`
        CREATE OR REPLACE FUNCTION p2_test_fail_goal_insert() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'test goal insertion failure'; END; $$;
        CREATE TRIGGER p2_test_fail_goal_insert BEFORE INSERT ON user_goals
          FOR EACH ROW EXECUTE FUNCTION p2_test_fail_goal_insert();
      `);
      let failedGoalChange: InjectResponse;
      try {
        failedGoalChange = await request("PUT", "/api/profile", raceUserToken, { goal: "weight_loss" });
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS p2_test_fail_goal_insert ON user_goals; DROP FUNCTION IF EXISTS p2_test_fail_goal_insert();");
      }
      assert.equal(failedGoalChange!.statusCode, 500);
      const afterRollback = await pool.query(
        `SELECT p.goal AS profile_goal, g.goal_code FROM user_profiles p JOIN user_goals g ON g.user_id=p.user_id
         WHERE p.user_id=$1 AND g.assignment_type='primary' AND g.status='active'`, [userGoalRace],
      );
      assert.equal(afterRollback.rows.length, 1);
      assert.equal(afterRollback.rows[0].profile_goal, "muscle_gain");
      assert.equal(afterRollback.rows[0].goal_code, "muscle_gain");
      assert.ok(firstGoalId > 0);
    });

    await t.test("profile, goal, and snapshot rollback together when snapshot insertion fails", async () => {
      await pool.query(`
        CREATE OR REPLACE FUNCTION p2_test_fail_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'test snapshot failure'; END; $$;
        CREATE TRIGGER p2_test_fail_snapshot BEFORE INSERT ON nutrition_target_snapshots
          FOR EACH ROW EXECUTE FUNCTION p2_test_fail_snapshot();
      `);
      const failed = await request("POST", "/api/profile", tokenRollback, profile);
      await pool.query("DROP TRIGGER p2_test_fail_snapshot ON nutrition_target_snapshots; DROP FUNCTION p2_test_fail_snapshot();");
      assert.equal(failed.statusCode, 500);
      const persisted = await pool.query(
        `SELECT (SELECT COUNT(*) FROM user_profiles WHERE user_id=$1)::int AS profiles,
                (SELECT COUNT(*) FROM user_goals WHERE user_id=$1)::int AS goals`, [userRollback],
      );
      assert.deepEqual(persisted.rows[0], { profiles: 0, goals: 0 });
    });

    await t.test("as-of daily summaries use UTC effective snapshots, same-day latest wins, and legacy status stays explicit", async () => {
      const historicalProfile: NutritionProfile = { ...profile, goal: "maintenance" };
      const targets = calculateNutritionTargets(historicalProfile);
      await pool.query(
        `INSERT INTO user_profiles(user_id,age,gender,height_cm,weight_kg,activity_level,goal,bmr,maintenance_calories,target_calories,target_protein_g,target_carbohydrates_g,target_fat_g)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [userC, historicalProfile.age, historicalProfile.gender, historicalProfile.height_cm, historicalProfile.weight_kg, historicalProfile.activity_level, historicalProfile.goal,
          targets.bmr, targets.maintenance_calories, targets.target_calories, targets.target_protein_g, targets.target_carbohydrates_g, targets.target_fat_g],
      );
      await pool.query("INSERT INTO user_goals(user_id,goal_code,goal_category,assignment_type,status,provenance) VALUES($1,'maintenance','nutrition','primary','active','test_fixture')", [userC]);
      const d4 = dateDaysAgo(4), d3 = dateDaysAgo(3), d2 = dateDaysAgo(2), d5 = dateDaysAgo(5);
      const inputJson = JSON.stringify(historicalProfile);
      const first = await pool.query(
        `INSERT INTO nutrition_target_snapshots(user_id,primary_goal_code,calculation_inputs,calculator_id,calculator_version,bmr,maintenance_calories,target_calories,target_protein_g,target_carbohydrates_g,target_fat_g,effective_at,reason_code,source_code,legacy_unverified)
         VALUES($1,'maintenance',$2::jsonb,'test','1',$3,$4,$5,$6,$7,$8,$9,'fixture','integration',FALSE) RETURNING id`,
        [userC,inputJson,targets.bmr,targets.maintenance_calories,2000,targets.target_protein_g,targets.target_carbohydrates_g,targets.target_fat_g,isoOn(d4,10)],
      );
      const second = await pool.query(
        `INSERT INTO nutrition_target_snapshots(user_id,primary_goal_code,calculation_inputs,calculator_id,calculator_version,bmr,maintenance_calories,target_calories,target_protein_g,target_carbohydrates_g,target_fat_g,effective_at,reason_code,source_code,legacy_unverified,supersedes_snapshot_id)
         VALUES($1,'maintenance',$2::jsonb,'test','1',$3,$4,2100,$5,$6,$7,$8,'fixture','integration',FALSE,$9) RETURNING id`,
        [userC,inputJson,targets.bmr,targets.maintenance_calories,targets.target_protein_g,targets.target_carbohydrates_g,targets.target_fat_g,isoOn(d3,10),first.rows[0].id],
      );
      const third = await pool.query(
        `INSERT INTO nutrition_target_snapshots(user_id,primary_goal_code,calculation_inputs,calculator_id,calculator_version,bmr,maintenance_calories,target_calories,target_protein_g,target_carbohydrates_g,target_fat_g,effective_at,reason_code,source_code,legacy_unverified,supersedes_snapshot_id)
         VALUES($1,'maintenance',$2::jsonb,'test','1',$3,$4,2200,$5,$6,$7,$8,'fixture','integration',FALSE,$9) RETURNING id`,
        [userC,inputJson,targets.bmr,targets.maintenance_calories,targets.target_protein_g,targets.target_carbohydrates_g,targets.target_fat_g,isoOn(d2,18),second.rows[0].id],
      );
      const food = await pool.query("SELECT id FROM foods WHERE name='Brown Bread' LIMIT 1");
      const mealType = await pool.query("SELECT id FROM meal_types WHERE name='Breakfast' LIMIT 1");
      assert.ok(food.rows[0] && mealType.rows[0], "baseline migrations seed Brown Bread and Breakfast");
      await new MealService(pool).createMealEntry(userC, food.rows[0].id, mealType.rows[0].id, 50, "g", d5);
      const mealService = new MealService(pool);
      const beforeFirst = await mealService.getDailyNutritionSummary(userC, d5);
      assert.equal(beforeFirst.target_status, "unavailable");
      assert.equal(beforeFirst.targets, null);
      assert.ok(beforeFirst.consumed.calories > 0, "meal nutrients survive without a target");
      const firstDay = await mealService.getDailyNutritionSummary(userC, d4);
      assert.equal(firstDay.targets?.calories, 2000);
      const between = await mealService.getDailyNutritionSummary(userC, d3);
      assert.equal(between.targets?.calories, 2100);
      const sameDay = await mealService.getDailyNutritionSummary(userC, d2);
      assert.equal(sameDay.targets?.calories, 2200, "latest effective snapshot on the UTC day wins");
      assert.equal(sameDay.target_snapshot_id, Number(third.rows[0].id));

      const legacy = await pool.query(
        `INSERT INTO nutrition_target_snapshots(user_id,primary_goal_code,calculation_inputs,calculator_id,calculator_version,bmr,maintenance_calories,target_calories,target_protein_g,target_carbohydrates_g,target_fat_g,effective_at,reason_code,source_code,legacy_unverified)
         VALUES($1,'maintenance',$2::jsonb,'unknown_legacy',NULL,$3,$4,1900,$5,$6,$7,$8,'legacy_fixture','integration',TRUE)`,
        [userD,inputJson,targets.bmr,targets.maintenance_calories,targets.target_protein_g,targets.target_carbohydrates_g,targets.target_fat_g,isoOn(dateDaysAgo(1),10)],
      );
      void legacy;
      const legacyDay = await mealService.getDailyNutritionSummary(userD, dateDaysAgo(1));
      assert.equal(legacyDay.target_status, "unverified_legacy");
      assert.equal(legacyDay.targets?.calories, 1900);
    });

    await t.test("empty lifestyle catalog, consent events, and onboarding states", async () => {
      const lifestyle = await request("GET", "/api/profile/lifestyle", tokenA);
      assert.equal(lifestyle.statusCode, 200);
      assert.equal(lifestyle.json().data.configurable, false);
      assert.deepEqual(lifestyle.json().data.available_preferences, []);
      const unsupportedLifestyle = await request("PUT", "/api/profile/lifestyle", tokenA, {
        preferences: [{ preference_code: "cooking_time", schema_version: 1, preference_value: { minutes: 20 } }],
      });
      assert.equal(unsupportedLifestyle.statusCode, 400);

      const absentConsent = await request("GET", "/api/profile/consents", tokenA);
      assert.ok(absentConsent.json().data.purposes.every((item: { current_status: string }) => item.current_status === "not_recorded"));
      const grantKey = randomUUID();
      const grantBody = { purpose_code: "personalization", policy_version: "v1", event_type: "granted", source_code: "settings" };
      const grant = await request("POST", "/api/profile/consents/events", tokenA, grantBody, { "idempotency-key": grantKey });
      assert.equal(grant.statusCode, 201);
      const otherConsents = await request("GET", "/api/profile/consents", tokenB);
      assert.deepEqual(otherConsents.json().data, absentConsent.json().data);
      const grantReplay = await request("POST", "/api/profile/consents/events", tokenA, grantBody, { "idempotency-key": grantKey });
      assert.equal(grantReplay.statusCode, 200);
      assert.equal(grantReplay.json().data.replayed, true);
      const grantMismatch = await request("POST", "/api/profile/consents/events", tokenA, { ...grantBody, policy_version: "v2" }, { "idempotency-key": grantKey });
      assert.equal(grantMismatch.statusCode, 409);
      const withdrawKey = randomUUID();
      const withdrawBody = { ...grantBody, event_type: "withdrawn" };
      assert.equal((await request("POST", "/api/profile/consents/events", tokenA, withdrawBody, { "idempotency-key": withdrawKey })).statusCode, 201);
      assert.equal((await request("POST", "/api/profile/consents/events", tokenA, withdrawBody, { "idempotency-key": withdrawKey })).statusCode, 200);
      assert.equal((await request("POST", "/api/profile/consents/events", tokenA, { ...grantBody, purpose_code: "ai_provider_sharing" }, { "idempotency-key": randomUUID() })).statusCode, 201);
      assert.equal((await request("POST", "/api/profile/consents/events", tokenA, { ...grantBody, purpose_code: "unapproved" }, { "idempotency-key": randomUUID() })).statusCode, 400);

      const unsupportedFlow = await request("PUT", "/api/profile/onboarding", tokenA, {
        flow_code: "unsupported_setup", flow_version: "nutrition_setup_v1", current_stage: "preferences", status: "completed",
        sections: [],
      });
      assert.equal(unsupportedFlow.statusCode, 400);
      const progress = await request("PUT", "/api/profile/onboarding", tokenA, {
        flow_code: "nutrition_setup", flow_version: "nutrition_setup_v1", current_stage: "complete", status: "completed",
        sections: [{ section_code: "choices", answer_state: "explicit_none" }, { section_code: "optional", answer_state: "not_answered" }],
      });
      assert.equal(progress.statusCode, 200, progress.body);
      assert.equal(progress.json().data.status, "completed");
      assert.deepEqual(progress.json().data.sections.map((row: { answer_state: string }) => row.answer_state), ["explicit_none", "not_answered"]);
      assert.equal((await request("GET", "/api/profile/onboarding", tokenB)).json().data, null);
      assert.equal((await request("POST", "/api/profile/consents/events", tokenA, { ...grantBody, provenance: { raw_evidence: "x" } }, { "idempotency-key": randomUUID() })).statusCode, 400);
    });

    await t.test("feedback context ownership, lifecycle, idempotency replay/mismatch, and concurrency", async () => {
      const contextA = randomUUID(), contextB = randomUUID();
      await pool.query("INSERT INTO recommendation_contexts(id,user_id,ranking_version,context) VALUES($1,$2,'test','{}'),($3,$4,'test','{}')", [contextA,userA,contextB,userB]);
      const payload = { context_id: contextA, feedback_code: "like" };
      const key = randomUUID();
      const [one, two] = await Promise.all([
        request("POST", "/api/recommendation-feedback", tokenA, payload, { "idempotency-key": key }),
        request("POST", "/api/recommendation-feedback", tokenA, payload, { "idempotency-key": key }),
      ]);
      assert.deepEqual([one.statusCode, two.statusCode].sort(), [200, 201]);
      const feedbackId = one.statusCode === 201 ? one.json().data.id : two.json().data.id;
      const replay = await request("POST", "/api/recommendation-feedback", tokenA, payload, { "idempotency-key": key });
      assert.equal(replay.statusCode, 200);
      assert.equal(replay.json().data.id, feedbackId);
      const mismatch = await request("POST", "/api/recommendation-feedback", tokenA, { ...payload, feedback_code: "too_expensive" }, { "idempotency-key": key });
      assert.equal(mismatch.statusCode, 409);
      const crossUser = await request("POST", "/api/recommendation-feedback", tokenB, payload, { "idempotency-key": randomUUID() });
      assert.equal(crossUser.statusCode, 404);
      const withdrawKey = randomUUID();
      const withdrawal = await request("POST", `/api/recommendation-feedback/${feedbackId}/withdraw`, tokenA, undefined, { "idempotency-key": withdrawKey });
      assert.equal(withdrawal.statusCode, 201);
      assert.equal((await request("POST", `/api/recommendation-feedback/${feedbackId}/withdraw`, tokenA, undefined, { "idempotency-key": withdrawKey })).statusCode, 200);
      assert.equal((await request("POST", `/api/recommendation-feedback/${feedbackId}/withdraw`, tokenA, undefined, { "idempotency-key": randomUUID() })).statusCode, 409);
      assert.equal((await request("POST", `/api/recommendation-feedback/${feedbackId}/withdraw`, tokenB, undefined, { "idempotency-key": randomUUID() })).statusCode, 404);
    });

    await t.test("recommendations issue owned feedback contexts only with verified targets", async () => {
      const result = await request("GET", `/api/recommendations?date=${dateDaysAgo(0)}`, tokenA);
      assert.equal(result.statusCode, 200);
      for (const recommendation of result.json().data.recommendations) {
        assert.match(recommendation.context_id, /^[0-9a-f-]{36}$/i);
        const owned = await pool.query("SELECT user_id,food_id FROM recommendation_contexts WHERE id=$1", [recommendation.context_id]);
        assert.equal(Number(owned.rows[0].user_id), userA);
        assert.equal(Number(owned.rows[0].food_id), recommendation.food.id);
      }
    });
  } finally {
    await app.close();
    await pool.end();
  }
});

test("session ownership, rotation, replay, expiry and simultaneous refresh on PostgreSQL", async () => {
  const pool = await connectTestDatabase();
  const app = Fastify();
  try {
    authRoutes(app, new AuthService(pool));
    const post = (path: string, payload: object, access?: string) => app.inject({
      method: "POST", url: "/api/auth/" + path, payload,
      headers: access ? { authorization: "Bearer " + access } : {},
    });
    const credentials = { email: randomUUID() + "@example.test", password: randomUUID() };
    const registration = await post("register", credentials);
    assert.equal(registration.statusCode, 201);
    const a = registration.json();
    assert.ok(!("password" in a) && !("password_hash" in a));
    const duplicate = { ...credentials, email: credentials.email.toUpperCase() };
    assert.equal((await post("register", duplicate)).statusCode, 409);
    assert.equal((await post("login", { ...credentials, password: randomUUID() })).statusCode, 401);
    const b = (await post("register", { ...credentials, email: randomUUID() + "@example.test" })).json();
    const refresh = (token: string) => post("refresh", { refresh_token: token });
    const logout = (access: string, token: string) => post("logout", { refresh_token: token }, access);
    assert.equal((await logout(a.access_token, b.refresh_token)).statusCode, 200);
    const rotated = await refresh(b.refresh_token);
    assert.equal(rotated.statusCode, 200);
    assert.ok(rotated.json().refresh_token !== b.refresh_token);
    assert.equal((await refresh(b.refresh_token)).statusCode, 401);
    assert.equal((await refresh(rotated.json().refresh_token)).statusCode, 401);
    const pair = await Promise.all([refresh(a.refresh_token), refresh(a.refresh_token)]);
    assert.deepEqual(pair.map(r => r.statusCode).sort(), [200, 401]);
    // A second use revokes the family, even when the requests raced.
    assert.equal((await refresh(pair.find(r => r.statusCode === 200)!.json().refresh_token)).statusCode, 401);
    const login = await post("login", duplicate);
    assert.equal(login.statusCode, 200);
    const session = login.json();
    assert.equal((await logout(session.access_token, session.refresh_token)).statusCode, 200);
    assert.equal((await refresh(session.refresh_token)).statusCode, 401);
    const expired = (await post("login", credentials)).json().refresh_token;
    await pool.query("UPDATE refresh_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash=$1", [hashToken(expired)]);
    assert.equal((await refresh(expired)).statusCode, 401);
  } finally {
    await app.close();
    await pool.end();
  }
});
