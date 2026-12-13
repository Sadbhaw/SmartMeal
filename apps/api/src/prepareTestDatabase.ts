import { connectTestDatabase, runTestMigrations } from "./testDatabase.js";

async function prepare(): Promise<void> {
  const pool = await connectTestDatabase();
  try {
    await runTestMigrations(pool);
  } finally {
    await pool.end();
  }
}

void prepare().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "Test database preparation failed"}\n`);
  process.exitCode = 1;
});
