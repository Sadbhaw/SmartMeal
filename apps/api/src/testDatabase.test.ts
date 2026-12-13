import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import {
  connectTestDatabase,
  formatDatabaseServerId,
  parseTestDatabaseConfig,
  redactDatabaseUrl,
  TEST_DATABASE_MARKER,
} from "./testDatabase.js";

const validEnv = () => ({
  SMARTMEAL_TEST_DATABASE_URL: "postgres://private-user:very-secret@db.example:6432/smartmeal_test_ci?sslpassword=query-secret",
  SMARTMEAL_TEST_DATABASE_SERVER_ID: "127.0.0.1:5432",
}) as NodeJS.ProcessEnv;

const fakePool = (identity: Record<string, unknown>, state: { ended: boolean }, queryError?: Error) => ({
  query: async () => {
    if (queryError) throw queryError;
    return { rows: [identity] };
  },
  end: async () => { state.ended = true; },
}) as unknown as Pool;

test("test database configuration fails closed without its dedicated URL", () => {
  assert.throws(
    () => parseTestDatabaseConfig({ DB_NAME: "safe_test", DATABASE_URL: "postgres://unused/smartmeal_test" } as NodeJS.ProcessEnv),
    /SMARTMEAL_TEST_DATABASE_URL is required/,
  );
});

test("test database configuration rejects malformed, non-PostgreSQL, and unsafe names before pool creation", async () => {
  const cases = [
    [{ SMARTMEAL_TEST_DATABASE_URL: "not-a-url", SMARTMEAL_TEST_DATABASE_SERVER_ID: "127.0.0.1:5432" }, /valid PostgreSQL URL/],
    [{ SMARTMEAL_TEST_DATABASE_URL: "https://db.example/smartmeal_test", SMARTMEAL_TEST_DATABASE_SERVER_ID: "127.0.0.1:5432" }, /PostgreSQL protocol/],
    [{ SMARTMEAL_TEST_DATABASE_URL: "postgres://db.example/smartmeal", SMARTMEAL_TEST_DATABASE_SERVER_ID: "127.0.0.1:5432" }, /approved disposable test database/],
    [{ SMARTMEAL_TEST_DATABASE_URL: "postgres://db.example/smartmeal_prod_test", SMARTMEAL_TEST_DATABASE_SERVER_ID: "127.0.0.1:5432" }, /approved disposable test database/],
  ] as const;
  for (const [env, pattern] of cases) {
    let factoryCalled = false;
    await assert.rejects(
      connectTestDatabase(env as NodeJS.ProcessEnv, () => { factoryCalled = true; throw new Error("must not create pool"); }),
      pattern,
    );
    assert.equal(factoryCalled, false);
  }
});

test("test URL is not taken from normal application database settings", () => {
  const env = validEnv();
  delete env.SMARTMEAL_TEST_DATABASE_URL;
  env.DB_NAME = "smartmeal";
  env.DATABASE_URL = "postgres://user:password@localhost/smartmeal";
  assert.throws(() => parseTestDatabaseConfig(env), /SMARTMEAL_TEST_DATABASE_URL is required/);
});

test("test database configuration requires explicit server identity", () => {
  const env = validEnv();
  delete env.SMARTMEAL_TEST_DATABASE_SERVER_ID;
  assert.throws(() => parseTestDatabaseConfig(env), /SMARTMEAL_TEST_DATABASE_SERVER_ID/);
});

test("database marker must be explicitly present and correct", async () => {
  for (const marker of [null, "wrong-marker"]) {
    const state = { ended: false };
    await assert.rejects(
      connectTestDatabase(validEnv(), () => fakePool({
        database_name: "smartmeal_test_ci", server_address: "127.0.0.1", server_port: 5432, marker,
      }, state)),
      /not marked as a disposable SmartMeal test database/,
    );
    assert.equal(state.ended, true);
  }
});

test("actual database name and server identity must match configured expectations", async () => {
  const mismatchCases = [
    { database_name: "smartmeal", server_address: "127.0.0.1", server_port: 5432, marker: TEST_DATABASE_MARKER },
    { database_name: "smartmeal_test_ci", server_address: "10.0.0.8", server_port: 5432, marker: TEST_DATABASE_MARKER },
  ];
  const patterns = [/Connected database name/, /Connected PostgreSQL server identity/];
  for (let i = 0; i < mismatchCases.length; i++) {
    const state = { ended: false };
    await assert.rejects(
      connectTestDatabase(validEnv(), () => fakePool(mismatchCases[i]!, state)),
      patterns[i]!,
    );
    assert.equal(state.ended, true);
  }
});

test("valid database marker, name, and server identity return an open pool", async () => {
  const state = { ended: false };
  const pool = await connectTestDatabase(validEnv(), () => fakePool({
    database_name: "smartmeal_test_ci", server_address: "127.0.0.1", server_port: 5432, marker: TEST_DATABASE_MARKER,
  }, state));
  assert.ok(pool);
  assert.equal(state.ended, false);
});

test("connection verification errors close the pool without exposing credentials", async () => {
  const state = { ended: false };
  await assert.rejects(
    connectTestDatabase(validEnv(), () => fakePool({}, state, new Error("postgres://private-user:very-secret@db.example/secret"))),
    (error: unknown) => {
      assert.equal((error as Error).message.includes("very-secret"), false);
      assert.equal((error as Error).message.includes("private-user"), false);
      return /identity; the pool was closed/.test((error as Error).message);
    },
  );
  assert.equal(state.ended, true);
});

test("connection URL redaction removes credentials and query parameters", () => {
  const url = validEnv().SMARTMEAL_TEST_DATABASE_URL!;
  const redacted = redactDatabaseUrl(url);
  assert.equal(redacted, "postgres://db.example:6432/smartmeal_test_ci");
  assert.doesNotMatch(redacted, /private-user|very-secret|query-secret/);
});

test("server identity format safely brackets IPv6 addresses", () => {
  assert.equal(formatDatabaseServerId("2001:db8::5", 5432), "[2001:db8::5]:5432");
});
