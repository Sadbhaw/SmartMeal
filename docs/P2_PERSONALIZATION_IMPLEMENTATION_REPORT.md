# P2 Personalization Implementation Report

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

## Executive summary

The P2 personalization service and API integration is implemented in the existing API. Authenticated services now manage measurements, primary goals, target snapshots, food preferences, lifestyle catalog access, purpose-specific consent events, onboarding progress, and recommendation feedback. Profile create/update work is transactional with primary-goal synchronization and immutable target snapshots. Daily nutrition summaries resolve the snapshot effective for the requested UTC date; recommendations require a verified target and create owned feedback contexts.

P2 integration tests passed against a disposable PostgreSQL database after applying migrations 001–012 there. API and mobile TypeScript checks passed. Some broader regression checks remain incomplete. One Stage 0–8 meal-plan test was accidentally run against the configured development database because that test hardcodes `DB_HOST`/`DB_NAME`; it failed during cleanup because the P1 append-only measurement trigger rejected cascading deletion. The test did not invoke the migration runner. Its temporary test users may remain. The configured database ledger currently reports migration 012 present, contrary to the baseline recorded before this pass. No migration runner or migration SQL was intentionally executed against that configured database during this P2 pass; the cause of the ledger discrepancy is unknown.

## Initial repository and Git state

At the start of the P2 continuation, the recorded Git state was 29 modified tracked files and 71 untracked files, including migrations 006–012 and prior Stage 0–8 work. These were treated as existing user work and preserved. No commit, reset, clean, stash, or destructive checkout was used.

The configured database was inspected read-only at the end. Its ledger contains `011_create_personalization_schema.sql` and `012_harden_personalization_history.sql`. This conflicts with the earlier P1/P2 baseline that recorded 012 as unapplied. No configured database migration was intentionally run during this pass. The P2 test runner used a disposable PostgreSQL container bound to loopback port 55438 and database `smartmeal_p2_test`.

## Architecture discovered and changes made

The existing API uses Fastify, PostgreSQL, bearer authentication, and profile routes/services. `user_profiles` held calculator outputs; meal summaries previously used those current values regardless of requested date; recommendations consumed that profile-based summary. The existing migration runner runs migrations at API startup, so it was not started for this work.

New services:

- `apps/api/src/transactions.ts`: transaction helper with rollback and client release.
- `apps/api/src/nutritionTargetService.ts`: effective target lookup, history, immutable snapshots, calculator provenance, UTC date resolution, and legacy verification status.
- `apps/api/src/personalizationService.ts`: measurements and corrections, primary goal lifecycle, dietary preferences, lifestyle catalog access, consent status/events, onboarding state, and feedback set/withdraw lifecycle.

New routes:

- `apps/api/src/personalizationRoutes.ts`: authenticated endpoints under `/api/profile/{measurements,goals,targets,preferences,lifestyle,consents,onboarding}` and `/api/recommendation-feedback`.
- Registered in `apps/api/src/index.ts`.

All ownership is derived from authenticated identity. Request parsers reject unknown properties; ownership identifiers and client-calculated targets are not accepted. Response DTOs omit internal ownership identifiers. Preference categories remain `dietary_choice`, `food_like`, and `food_dislike`; allergy and intolerance categories are rejected. The lifestyle catalog is empty and arbitrary keys are rejected.

## Profile, goals, and target snapshots

Existing profile creation/update now use a transaction to synchronize the one active primary goal and append a target snapshot. Partial updates merge omitted fields through the existing profile behavior. The server remains authoritative for nutrition calculations and uses the existing calculator; target changes append a successor snapshot, while unchanged calculations do not create duplicates. Failed snapshot insertion rolls back profile and goal changes.

Only the approved primary goals (`weight_loss`, `maintenance`, `muscle_gain`) are accepted. Secondary goals remain unavailable because the taxonomy is unapproved. Legacy snapshots remain marked unverified until a profile save validates the current values; recommendations return a setup/unverified error until a verified target exists.

Daily summaries select the latest snapshot effective before the next UTC midnight for the requested calendar date. This gives same-day updates a “latest effective timestamp wins” rule. Before any snapshot, consumed meal nutrients remain available while targets are `unavailable`. Legacy snapshots return their stored values with `unverified_legacy`, not reconstructed historical values.

## Consent and onboarding

Consent status defaults to `not_recorded`. The implementation recognizes `personalization` and `ai_provider_sharing` as separate purposes; this does not enable AI data sharing. Events are append-only and idempotent by user/key. Identical retries return the original event; key reuse for a different event returns 409. Client provenance payloads are rejected.

Onboarding progress is independent of consent. Supported section states are `not_answered`, `answered`, `explicit_none`, and `skipped`. P1 defines no approved required-section registry, so completion does not require arbitrary fields; unsupported flow codes are rejected. Deployment/product work must define approved required sections before any fields become mandatory.

## Transactions, ownership, and idempotency

Profile, goal, and snapshot writes run in one transaction. Measurement corrections, consent events, onboarding progress, feedback creation, and feedback withdrawal use transactions and lock the authenticated user's row where idempotency/lifecycle serialization is needed. Database constraints from migrations 011–012 provide ownership and append-only guarantees. Feedback references a recommendation context belonging to the same user; a set event is a root and withdrawal appends one eligible successor. Duplicate withdrawal is rejected. Consent and feedback compare idempotency operations and return 409 on mismatch.

## Migrations and rollout

No schema migration was added or modified for P2. The P2 PostgreSQL integration test applied migrations 001–012 only to a disposable loopback-only PostgreSQL 16 container/database and verified the ledger contained 12 entries. No full-schema migration claim is based on the configured database. The configured ledger inspection was read-only; it showed 012 present at the end, despite the earlier baseline stating it was absent. The exact actor/time that changed this ledger is not established by this work.

The test `apps/api/src/personalization.integration.test.ts` refuses to run unless `SMARTMEAL_P2_TEST_DATABASE_URL` targets loopback and `/smartmeal_p2_test`. P1 PostgreSQL migration-constraint tests require the distinct `/smartmeal_p1_test` database. Both were intended for disposable fixtures only.

## Verification results

- `npm run type-check --workspace=@smartmeal/api` — passed.
- `npm run type-check --workspace=@smartmeal/mobile` — passed.
- `npx tsx --test src/personalization.integration.test.ts` against the disposable `/smartmeal_p2_test` database — 9 passed, 0 failed; migrations 001–012 applied only to that ephemeral test database.
- `npx tsx --test src/personalizationPostgres.test.ts src/personalizationSchema.test.ts` against the disposable `/smartmeal_p1_test` database — 5 passed, 0 failed, including migration 012's incompatible-catalog preflight.
- Focused API unit and mock tests (contracts, profile route mocks, nutrition, auth, recommendation engine, meal-plan nutrition) — 77 passed, 0 failed after updating the onboarding test semantics.
- Mobile focused tests — 15 passed, 0 failed.
- `npx tsx --test src/mealPlanRoutes.test.ts` against the disposable migrated database — 18 route tests passed; the file-level teardown failed because the P1 append-only trigger rejects cascading `DELETE FROM users`. The ephemeral container was stopped and removed afterward.
- A prior broad mixed API test invocation accidentally included `mealPlanRoutes.test.ts` before the disposable DB was configured; that test defaults to the configured `smartmeal` database. Its route tests ran but teardown failed at append-only history. A read-only final count found 20 users matching that test's broad `mp-a-`/`mp-b-` prefix; without a baseline these cannot all be attributed to this pass. No cleanup was attempted because cascade deletion is prohibited by append-only constraints.
- Mobile focused tests — 15 passed.
- Stage 0–8 DB-backed regression coverage is incomplete; only the meal-plan route suite was run on the disposable database. Its 18 route assertions passed, while teardown exposed the append-only cascade issue described above.
- `git diff --check` — passed (Git emitted only line-ending conversion warnings).
- Final Git status preserves all recorded pre-existing changes and contains the P2 additions/modifications listed below; no commit was made.

## Limitations and deployment decisions

- No approved secondary goal taxonomy exists; secondary assignments are rejected.
- Lifestyle preference catalog remains empty pending approval.
- No required onboarding section registry exists; completion uses the current empty configuration.
- Consent purposes are limited to `personalization` and `ai_provider_sharing`; no AI sharing is implemented.
- Allergy/intolerance filtering, account export/deletion, data sharing, and learned recommendation ranking remain out of scope.
- Legacy targets remain unverified until profile validation; users may need a profile save before recommendations become available.
- The configured database ledger currently includes migration 012, contrary to the baseline supplied before work. No configured migration was intentionally applied by this pass; investigate the environment/operator history before deployment.
- A hardcoded Stage 0–8 meal-plan test was accidentally pointed at the configured DB and failed deleting test users due append-only constraints. Temporary test users may remain; no manual cleanup was attempted because append-only history and test data ownership could not safely be distinguished after the failed teardown.

## Files created or modified by the P2 work in this pass

Created: `apps/api/src/transactions.ts`, `apps/api/src/nutritionTargetService.ts`, `apps/api/src/personalizationService.ts`, `apps/api/src/personalizationRoutes.ts`, `apps/api/src/personalization.integration.test.ts`, and this report.

Modified: `apps/api/src/index.ts`, `apps/api/src/profileService.ts`, `apps/api/src/profileRoutes.ts`, `apps/api/src/profileRoutes.test.ts`, `apps/api/src/mealService.ts`, `apps/api/src/mealRoutes.ts`, `apps/api/src/recommendationService.ts`, `apps/api/src/recommendationRoutes.ts`, `apps/api/src/personalizationContracts.ts`, and `apps/api/src/personalizationContracts.test.ts`.

The worktree also contains many existing Stage 0–8 and P0/P1 changes; this report does not claim ownership of those earlier changes.
