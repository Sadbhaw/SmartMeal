# SmartMeal PostgreSQL Test Database Runbook

PostgreSQL-backed API tests require an operator-provisioned disposable database. Tests never create the database or mark it disposable.

## Provisioning requirements

1. Create a fresh PostgreSQL database and server dedicated to a single test run. Use a database name matching `smartmeal_test` or `smartmeal_pN_test` (optional lowercase suffixes are supported).
2. Independently record the server's PostgreSQL `inet_server_addr()` and `inet_server_port()` identity.
3. As an operator with database-comment permission, set the database comment to exactly `smartmeal:disposable-test-database:v1`. Do not set this marker on the configured development database.
4. Set `SMARTMEAL_TEST_DATABASE_URL` to the disposable database URL and `SMARTMEAL_TEST_DATABASE_SERVER_ID` to the recorded `address:port` (IPv6 addresses use brackets, for example `[2001:db8::1]:5432`). Do not use `DB_*` or `DATABASE_URL` for test configuration.
5. Run unit tests first, then PostgreSQL tests. The test guard verifies the actual database name, actual server identity, and database comment before returning a pool. Migration execution goes through the same verified pool guard.
6. Collect results, then have the operator destroy the entire disposable database/server. The test suite deliberately does not delete fixture users or rows and does not disable append-only protections.

Example operator SQL, run only on the newly provisioned disposable database:

```sql
COMMENT ON DATABASE smartmeal_test IS 'smartmeal:disposable-test-database:v1';
```

## Commands

```powershell
npm run test:unit --workspace=@smartmeal/api
npm run test:postgres --workspace=@smartmeal/api
npm run type-check --workspace=@smartmeal/api
npm run type-check --workspace=@smartmeal/mobile
npm test --workspace=@smartmeal/mobile
```

API PostgreSQL tests run serially after a guarded migration preparation step. Without the explicit URL and server identity, the PostgreSQL command fails before opening a pool. Do not point it at `smartmeal`, even if a marker or test-like database name is present.
