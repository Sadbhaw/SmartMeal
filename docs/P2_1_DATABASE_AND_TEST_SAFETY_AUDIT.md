# P2.1 Database and Test Safety Audit

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

**Scope:** read-only database investigation, test isolation audit, and P2 source risk review. No implementation fixes were made.

## 1. Executive summary

- The configured database is `smartmeal` on the local Docker-published PostgreSQL endpoint (`localhost:5432`, database server address `172.19.0.2:5432`). Credentials are omitted. All audit SQL ran after `BEGIN READ ONLY` and ended with `ROLLBACK`.
- The configured ledger has migrations 001–012. Migration 012 is present with a stored `applied_at` value of `2026-11-06 14:28:34.251` in the ledger's timezone-less timestamp column. Migration 011 is recorded at `2026-11-06 13:58:21.098`.
- The configured database's audited functions, triggers, constraints, indexes, and approved goal catalog match the intent and definitions in migrations 011–012. All 49 audited constraints are validated; all 19 audited indexes are valid and ready. No audited trigger is disabled.
- There are now **22** matching `mp-a-…@test.com` / `mp-b-…@test.com` users, not 20. The initial P2.1 database snapshot contained 20; two additional matching users (IDs 1281 and 1283) appeared in a later read-only snapshot during this audit. This audit issued no write SQL, so their creation is not attributable to these queries. Their origin is unknown.
- The P2 report's migration discrepancy has a strong test-run explanation: migration 012's recorded time precedes the 14:28:38 creation of users 1270/1271 by about 4.7 seconds. `mealPlanRoutes.test.ts` generates exactly the `mp-a-${Date.now()}` and `mp-b-${Date.now()}` email forms. Meanwhile, `meal.test.ts`, `mealPlanService.test.ts`, and `smartShoppingList.test.ts` invoke the general migration runner and default to `smartmeal`. The exact process that applied 012 cannot be identified from the ledger alone.
- Nine of the 23 API test files directly use PostgreSQL. Several default to the configured database; three invoke the migration runner. Tests also perform user deletion that is blocked by append-only protections, or omit fixture cleanup entirely.
- P2 transaction and ownership coverage exists, but code review found a race in primary-goal lifecycle handling and a production recommendation filter that is hardcoded to hide test-food names. These need explicit stabilization follow-up.

## 2. Initial Git state and preservation

The Git snapshot at audit start had **31 modified tracked files and 78 untracked files**. Existing migrations 006–012, P0/P1 documentation and source, Stage 0–8 work, and scratch files were all pre-existing. No reset, clean, stash, checkout, or commit was used.

Modified tracked paths at the start:

- API: `apps/api/src/foodService.ts`, `grocery.test.ts`, `groceryRoutes.ts`, `groceryService.ts`, `index.ts`, `meal.test.ts`, `mealRoutes.ts`, `mealService.ts`, `nutrition.ts`, `profile.test.ts`, `profileRoutes.ts`, `profileService.ts`, `shoppingList.test.ts`, `shoppingListRoutes.ts`, `shoppingListService.ts`.
- Mobile: `apps/mobile/app.json`, `apps/mobile/package.json`, `apps/mobile/src/App.tsx`, `AuthScreens.tsx`, `FoodScreens.tsx`, `InventoryScreen.tsx`, `MealScreens.tsx`, `ProfileScreens.tsx`, `ShoppingListScreen.tsx`, `foodClient.ts`, `groceryClient.test.ts`, `groceryClient.ts`, `shoppingListClient.ts`.
- Root/docs: `docs/DEVELOPMENT_ROADMAP.md`, root `package-lock.json`, root `package.json`.

Untracked paths at the start (listed in groups):

- Migrations: `apps/api/db/migrations/006_create_meal_plans.sql` through `012_harden_personalization_history.sql` (the seven files 006–012).
- API food/grocery: `apps/api/src/foodData.test.ts`, `foodData.ts`, `foodService.test.ts`, `groceryUnits.test.ts`, `groceryUnits.ts`.
- API meal plans: `apps/api/src/mealPlanNutrition.test.ts`, `mealPlanNutrition.ts`, `mealPlanRoutes.test.ts`, `mealPlanRoutes.ts`, `mealPlanService.test.ts`, `mealPlanService.ts`.
- API personalization/recommendations: `apps/api/src/nutritionTargetService.ts`, `personalization.integration.test.ts`, `personalizationContracts.test.ts`, `personalizationContracts.ts`, `personalizationPostgres.test.ts`, `personalizationRoutes.ts`, `personalizationSchema.test.ts`, `personalizationService.ts`, `profileRoutes.test.ts`, `recommendation.test.ts`, `recommendationEngine.test.ts`, `recommendationEngine.ts`, `recommendationRoutes.ts`, `recommendationService.ts`, `transactions.ts`.
- API shopping: `apps/api/src/shoppingComparison.test.ts`, `shoppingComparison.ts`, `shoppingInventoryMatcher.test.ts`, `shoppingInventoryMatcher.ts`, `shoppingRequirements.test.ts`, `shoppingRequirements.ts`, `shoppingRequirementsService.ts`, `smartShoppingList.test.ts`, `smartShoppingListService.ts`.
- Mobile: `apps/mobile/assets/`, `apps/mobile/src/HomeScreen.tsx`, `MealPlanQuantityInput.tsx`, `MealPlanScreen.tsx`, `RecommendationScreens.tsx`, `components.tsx`, `formatNutritionNumber.test.ts`, `formatNutritionNumber.ts`, `mealPlanAddFlow.test.ts`, `mealPlanAddFlow.ts`, `mealPlanAddItem.test.ts`, `mealPlanAddItem.ts`, `mealPlanClient.test.ts`, `mealPlanClient.ts`, `mealPlanDateUtils.test.ts`, `mealPlanDateUtils.ts`, `mealPlanResponse.ts`, `profileFormModel.test.ts`, `profileFormModel.ts`, `recommendationClient.test.ts`, `recommendationClient.ts`, `recommendationData.ts`, `servingQuantity.test.ts`, `servingQuantity.ts`, `shoppingListData.test.ts`, `shoppingListData.ts`, `theme.ts`.
- Docs/scratch: `docs/P0_PERSONALIZATION_ARCHITECTURE_AUDIT.md`, `P0_PROFILE_FOUNDATION_IMPLEMENTATION.md`, `P1_PERSONALIZATION_ARCHITECTURE_DECISIONS.md`, `P1_PERSONALIZATION_SCHEMA_AND_API_CONTRACTS.md`, `P2_PERSONALIZATION_IMPLEMENTATION_REPORT.md`, `PLAN_PAGE_UX_IMPLEMENTATION.md`, root `gdc.txt`, `tc.txt`, `test.txt`.

During the audit, additional unrelated work appeared in the shared worktree: `apps/mobile/src/mealClient.ts` became modified, and `apps/mobile/src/latestRequest.ts` plus `apps/mobile/src/latestRequest.test.ts` appeared as untracked. They were not modified by this audit. The only file created for this audit is this report. No existing file was overwritten.

## 3. Configured database identity and ledger

The API obtains database connection fields from `DB_HOST`, `DB_PORT`, `DB_NAME`, and `DB_USER`, falling back to `localhost`, `5432`, `smartmeal`, and `smartmeal`. The password is sourced from `DB_PASSWORD` with a source fallback and was not printed. The audit resolved to:

| Field | Observed |
|---|---|
| Configured host | `localhost` |
| Port | `5432` |
| Database | `smartmeal` |
| Connected server address | `172.19.0.2` |
| Connected server port | `5432` |
| Connected role | `smartmeal` |
| Audit transaction | `READ ONLY`; rolled back after SELECTs |

The migration ledger contains every migration from `001_create_users_and_refresh_tokens.sql` through `012_harden_personalization_history.sql`. The significant entries are:

| Migration | Stored `applied_at` |
|---|---|
| `011_create_personalization_schema.sql` | `2026-11-06 13:58:21.098` |
| `012_harden_personalization_history.sql` | `2026-11-06 14:28:34.251` |

These columns are PostgreSQL `timestamp without time zone`; the values above are stored wall-clock values, not asserted UTC instants. The audit session's `TimeZone` was `UTC`.

## 4. Migration 012 actual-schema comparison

### Functions

All four functions defined/replaced by migration 012 exist in `public`; their installed bodies match the migration source:

- `reject_personalization_history_mutation()` — raises SQLSTATE `55000` on forbidden mutation.
- `enforce_body_measurement_correction_insert()` — locks and validates an existing same-user, same-type predecessor.
- `enforce_target_snapshot_insert()` — locks and validates an existing same-user predecessor and requires strictly increasing `effective_at`.
- `enforce_recommendation_feedback_insert()` — requires `set` roots and validates a same-user, same-context `set` predecessor for one withdrawal.

### Triggers

Seven expected triggers exist and are enabled (`tgenabled = O`, normal enabled state):

| Table | Trigger | Function | Purpose |
|---|---|---|---|
| `body_measurements` | `body_measurements_append_only` | `reject_personalization_history_mutation` | Reject UPDATE, DELETE, TRUNCATE |
| `body_measurements` | `body_measurements_validate_correction` | `enforce_body_measurement_correction_insert` | Validate corrections |
| `nutrition_target_snapshots` | `nutrition_target_snapshots_append_only` | `reject_personalization_history_mutation` | Reject UPDATE, DELETE, TRUNCATE |
| `nutrition_target_snapshots` | `nutrition_target_snapshots_validate_successor` | `enforce_target_snapshot_insert` | Validate successor order |
| `recommendation_feedback` | `recommendation_feedback_append_only` | `reject_personalization_history_mutation` | Reject UPDATE, DELETE, TRUNCATE |
| `recommendation_feedback` | `recommendation_feedback_validate_insert` | `enforce_recommendation_feedback_insert` | Validate feedback lifecycle |
| `user_consents` | `user_consents_append_only` | `reject_personalization_history_mutation` | Reject UPDATE, DELETE, TRUNCATE |

No trigger on `goal_catalog` is expected. PostgreSQL's canonical `pg_get_triggerdef` prints the DELETE/UPDATE event order differently from source text; the event set and timing match. No trigger definition difference was found.

### Constraints and indexes

The audited tables (`goal_catalog`, `body_measurements`, `nutrition_target_snapshots`, `recommendation_feedback`, and `user_consents`) have 49 constraints and 19 indexes. All 49 constraints are validated; all 19 indexes report valid and ready.

Key installed invariants include the approved goal check, measurement composite same-owner FK/self-reference check, unique single correction index, snapshot composite same-owner FK/strict-successor trigger/self-reference check and unique single-successor index, feedback same-owner/context FKs, root/successor indexes, event-shape check, and per-user idempotency uniqueness, plus per-user consent idempotency uniqueness. Installed definitions match migrations 011–012; the original broader `goal_catalog_category_check` from 011 remains alongside the narrower 012 support check, as expected.

No object was repaired or changed during verification.

### Goal catalog

The actual catalog contains exactly:

| Code | Category | Target supported |
|---|---|---|
| `maintenance` | nutrition | yes |
| `muscle_gain` | nutrition | yes |
| `weight_loss` | nutrition | yes |

No secondary goal codes are present.

## 5. Investigation of matching test accounts

The email values were inspected only to filter records; they are redacted here. All matching addresses follow the two fixture-like forms `mp-a-[redacted]@test.com` and `mp-b-[redacted]@test.com`. The only repository test found constructing those exact forms is `mealPlanRoutes.test.ts`, which uses `Date.now()` for the suffix. That is strong fixture-pattern evidence, but the database has no run ID to prove which invocation created a specific account.

`users.created_at` is also `timestamp without time zone`. Values below are database-stored wall-clock values. The paired account IDs and timestamps are:

| IDs (A/B) | Stored creation time | Attribution |
|---|---|---|
| 601 / 602 | 2026-11-02 13:32:13.738 / .786 | Fixture-pattern match; predates P2.1 and P2 work. |
| 603 / 604 | 2026-11-02 13:32:30.966 / 13:32:31.002 | Fixture-pattern match; predates P2.1 and P2 work. |
| 605 / 606 | 2026-11-02 13:42:13.747 / .793 | Fixture-pattern match; predates P2.1 and P2 work. |
| 610 / 611 | 2026-11-03 09:38:57.434 / .493 | Fixture-pattern match; predates P2.1 and P2 work. |
| 619 / 621 | 2026-11-03 11:54:23.532 / .630 | Fixture-pattern match; predates P2.1 and P2 work. |
| 645 / 647 | 2026-11-03 11:54:51.864 / .926 | Fixture-pattern match; predates P2.1 and P2 work. |
| 653 / 656 | 2026-11-03 11:55:17.048 / .118 | Fixture-pattern match; predates P2.1 and P2 work. |
| 687 / 690 | 2026-11-03 12:06:51.755 / .835 | Fixture-pattern match; ID 687 has one meal plan; other origin uncertain. |
| 1270 / 1271 | 2026-11-06 14:28:38.939 / .975 | Strongly possibly attributable to the P2 test run described below. |
| 1274 / 1275 | 2026-11-06 14:53:37.590 / .628 | Possibly attributable to the later P2 `mealPlanRoutes.test.ts` run recorded in the previous report. |
| 1281 / 1283 | 2026-11-06 15:07:25.250 / .318 | Appeared after the first 20-account snapshot during this audit; possibly a concurrent test, but source is unknown. |

There are **22 accounts at the later snapshot**. The earlier in-audit snapshot contained the first 20 rows, ending at IDs 1274/1275. The two later rows have no dependent records in the audited tables. All SQL in this audit was read-only, so the later appearance is not caused by this audit's SQL.

For all 22 users, no `user_profiles`, `user_goals`, `body_measurements`, `nutrition_target_snapshots`, `user_consents`, `recommendation_contexts`, `recommendation_feedback`, `food_preferences`, `user_lifestyle_preferences`, `onboarding_progress`, `onboarding_section_progress`, `refresh_tokens`, `meal_entries`, grocery, or shopping-list rows were found. ID 687 alone has one `meal_plans` row; it has zero `meal_plan_items`. No other foreign-key dependent rows were found. No record was changed or deleted.

**Classification:** the naming pattern makes all 22 clearly test-fixture-like, and the source contains an exact generator for that pattern. IDs 601–690 predate P2 and are not attributable to P2 work. IDs 1270/1271 have the strongest match to a migration-runner test invocation because their creation follows the 012 ledger time by about 4.7 seconds. IDs 1274/1275 are consistent with the previously reported accidental route-test invocation. IDs 1281/1283 appeared during this audit and cannot be attributed from available evidence. The precise test process for any individual pair is not provable from database metadata alone.

## 6. Database-backed API test inventory

The API directory contains 23 `*.test.ts` files. Nine directly instantiate PostgreSQL pools; many read `DB_HOST`/`DB_PORT`/`DB_NAME` and default to `localhost:5432/smartmeal`. `runMigrations` checks and applies all migration files without verifying the database is disposable and without an advisory lock. A glob test command can run DB-backed files concurrently against the same default database.

| Test file | DB access | Database selection | Writes data | Cleanup behavior | Safety |
|---|---|---|---|---|---|
| `auth.test.ts` | No | None | No | None | Safe unit test |
| `foodData.test.ts` | No | None | No | None | Safe unit test |
| `foodService.test.ts` | No PostgreSQL pool found | None | No DB writes | None | Safe unit/mock test |
| `grocery.test.ts` | Yes, `pg.Pool` | `DB_*`, defaults to `smartmeal` | Registers users; writes grocery rows | Closes app/pool; does not delete fixtures | Unsafe on shared DB; persistent test data |
| `groceryUnits.test.ts` | No | None | No | None | Safe unit test |
| `health.test.ts` | No PostgreSQL pool found | None | No DB writes | None | Safe unit/route test |
| `meal.test.ts` | Yes, `pg.Pool` | `DB_*`, defaults to `smartmeal` | Calls `runMigrations`; creates users/profile/meals | Deletes users; P2 RESTRICT/append-only dependencies can block it | High risk; can apply migrations to configured DB |
| `mealPlanNutrition.test.ts` | No | None | No | None | Safe unit test |
| `mealPlanRoutes.test.ts` | Yes, `pg.Pool` | Direct `DB_*` fallbacks, defaults to `smartmeal` | Creates two users, foods, meal plans/items | Deletes plans and foods, then users; user deletion fails on append-only cascade | High risk on shared DB; demonstrated teardown failure |
| `mealPlanService.test.ts` | Yes, `pg.Pool` | `DB_*`, defaults to `smartmeal` | Calls `runMigrations`; creates users and plans | Deletes plans then users; user deletion can fail on append-only cascade | High risk; can apply migrations to configured DB |
| `personalization.integration.test.ts` | Yes, `pg.Pool` | `SMARTMEAL_P2_TEST_DATABASE_URL`; requires loopback and path `/smartmeal_p2_test` | Calls `runMigrations`; creates five users and multiple fixtures | No record cleanup; expects isolated DB disposal | Guarded, but path/loopback do not prove the DB/container is disposable; safe only with operator-provided disposable fixture |
| `personalizationContracts.test.ts` | No | None | No | None | Safe unit test |
| `personalizationPostgres.test.ts` | Yes, `pg.Pool` | `SMARTMEAL_P1_TEST_DATABASE_URL`; loopback and `/smartmeal_p1_test` | Creates fixture schemas/tables and executes migration 012 within fixture schema | Resets search path and drops fixture schemas | Guarded schema test; requires a disposable test DB |
| `personalizationSchema.test.ts` | No | None | Reads migration files only | None | Safe static test; does not prove database behavior |
| `profile.test.ts` | No PostgreSQL pool found | None | No DB writes | None | Safe calculator/unit test |
| `profileRoutes.test.ts` | In-memory `MemoryProfilePool` | None | In-memory only | Fixture reset | Safe mocked route test |
| `recommendation.test.ts` | Yes, `pg.Pool` | Direct `DB_*` fallbacks, defaults to `smartmeal` | Creates users, profiles, foods, meals, inventory | Deletes child rows/profile, then users; append-only cascade can block deletion | High risk on shared DB; not migration-guarded |
| `recommendationEngine.test.ts` | No | None | No | None | Safe unit test |
| `shoppingComparison.test.ts` | No PostgreSQL pool found | None | No DB writes | None | Safe unit test |
| `shoppingInventoryMatcher.test.ts` | No PostgreSQL pool found | None | No DB writes | None | Safe unit test |
| `shoppingList.test.ts` | Yes, `pg.Pool` | Direct `DB_*` fallbacks, defaults to `smartmeal` | Creates user and shopping-list rows | Closes app/pool; does not delete fixtures | Unsafe on shared DB; persistent test data |
| `shoppingRequirements.test.ts` | No PostgreSQL pool found | None | No DB writes | None | Safe unit test |
| `smartShoppingList.test.ts` | Yes, `pg.Pool` | Direct `DB_*` fallbacks, defaults to `smartmeal` | Calls `runMigrations`; creates users/plans/list fixtures | Closes app/pool; does not clean users/fixtures | High risk; can apply migrations to configured DB |

The P1 PostgreSQL test's schema guard is stricter than the legacy tests but still cannot establish that a database named `smartmeal_p1_test` is ephemeral. The P2 guard similarly checks a dedicated name and loopback host, but not whether the server or database is disposable. No test should be run without explicitly setting those dedicated variables to a fresh disposable database.

## 7. Append-only teardown analysis

Migration 012 installs statement-level `BEFORE UPDATE OR DELETE OR TRUNCATE` append-only triggers on:

- `body_measurements`
- `nutrition_target_snapshots`
- `recommendation_feedback`
- `user_consents`

The trigger function unconditionally raises SQLSTATE `55000`. Deleting a user invokes cascading deletes for dependent tables including `body_measurements`; PostgreSQL fires the table-level statement trigger even when there are no measurement rows to delete. This explains the observed `body_measurements is append-only; DELETE is not allowed` failure when the meal-plan route test deletes users with no profile/measurement records. Snapshot, feedback, and consent user FKs also use `ON DELETE RESTRICT`, so accounts with those histories cannot be cascade-deleted by design.

This behavior is consistent with the P1 retention comments and must not be weakened to make teardown pass. There is no shared transaction rollback harness for the API integration tests; requests use their own pool-backed operations. The safest test lifecycle is a fresh disposable PostgreSQL database/container per migration/integration run, followed by destroying the whole disposable database/container outside the application schema. Do not rely on `DELETE FROM users` cleanup. For non-destructive local route tests, use mocks or an isolated schema/database.

## 8. P2 source review (read-only)

### Proven by tests

The P2 PostgreSQL integration test covers authentication-required routes, no-profile setup behavior, measurement creation/correction and cross-user rejection, profile/goal/snapshot transaction rollback, unchanged profile snapshot deduplication, historical before/after/same-day and legacy target resolution, preference/lifestyle validation, consent grant/withdrawal/idempotency, onboarding states, feedback ownership/lifecycle/concurrent idempotent retries, and recommendation context ownership. P1 PostgreSQL tests cover migration 012 catalog preflight, append-only behavior, correction/snapshot validation, and feedback lifecycle constraints.

Those tests ran against disposable databases in the previous P2 pass. This audit did not execute tests or source code.

### Code-review observations and risks

| Severity | Finding | Evidence / impact |
|---|---|---|
| High | Three existing DB test files run the general migration runner against default `smartmeal`. | `meal.test.ts`, `mealPlanService.test.ts`, and `smartShoppingList.test.ts` use `DB_NAME || 'smartmeal'` and call `runMigrations(pool)`. The ledger timestamp 14:28:34 and matching test-user creation at 14:28:38 strongly support this as the route by which migration 012 was applied, although the exact runner process is unknown. |
| High | Test teardown conflicts with production append-only protections. | `mealPlanRoutes.test.ts`, `meal.test.ts`, `mealPlanService.test.ts`, and `recommendation.test.ts` delete users or rely on cascading cleanup. Append-only triggers and RESTRICT FKs reject it. Several other DB tests leave test rows behind. |
| High | Recommendation logic contains a test-fixture-specific production filter. | `recommendationService.ts` excludes food names matching `^mp-(add|update|remove|cross)-\d+$` and comments that persisted test foods await repair. This can hide legitimate catalog foods and masks shared-database fixture contamination. |
| Medium | Goal lifecycle validation has a race with profile creation. | `PersonalizationService.setGoalStatus` checks `profileExists` before beginning the transaction / locking the user, then later locks user and goal and updates status without rechecking profile existence. A concurrent profile creation can make that earlier check stale and leave profile goal and active-goal state inconsistent. |
| Medium | P2/P1 test URL guards do not prove disposability. | Loopback plus a database-name path prevents accidental use of the current `smartmeal` name, but a persistent local DB with the test name would still pass and be migrated/modified. |
| Medium | DB-backed test files can race one another. | `tsx --test src/**/*.test.ts` can run separate files against the same DB; `runMigrations` has no advisory lock and multiple tests mutate seeded tables. |
| Medium | Recommendation generation has writes on a GET-like resource. | `RecommendationService.getRecommendations` inserts recommendation context rows before returning results. This supports feedback, but repeated page loads create durable contexts; retention/expiration is not defined. |
| Low | Onboarding completion is intentionally permissive while no required-section registry exists. | `requiredSections` is empty, so completion can be recorded with no sections or unresolved optional sections. This is consistent with the current unapproved taxonomy/required-section decision, but should remain documented until product approval defines required sections. |

Ownership is generally derived from the authenticated user ID; table operations scope user-owned records by that identity, and composite FKs protect measurement, snapshot, context, and feedback ownership. Profile create/update use a transaction and user/profile locks; the integration test proves a failed snapshot insert rolls back profile/goal state. Consent and feedback operations serialize on the user row and have unique idempotency constraints. Snapshot history is append-only, strictly ordered for successors, and selected by UTC calendar-day upper bound; the integration test covers same-day latest-effective selection. These findings are code review plus the stated test evidence, not new tests executed during this audit.

## 9. Recommended corrective actions

1. Make every database-backed test fail closed unless an explicit disposable DB URL is supplied; remove `smartmeal` defaults from tests. Verify resolved database name, host, and a test-only marker before any fixture write.
2. Run migration/integration tests serially against a newly created disposable database/container and destroy that database/container afterward. Keep `runMigrations` out of test paths that may select the configured database.
3. Remove user-row teardown that conflicts with append-only/RESTRICT policy; rely on database/container disposal, or use rollback-based test harnesses where all operations share one transaction.
4. Investigate and approve a safe disposition for fixture-like account rows. Do not delete or anonymize them until each row's ownership and provenance are approved. Current audit found one meal plan attached to ID 687 and no other dependent rows.
5. Repair the `setGoalStatus` race by rechecking profile state under the same user lock/transaction before changing a primary goal.
6. Remove the test-food name filter from recommendation production code after fixture isolation/contamination is handled; review any actual `mp-*` catalog rows separately.
7. Define an explicit retention policy for recommendation contexts and confirm whether context creation on recommendation retrieval is the approved lifecycle.
8. Treat migration 012 as already applied in `smartmeal`; do not rerun it. The actual objects match the migration source, so no database repair is indicated by this audit.

## 10. Actions requiring explicit approval

- Any update, deletion, anonymization, or archival of the 22 matching accounts or associated rows.
- Any change to production append-only triggers, FK retention behavior, or account deletion policy.
- Code changes to test database selection/teardown, the goal lifecycle race, or the recommendation fixture filter.
- Any migration or schema operation against the configured database.

## 11. Safety confirmation

- No migration SQL or migration runner was executed during this audit.
- No database object, migration ledger entry, or data row was modified by this audit. Database reads ran in read-only transactions and were rolled back.
- No test accounts were deleted or changed; no trigger was disabled.
- No existing source file was modified. This new report is the only file created by the audit.
- No existing work was discarded and no commit was made.
