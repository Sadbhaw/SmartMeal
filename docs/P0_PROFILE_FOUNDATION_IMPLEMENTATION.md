# SmartMeal — P0 Profile Foundation Implementation Report

**Scope:** Phase 0 baseline verification and P0 Profile Edit/partial-update correction only. No personalization domains, new migrations, dependency changes, or unrelated feature changes were implemented. No commit was created.

## 1. Baseline repository findings

### Git status before this work

The initial `git status --short` showed **25 tracked modified files** and **57 untracked entries**. These were pre-existing and preserved.

Tracked modifications already present:

```text
apps/api/src/foodService.ts
apps/api/src/grocery.test.ts
apps/api/src/groceryRoutes.ts
apps/api/src/groceryService.ts
apps/api/src/index.ts
apps/api/src/meal.test.ts
apps/api/src/shoppingList.test.ts
apps/api/src/shoppingListRoutes.ts
apps/api/src/shoppingListService.ts
apps/mobile/app.json
apps/mobile/package.json
apps/mobile/src/App.tsx
apps/mobile/src/AuthScreens.tsx
apps/mobile/src/FoodScreens.tsx
apps/mobile/src/InventoryScreen.tsx
apps/mobile/src/MealScreens.tsx
apps/mobile/src/ProfileScreens.tsx
apps/mobile/src/ShoppingListScreen.tsx
apps/mobile/src/foodClient.ts
apps/mobile/src/groceryClient.test.ts
apps/mobile/src/groceryClient.ts
apps/mobile/src/shoppingListClient.ts
docs/DEVELOPMENT_ROADMAP.md
package-lock.json
package.json
```

The pre-existing untracked entries included migrations `006`–`010`; Stage 7/8 API and mobile modules/tests; `apps/mobile/assets/`; the P0 audit and P1 decision report; and `gdc.txt`, `tc.txt`, `test.txt`. No such file was removed or overwritten. `App.tsx` and `ProfileScreens.tsx` already contained substantial uncommitted navigation/Profile UI work; this task changed only the profile-form callback/data flow within them.

### Packages, migrations, runner, database

- Root npm workspaces are `apps/*` and `packages/*`; root `type-check` runs API then mobile. API and mobile each use TypeScript `tsc --noEmit`; tests use the existing Node test runner through `tsx`.
- Migrations `001`–`005` are tracked. `006`–`010` exist in the working tree as untracked files. No migration was created or applied.
- `apps/api/db/migrate.ts` creates a `migrations` table, reads sorted `.sql` filenames, checks each filename in the ledger, and applies SQL for missing entries. This implementation was inspected; the API was not started.
- **Database accessibility:** the configured local `localhost:5432` database `smartmeal` was reachable. A `BEGIN READ ONLY` transaction verified the ledger records exactly migrations `001`–`010`. The expected application tables (`users`, `refresh_tokens`, `user_profiles`, food, meals, plans, inventory, shopping and `migrations`) were present. `user_profiles` columns and nullability matched migration `002`.
- **Schema comparison limit:** table inventory, ledger filenames, and `user_profiles` were checked. This was not a column/constraint-by-column structural comparison of every table against every SQL file. No production database was accessed or changed.
- The fact that `006`–`010` are untracked in Git does not mean unapplied: the local database ledger records them as applied. No broader deployment claim is made.

### Checks before edits

| Command | Baseline result |
|---|---|
| `npm run type-check` | Passed: API and mobile TypeScript checks |
| `npx tsx --test src/profile.test.ts` from `apps/api` | Passed: 11 profile/calculator tests |
| `npm test --workspace=@smartmeal/mobile` | Passed: 51 tests |

The full API integration suite was not run before or after changes. It connects to the configured `smartmeal` database, creates fixture records, and `smartShoppingList.test.ts` invokes `runMigrations()`. To avoid test writes to the configured database and to ensure this phase did not apply migrations, API regression coverage added here uses an in-memory fake pool. No migration runner was invoked during verification.

## 2. Root cause and correction

### Verified root cause

- `apps/mobile/src/App.tsx`: Edit sets `isEditing` and renders `ProfileFormScreen`, but previously did not pass the loaded profile. After save, the profile state callback was named/used as creation.
- `apps/mobile/src/ProfileScreens.tsx`: the form always started with defaults and always called `profileClient.createProfile()`.
- `apps/mobile/src/profileClient.ts`: `updateProfile()` already existed, but was not used by the form.
- `apps/api/src/profileRoutes.ts`: `PUT /api/profile` passed an incomplete request to `validateProfile()`, which requires all six profile fields.
- `apps/api/src/profileService.ts`: update merged values using `||`, then recalculated and updated without a transaction or validating the complete merged profile.
- `apps/api/src/nutrition.ts`: numeric validation relied on comparisons/coercion and did not explicitly require finite JS numbers.

### Implemented behavior

- Create mode retains its existing fields/defaults and `POST` behavior. Duplicate create returns the existing 409 response, including the database unique-conflict race case.
- Edit mode receives the loaded `ProfileData`, prepopulates all six editable fields, and calls the existing `PUT` client method. Successful response replaces `profileData` in `App.tsx`, so dependent screens receive refreshed target values; the app returns to the tab shell.
- A failed save leaves local form state untouched, displays inline error text and an alert, and does not invoke the success/navigation callback.
- `PUT` now accepts only the six editable profile fields. Omitted fields retain stored values; empty updates, null/wrong types, and unknown fields are rejected. Client-supplied `user_id` and calculated target fields are rejected with HTTP 400.
- The service uses the authenticated user ID, starts a transaction, selects that user’s profile `FOR UPDATE`, merges submitted permitted fields, validates the complete merged profile, recalculates targets with the existing calculator, updates the profile, and commits. Missing profile returns 404; invalid merged profile returns 400; failures roll back.
- Numeric inputs must be finite numbers. Existing gender/activity/goal allowlists and range limits remain in force.
- Existing Mifflin–St Jeor branches, activity multipliers, calorie adjustments and macro calculations are unchanged. A regression test confirms `other` continues to use the existing female branch.

## 3. Files changed for this task

| File | Reason |
|---|---|
| `apps/api/src/profileRoutes.ts` | Runtime field allowlist/type checks; create duplicate conflict mapping; partial update dispatch and validation errors. |
| `apps/api/src/profileService.ts` | Transactional row lock, merge, full validation and server-side target recalculation. |
| `apps/api/src/nutrition.ts` | Explicit finite-number checks; formula behavior unchanged. |
| `apps/api/src/profile.test.ts` | Regression that `other` remains on its existing BMR branch. |
| `apps/api/src/profileRoutes.test.ts` | Isolated API regression tests for create, duplicate, full/partial update, missing/invalid profile, server-owned target fields and user isolation. |
| `apps/mobile/src/ProfileScreens.tsx` | Prefill edit form; mode-specific submit/title; only report save on success. |
| `apps/mobile/src/App.tsx` | Pass existing profile into edit form and update app profile state/navigation after save. |
| `apps/mobile/src/profileFormModel.ts` | Pure form mapping and create/update dispatch for predictable behavior and tests. |
| `apps/mobile/src/profileFormModel.test.ts` | Prefill, create/edit dispatch, refreshed-state callback and failed-save input preservation tests. |
| `docs/P0_PROFILE_FOUNDATION_IMPLEMENTATION.md` | Requested implementation and verification report. |

No API redesign was needed: existing `PUT /api/profile` and `profileClient.updateProfile()` were retained. The `PUT` contract now has documented-in-code partial semantics; omitted fields mean unchanged and `null` is invalid.

## 4. Tests added

### Backend

`apps/api/src/profileRoutes.test.ts` exercises the actual Fastify routes and `ProfileService` through an in-memory `Pool` substitute, without database access:

- Create and computed targets; duplicate 409.
- Complete and partial updates; merged values and recalculated targets.
- Missing profile 404 and invalid merged value 400 with no write.
- Target and owner-ID payload rejection.
- User A’s token cannot update User B’s profile.
- Transaction commit/rollback path assertions.

`apps/api/src/profile.test.ts` adds explicit preservation coverage for the `other` calculation branch.

### Mobile

`apps/mobile/src/profileFormModel.test.ts` covers existing-value prefill, create defaults, create/update dispatch, propagating returned targets only after successful save, and preserving unsaved values/no success callback on failure. The screen’s callback in `App.tsx` updates profile state and returns to tabs.

**Limitation:** the repository has no React Native component-rendering test dependency, and none was added. Mobile tests exercise the pure form orchestration used by the screen, not a mounted native component or physical navigation UI.

## 5. Verification after changes

| Exact command | Result |
|---|---|
| `npm run type-check` | Passed: API and mobile `tsc --noEmit` |
| `npx tsx --test src/profile.test.ts src/profileRoutes.test.ts` (from `apps/api`) | Passed: 20 tests, 0 failures |
| `npm test --workspace=@smartmeal/mobile` | Passed: 56 tests, 0 failures |
| `git diff --check` | Passed; Git emitted only existing LF-to-CRLF working-copy notices. |
| Read-only PostgreSQL ledger/schema queries | Connected; migrations 001–010 recorded, expected table inventory present, profile columns match migration 002. No writes performed. |

Full API integration tests were intentionally not run because they create persistent test fixtures against the configured database, and one suite calls the migration runner. Physical Android testing was not available. No API was started and no migration was applied.

## 6. Git status after changes and preservation

At report creation, Git status contains **29 tracked modified files** and **61 untracked entries**. The original 25 tracked modifications and 57 untracked entries remain. The additional four tracked modified paths are `apps/api/src/nutrition.ts`, `apps/api/src/profile.test.ts`, `apps/api/src/profileRoutes.ts`, and `apps/api/src/profileService.ts`. The untracked additions from this work are `apps/api/src/profileRoutes.test.ts`, `apps/mobile/src/profileFormModel.ts`, `apps/mobile/src/profileFormModel.test.ts`, and this report. Existing modified `App.tsx` and `ProfileScreens.tsx` remain modified; they were already dirty before this task.

No migration, package manifest, lockfile, configuration, Stage 8 module, or unrelated feature was changed by this task. No file was reset, cleaned, stashed, deleted, or committed. The count includes all previously existing untracked migration, feature, test, attachment-derived report, and scratch entries; their contents were preserved.

## 7. Remaining limitations

- No physical Android test of keyboard behavior, dropdowns, actual navigation, or narrow viewport was performed.
- The entire API integration suite was not run against the configured database to avoid its fixture writes and migration-runner invocation. Targeted profile route tests used a fake pool instead.
- Database verification covered the real local ledger, expected table inventory and profile columns, not an exhaustive comparison of all database constraints/columns or any remote environment.
- Existing profile calculation behavior, including `gender="other"` following the female branch, is intentionally unchanged.

**Phase result:** profile create remains supported; edit now preloads and updates the existing record; partial updates merge and validate correctly; calculated targets remain server-authoritative; JWT ownership is enforced. No subsequent personalization phase was started.
