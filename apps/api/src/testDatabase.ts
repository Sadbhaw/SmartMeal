import { Pool } from "pg";
import { runMigrations } from "../db/migrate.js";

export const TEST_DATABASE_MARKER = "smartmeal:disposable-test-database:v1";
export const TEST_DATABASE_URL_ENV = "SMARTMEAL_TEST_DATABASE_URL";
export const TEST_DATABASE_SERVER_ENV = "SMARTMEAL_TEST_DATABASE_SERVER_ID";

export interface TestDatabaseConfig {
  connectionString: string;
  databaseName: string;
  expectedServerId: string;
}

type TestPoolFactory = (connectionString: string) => Pool;
const verifiedPools = new WeakSet<Pool>();
const safeDatabaseName = /^smartmeal_(?:p[1-9][0-9]*_)?test(?:_[a-z0-9]+)*$/;

export function parseTestDatabaseConfig(env: NodeJS.ProcessEnv = process.env): TestDatabaseConfig {
  const connectionString = env[TEST_DATABASE_URL_ENV];
  const expectedServerId = env[TEST_DATABASE_SERVER_ENV]?.trim();
  if (!connectionString) {
    throw new Error(`${TEST_DATABASE_URL_ENV} is required; application database settings are never used for tests`);
  }
  if (!expectedServerId || !/^[A-Za-z0-9._:\[\]-]+$/.test(expectedServerId)) {
    throw new Error(`${TEST_DATABASE_SERVER_ENV} must identify the expected PostgreSQL server`);
  }

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(`${TEST_DATABASE_URL_ENV} must be a valid PostgreSQL URL`);
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(`${TEST_DATABASE_URL_ENV} must use the PostgreSQL protocol`);
  }
  let databaseName: string;
  try {
    databaseName = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error(`${TEST_DATABASE_URL_ENV} has an invalid database name`);
  }
  if (!databaseName || databaseName.toLowerCase() === "smartmeal" || !safeDatabaseName.test(databaseName)) {
    throw new Error(`${TEST_DATABASE_URL_ENV} must name an approved disposable test database`);
  }
  return { connectionString, databaseName, expectedServerId };
}

export function redactDatabaseUrl(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return "<redacted database URL>";
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    return "<redacted database URL>";
  }
}

export function formatDatabaseServerId(address: string, port: number): string {
  const host = address.includes(":") && !address.startsWith("[") ? `[${address}]` : address;
  return `${host}:${port}`;
}

export async function connectTestDatabase(
  env: NodeJS.ProcessEnv = process.env,
  poolFactory: TestPoolFactory = (connectionString) => new Pool({ connectionString }),
): Promise<Pool> {
  const config = parseTestDatabaseConfig(env);
  let pool: Pool;
  try {
    pool = poolFactory(config.connectionString);
  } catch {
    throw new Error("Could not create the configured test database pool");
  }
  try {
    const result = await pool.query<{
      database_name: string;
      server_address: string | null;
      server_port: number | null;
      marker: string | null;
    }>(`SELECT current_database() AS database_name,
               host(inet_server_addr()) AS server_address,
               inet_server_port() AS server_port,
               shobj_description(d.oid, 'pg_database') AS marker
        FROM pg_database d
        WHERE d.datname = current_database()`);
    const identity = result.rows[0];
    if (!identity || identity.database_name !== config.databaseName) {
      throw new Error("Connected database name does not match the explicitly configured test database");
    }
    if (!identity.server_address || !identity.server_port
      || formatDatabaseServerId(identity.server_address, identity.server_port) !== config.expectedServerId) {
      throw new Error("Connected PostgreSQL server identity does not match the explicit test server identity");
    }
    if (identity.marker !== TEST_DATABASE_MARKER) {
      throw new Error("Database is not marked as a disposable SmartMeal test database");
    }
    verifiedPools.add(pool);
    return pool;
  } catch (error) {
    try { await pool.end(); } catch { /* preserve the identity-check error */ }
    if (error instanceof Error && error.message.startsWith("Connected database")) throw error;
    if (error instanceof Error && error.message.startsWith("Connected PostgreSQL")) throw error;
    if (error instanceof Error && error.message.startsWith("Database is not marked")) throw error;
    throw new Error("Could not verify the disposable test database identity; the pool was closed");
  }
}

export function assertVerifiedTestPool(pool: Pool): void {
  if (!verifiedPools.has(pool)) {
    throw new Error("PostgreSQL test operation requires a pool verified by connectTestDatabase");
  }
}

export async function runTestMigrations(pool: Pool): Promise<void> {
  assertVerifiedTestPool(pool);
  await runMigrations(pool);
}
