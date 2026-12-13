# P3.1 Goals and Nutrition Targets Integration Report

**Status: P3.1 implementation and physical Android acceptance PASSED.**

### Physical Android acceptance record

- **Result:** PASS
- **Environment:** Physical Android device
- **Confirmation:** User-reported successful physical test
- **Date recorded:** 2026-11-12

P2 remains **P2 IMPLEMENTED — STABILIZATION PARTIALLY COMPLETE**. PostgreSQL integration verification is still blocked. This report does not claim P2 or PostgreSQL acceptance.

## Implemented behavior

- Added one authenticated fetch transport backed by the existing Expo SecureStore keys (`access_token`, `refresh_token`) and `/api/auth/refresh`. Axios and the P3.1 clients share its refresh flight. A request can be retried once after a 401; refresh failure clears both tokens and notifies the existing AuthContext to end the session. Error parsing retains status, `code`, message/error text, and validation details.
- Added typed clients for goals, current targets, target history, and profile CRUD. They use the existing authenticated profile routes and never send owner IDs or calculated target values. The client validates goal codes, response availability, target data, timestamps, and inclusive UTC date query values.
- Integrated a Profile goal and target section. It displays the active primary goal, the three supported goal choices and descriptions, current target availability, server values/provenance/effective time, and recent target history. A successful change refetches profile, goals, current target, and history before reporting refreshed state. Goal assignment remains available when the profile endpoint returns 404.
- Removed profile creation as an app-shell prerequisite. The authenticated shell starts on Home while profile loading proceeds. A missing profile does not fabricate profile fields or target values; Profile provides the setup route and Plan receives `null` nutrition targets until a profile exists.
- Added `target_status` and nullable `target_snapshot_id` to the mobile daily summary contract. Home and Meals use only the selected date's summary. Missing/mismatched/unavailable date targets stay unavailable, and consumed values continue to display. Legacy values are labeled unverified.
- Preserved recommendation `context_id` in the mobile response type and recommendation filtering. Setup-required and unverified-target recommendation errors now direct users to Profile. No feedback workflow was added.
- Kept the existing bottom tabs, tab order, swipe behavior, and existing screens. The Profile entry is an addition inside the existing destination.

## Routes used

- `GET /api/profile`
- `POST /api/profile`
- `PUT /api/profile`
- `GET /api/profile/goals`
- `POST /api/profile/goals`
- `PATCH /api/profile/goals/:id/status`
- `POST /api/profile/goals/:id/make-primary`
- `GET /api/profile/targets/current`
- `GET /api/profile/targets/history?from=&to=`
- Existing `GET /api/meals/summary?date=` for date-specific target display
- Existing `GET /api/recommendations?date=` for recommendation setup-required errors

No backend route or schema was added or changed.

## Files created or changed for P3.1

- `apps/mobile/src/authenticatedRequest.ts` and `apps/mobile/src/authenticatedRequest.test.ts` — shared authenticated fetch, refresh/retry, error mapping, and transport tests.
- `apps/mobile/src/authClient.ts`, `apps/mobile/src/AuthContext.tsx` — reuse the existing token store and connect refresh failure to the current authenticated session lifecycle.
- `apps/mobile/src/profileClient.ts`, `apps/mobile/src/profileClientCore.ts`, and `apps/mobile/src/profileClient.test.ts` — ownerless profile request types and optional-profile 404 behavior. The core module permits database-free tests without loading Expo native modules.
- `apps/mobile/src/personalizationClient.ts`, `apps/mobile/src/personalizationClientCore.ts`, and `apps/mobile/src/personalizationClient.test.ts` — typed route client and runtime response/date validation.
- `apps/mobile/src/goalManagement.ts`, `apps/mobile/src/goalManagement.test.ts`, and `apps/mobile/src/GoalTargetsSection.tsx` — mutation/refetch flow and Profile UI.
- `apps/mobile/src/dailyTargetPresentation.ts` and `apps/mobile/src/dailyTargetPresentation.test.ts` — selected-date target presentation and no-fallback tests.
- `apps/mobile/src/App.tsx`, `apps/mobile/src/ProfileScreens.tsx`, `apps/mobile/src/HomeScreen.tsx` — optional profile access, Profile integration, and removal of current-profile target fallback.
- `apps/mobile/src/mealClient.ts`, `apps/mobile/src/MealScreens.tsx` — date summary fields, shared authenticated summary request, status labels, and target refresh after profile/goal updates.
- `apps/mobile/src/recommendationClient.ts`, `apps/mobile/src/recommendationClient.test.ts`, `apps/mobile/src/RecommendationScreens.tsx` — preserve recommendation context IDs, retain API error codes, and display Profile actions for target setup states.
- `docs/P3_1_GOALS_AND_NUTRITION_TARGETS_REPORT.md` — this implementation and acceptance report.

The repository already contained extensive Stage 0–8, P0–P2, and UI/UX modifications and untracked files before this P3.1 work. Those files remain in place. `HomeScreen.tsx`, `RecommendationScreens.tsx`, and several other files in the list above were already untracked at the initial snapshot; their pre-existing work was preserved.

## Verification results

| Check | Result | Exact command / result |
|---|---|---|
| API TypeScript | **PASS** | `npm run type-check --workspace=@smartmeal/api` — exit 0 |
| Mobile TypeScript | **PASS** | `npm run type-check --workspace=@smartmeal/mobile` — exit 0 |
| Full database-free mobile tests | **PASS** | `npm test --workspace=@smartmeal/mobile` — 108 tests, 108 passed, 0 failed, 0 skipped |
| API database-free unit tests | **PASS** | `npm run test:unit --workspace=@smartmeal/api` — 115 tests, 115 passed, 0 failed, 0 skipped. Includes static migration-contract checks only; no migration SQL was executed. |
| Whitespace check | **PASS** | `git diff --check` — exit 0 |
| PostgreSQL-backed API tests | **NOT RUN** | No database was accessed. The configured application database was not used. P2's disposable PostgreSQL acceptance remains blocked; migration 011/012 were not executed. |
| Physical Android acceptance | **PASS** | User-reported successful test on a physical Android device; recorded above. |

### Coverage evidence and limits

- Transport tests cover a normal authenticated call, one 401 refresh and retry, rotated-token persistence, request body/header preservation, concurrent 401 single-flight, one retry maximum, failed refresh cleanup/logout notification, network failure, and both `message` and recommendation-style `error` envelopes.
- Client tests cover approved goal parsing and assignment payload, setup/available/legacy target states, target history query validation, date/timestamp rejection, profile present/404/network/authentication behavior, and absence of ownership/calculated values in requests.
- Date-presentation tests cover verified and legacy targets, unavailable targets, preserving `target_snapshot_id`, selected-date changes, same-day server-selected snapshot pass-through, historical summary immunity to changed current profile values, no current-profile fallback, and preservation of consumed totals.
- The same-day effective-time choice itself remains a backend/database behavior. These mobile tests verify that the selected server summary is presented; they do not prove PostgreSQL snapshot ordering. PostgreSQL and migration tests were intentionally not run.
- App-shell routing for the no-profile case is implemented and source-reviewed. There is no React Native component-render test harness in this workspace. Physical Android acceptance is user-confirmed as passed; no device logs or per-step results are recorded here.
- Goal mutation tests verify the submit-then-refetch orchestration and conflict behavior. They are database-free client/service-boundary tests, not backend service tests.

## Manual Android acceptance checklist (completed; overall result PASS)

The checklist below describes the acceptance scope. The user confirmed the physical Android test passed; no detailed per-step results or device logs were provided.

Use a non-production Android build and test accounts in an environment approved for mobile acceptance. Do not point this checklist at the configured application database.

1. Open Profile as an existing user and verify the server's current primary goal and Active status.
2. Change among Weight loss, Maintenance, and Muscle gain; verify the control shows the returned server state.
3. Confirm Profile reloads profile, goals, current target, and history after a goal change; no target is invented while loading or on conflict.
4. Sign in with an authenticated account with no profile; verify Home and all five existing tabs remain usable.
5. Open Profile without a profile; assign a primary goal, verify `setup_required`, then use Complete nutrition setup.
6. Verify a legacy target is prominently labeled unverified and has a Profile review action.
7. Open a historical date with a verified snapshot and confirm the date summary's target is shown.
8. Open a historical date without a snapshot and confirm no current Profile target appears.
9. Change diary dates rapidly and confirm target status/snapshot updates match the selected date.
10. Expire the access token and verify a Profile or personalization request refreshes it once; verify refresh failure returns the user to login.
11. Disable network access; verify Home remains navigable and Profile/target requests show retryable errors.
12. Verify existing Home, Meals, Plan, Groceries, Profile navigation, tab swipes, and Android Back behavior.

## Known limitations and acceptance

- **P3.1 implementation status:** implementation, requested automated checks, and physical Android acceptance are complete. Physical acceptance is recorded as a user-confirmed pass above; Codex did not independently run the device test.
- **P2 status:** PostgreSQL integration and migration verification remain blocked as stated in the P2 acceptance report. No PostgreSQL-backed verification is claimed here.
- No live application database, migration runner, or migration SQL was used. Migrations 011 and 012 remain unapplied by this work.
- Historical target effective-time selection is supplied by the existing backend daily summary. Proving same-day ordering requires the approved disposable PostgreSQL procedure, which was not run.
- The profile endpoint's non-404 network/authentication failures are surfaced in Profile while the authenticated tabs remain accessible. The app does not assume that a missing profile means an expired session.
- The P3.4 onboarding workflow, P3.2 measurements, and P3.5 recommendation feedback remain out of scope. Recommendation context IDs are retained for later work; no feedback controls were added.
- The existing recommendation endpoint and most unrelated feature clients retain their prior transport implementation. The summary request and P3.1 clients use the shared transport; broader client migration was not undertaken.

## Git status and preservation

- **Initial status:** inspected before editing with `git status --short`. It already contained 33 modified tracked paths and 93 untracked entries spanning Stage 0–8 work, migrations 006–012, P0–P2 docs/code, and the existing mobile UI. No existing changes were removed or reset.
- **Final status:** 36 modified tracked paths and 106 untracked entries after adding this report. This includes the initial work, three additionally modified tracked client/context files, and P3.1 files listed above. All initial migration files and unrelated untracked files remain present.
- No commit was created. No reset, clean, stash, discard, or overwrite operation was used.
- No database operation or migration was performed. No P3.2 work began.
