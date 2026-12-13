# SmartMeal P3.2 Body Measurements — Implementation Report

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

## Status

**Implementation and physical Android acceptance: PASSED.** The database-free API/mobile checks passed. Physical Android acceptance is user-confirmed; PostgreSQL behavior remains unverified and is not included in the device acceptance result.

### Physical Android acceptance record

- **Result:** PASS
- **Environment:** Physical Android device
- **Confirmation:** User-reported successful physical test
- **Date recorded:** 2026-11-12

## Implementation by phase

- **Backend contracts:** measurement date filters now convert inclusive UTC dates to explicit UTC instants and query a half-open range. Base observation creation rejects `corrects_measurement_id`. Corrections lock the selected same-user row, check for a successor, and return `409 correction_conflict` for non-leaves. The existing unique index remains the concurrent-insert backstop; correcting a correction is supported when that record is a leaf.
- **Mobile API:** added typed list/create/correct methods using the existing authenticated requester. Request and response types are separate; response correction IDs are required and nullable. Create/correction payloads contain only measurement type, value, unit, and timestamp. Structured `ApiRequestError` status/code/details are retained.
- **History helpers:** added unit/type labels, formatting, whole-year age validation, UTC date/time serialization, observation-time latest selection, complete-history leaf detection, and relationship mapping.
- **Profile UI:** added Body Measurements inside Profile without changing navigation. It includes latest observations and correction status, type and UTC date filters, history in server order, add/correct forms, retry/error/empty states, and correction preservation messaging. It works independently of profile and targets. Unknown network outcomes refresh history before an explicit retry can be offered; failed refresh blocks resubmission until history can be checked.
- **Product decisions:** implemented the approved chain-leaf rule, observation-time latest rule, editable correction timestamp prefilled from the source, whole-year age input, UTC-day filters, and separation from profile/target state.

## Files changed

- `apps/api/package.json` — included the new database-free test in the existing unit test script. This tracked file was already modified before this work; its existing scripts were preserved.
- `apps/api/src/personalizationContracts.ts` — added the strict base-create parser.
- `apps/api/src/personalizationRoutes.ts` — uses the strict parser for root measurement creation.
- `apps/api/src/personalizationService.ts` — UTC instant query parameters and locked chain-leaf enforcement.
- `apps/api/src/measurementDateRange.ts`, `apps/api/src/measurementDateRange.test.ts` — UTC boundary construction and mock-service tests.
- `apps/mobile/src/ProfileScreens.tsx` — mounts the new section. This tracked file was already modified before this work; the existing P3.1 section and profile UI were retained.
- `apps/mobile/src/BodyMeasurementsSection.tsx` — Profile UI and request state handling.
- `apps/mobile/src/personalizationClientCore.ts`, `apps/mobile/src/personalizationClient.test.ts` — typed operations and focused tests.
- `apps/mobile/src/measurementPresentation.ts`, `apps/mobile/src/measurementSubmission.ts` — history/presentation and submission-reconciliation helpers.
- `docs/P3_2_BODY_MEASUREMENTS_IMPLEMENTATION_REPORT.md` — this report.

The existing `docs/P3_2_BODY_MEASUREMENTS_INTEGRATION_PLAN.md` was inspected and not overwritten. No migration or schema change was made.

## Verification

Commands run from the indicated workspace directories:

| Command | Result |
|---|---|
| `npm run type-check` in `apps/api` | Pass |
| `npm run type-check` in `apps/mobile` | Pass |
| `npm run test:unit` in `apps/api` | 122 passed, 0 failed; includes UTC boundaries, invalid/reversed ranges, strict base-create parsing, non-leaf 409, and leaf correction-of-correction mock-service cases |
| `npm run test` in `apps/mobile` | 115 passed, 0 failed; includes client payload/query tests, UTC serialization, latest-by-observation selection, leaf detection, duplicate-submit gate, and unknown-outcome reconciliation |
| `git diff --check` | Pass; Git emitted existing LF-to-CRLF working-copy warnings |

These tests do not execute PostgreSQL. Mocked transaction tests verify service branching and bound parameters only; they do not prove database locking, isolation, trigger, index, or timezone behavior. At the time of implementation verification, no PostgreSQL tests, migrations, migration runner, database connection, or physical Android test was run. The subsequent physical Android pass is user-confirmed in the acceptance record above. The configured `smartmeal` database was not accessed.

## PostgreSQL verification still required

After the P2 database restriction is lifted, use only the explicitly guarded disposable test database to verify:

1. UTC boundary query results while the PostgreSQL session timezone is not UTC.
2. Two concurrent corrections of the same leaf result in exactly one child and one `409 correction_conflict`.
3. Existing append-only, same-owner/type, and unique-index protections remain effective.
4. A correction-of-a-correction succeeds only when the selected correction is the current leaf.

No schema change appears necessary for this implementation. No claim of database integration acceptance is made.

## Known limitations

- The backend has no idempotency key for measurement creation or correction. If a request outcome is uncertain and refreshed history contains no match, the UI requires explicit user review before retry but cannot rule out delayed visibility or identical duplicate observations.
- The current list API has no pagination. The UI loads complete history to establish chain leaves; large histories may become expensive.
- Runtime SQL/locking behavior still requires PostgreSQL verification. The physical Android acceptance result is recorded above; this report has no device logs or detailed per-step results.

## Manual Android acceptance (completed; overall result PASS)

The steps below describe the acceptance scope. The user confirmed the physical Android test passed; no detailed per-step results or device logs were provided.

1. Sign in with a non-production test account and open Profile. Verify existing P3.1 profile and goal/target sections remain intact; repeat with an account that has no profile.
2. Confirm empty and populated measurement states, all three latest values, and that latest is chosen by observation time while correction status is shown separately.
3. Add age, height, and weight in each supported unit. Check whole-year age validation, date/time UTC validation, invalid dates, future values, range errors, and server messages.
4. Filter by type and inclusive UTC date range; confirm server ordering is preserved.
5. Correct a leaf. Verify original value/date/time are prefilled, editable, and the original row remains visible. Verify a source with a successor has no Correct action.
6. Correct a correction leaf and verify its chain relationship. Test a conflict response and confirm history refreshes.
7. Simulate a lost/unknown response: confirm history refreshes first, no automatic retry occurs, and a retry option appears only after history was checked.
8. Confirm measurement operations do not alter profile fields, current targets, or target history. Check keyboard behavior, small screens, accessibility labels, and existing tabs/swipes.

## Git status comparison

- **Initial:** 36 modified tracked paths and 107 untracked entries. Existing Stage 0–8, P0–P3.1, migration, UI, and other work was present and preserved.
- **Final:** 36 modified tracked paths and 113 untracked entries. The six additional untracked entries are the five new source/test files listed above plus this report. No existing path was removed, no commit was made, and no destructive Git operation was run.
