# SmartMeal — P0 Personalization Architecture Audit

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

**Audit type:** read-only investigation and proposed architecture. No application, database, API, dependency, configuration, or test files were changed for this audit. Based on the working tree inspected 6 November 2026. Migrations 006–010 and many feature files are untracked in this worktree; their presence here does not establish that they are committed or deployed.

## 1. Executive summary

SmartMeal already has a useful deterministic base: accounts, a one-row-per-user profile with current nutrition targets, dated meal history, daily summaries, deterministic recommendations, dated plans, user-owned inventory, and generated shopping-list snapshots. Auth uses JWT access tokens and rotated, hashed refresh tokens. Existing data flows are generally scoped using the authenticated user ID.

The approved product direction is not yet represented in the data model. There is one mutually exclusive goal and no preference, allergy/restriction, lifestyle, recommendation-feedback, consent, or onboarding-progress data. Body metrics and target values are overwritten in place; calculation inputs/version and historical targets are not recorded. Registration is account-only, then the app requires a complete profile rather than offering progressive setup.

**P0 existing-flow defect:** “Edit Profile” renders a form that only calls `POST /api/profile`; the app does not prefill existing values or call the existing client `updateProfile` method. The API returns 409 for create on an existing profile. Further, `PUT /api/profile` is typed as partial but validates every field as required. The apparent edit flow cannot save an existing profile, and partial updates fail validation. Fix and cover this before relying on profile editing during onboarding.

Recommended direction: additive, deterministic domain records and a server-side per-user Nutrition Context assembler. Retain existing account/profile/meal data. Introduce dated body observations and immutable target snapshots, one active primary goal plus optional ranked secondary goals, separate soft preferences and hard restrictions, purpose-specific consent, resumable setup, and explicit feedback. Keep the current calculator as-is until separately reviewed; do not invent formulas. Keep AI deferred.

## 2. Scope, evidence, preservation

Inspected migrations `001`–`010`, backend auth/profile/nutrition/meal/food/grocery/shopping/meal-plan/recommendation routes and services, mobile auth/profile/meal/recommendation/plan clients and screens, app state flow, and repository status. This is a static source audit: no live database, deployed migration ledger, or running endpoints were inspected. “Implemented” means present in this worktree, not verified in production.

The repository already had extensive modified and untracked work in API, mobile, roadmap, package files, and migrations 006–010. No prior work was reset, rewritten, or removed. This report is the only intended new file.

## 3. Existing architecture inventory

| Area | Verified current implementation | Principal files |
|---|---|---|
| Runtime | Expo / React Native / TypeScript; Fastify / TypeScript; PostgreSQL via `pg`; SQL migrations at API startup | `apps/mobile/app.json`; `apps/api/src/index.ts`; `apps/api/db/migrate.ts` |
| Auth | Argon2id password hash; JWT access; random refresh token stored as SHA-256 hash, rotation/reuse family revocation; SecureStore and 401 refresh on mobile | `apps/api/src/auth.ts`, `authService.ts`, `authRoutes.ts`, `middleware.ts`; `apps/mobile/src/authClient.ts`, `AuthContext.tsx` |
| Profile/targets | Current age, gender, height, weight, activity and one goal; persisted BMR, maintenance, calorie and macro targets | migration `002_create_user_profiles.sql`; `profileRoutes.ts`, `profileService.ts`, `nutrition.ts`; mobile `ProfileScreens.tsx`, `profileClient.ts` |
| Food | Shared catalog and categories with per-serving nutrients; public catalog reads | migration `003_create_food_database.sql`; `foodRoutes.ts`, `foodService.ts`, `foodData.ts` |
| Meal history | User-owned dated meal entries with nutrient snapshots; daily aggregate and remaining-vs-current-target summary | migration `004_create_meal_tracking.sql`; `mealRoutes.ts`, `mealService.ts`; mobile `MealScreens.tsx`, `mealClient.ts` |
| Recommendations | Pure deterministic ranking using current profile targets, same-day consumed totals, catalog foods, and a linked-inventory bonus; no AI | `recommendationEngine.ts`, `recommendationService.ts`, `recommendationRoutes.ts`; mobile `RecommendationScreens.tsx`, `recommendationClient.ts` |
| Meal planning | Unique plan per user/date; planned items and computed totals | migrations `006`, `007`, `008`; `mealPlanService.ts`, `mealPlanNutrition.ts`, `mealPlanRoutes.ts`; mobile `MealPlanScreen.tsx`, `mealPlanClient.ts` |
| Groceries/shopping | User inventory; manual and plan-derived shopping lists; generation history, inventory comparison and purchase-to-inventory flow | migrations `005`, `009`, `010`; `groceryRoutes.ts`, `groceryService.ts`, `shoppingListRoutes.ts`, `shoppingListService.ts`, `smartShoppingListService.ts`; mobile inventory/shopping screens and clients |

## 4. Existing database schema map

| Migration/entity | Current schema and ownership | Reuse classification |
|---|---|---|
| `001` `users` | ID, unique email, password hash, timestamps | Reusable identity root; no display name, locale/timezone, account lifecycle, export/deletion workflow or consent. |
| `001` `refresh_tokens` | User FK cascades; hashed token, family, issued/expiry/revocation/replacement | Reusable authentication state, not a consent store. |
| `002` `user_profiles` | User PK/FK cascade; required age, gender (`male/female/other`), height, weight, activity, single goal (`weight_loss/maintenance/muscle_gain`), current calculated targets, timestamps | Partially reusable. Do not overload with histories, preferences or consent. |
| `003` `food_categories`, `foods` | Shared catalog; serving size/unit, calories/macros, optional fiber; `008` adds nonblank/name/unit and fiber checks and servings precision | Reusable catalog. No ingredients, allergens, dietary tags, user prefs, provenance/version, or unknown-safety state. |
| `004` `meal_types`, `meal_entries` | Entry user FK cascades; food FK restricts; quantity/date/time and copied nutrition values; future-date trigger | Reusable intake history. Nutrients are snapshots, but source food version is not identified. |
| `006`–`008` `meal_plans`, `meal_plan_items` | Plan user FK cascades and unique `(user_id,plan_date)`; item references plan and food; category/servings/timestamps | Reusable planning context. Child ownership depends on service scope through owned plan; child FK has no user component. Totals are derived. |
| `005`, `009`, `010` `grocery_items` | User FK cascades; optional catalog food set-null; quantity, unit, expiry, notes | Reusable availability signal. Unit matching and linked-food validation are service rules. |
| `005`, `009`, `010` shopping tables | User-owned manual/list rows; generation history; composite generation/user and purchase-item/user FKs; purchase may link inventory | Reusable intent, snapshot and purchase history; strongest same-user relational constraints in schema. |
| Goals/history/preferences/restrictions/lifestyle/feedback/consent/onboarding | No such tables found in `001`–`010` | Missing; require additive implementation. |

Account-owned rows generally cascade on user deletion at the database level, but no account deletion endpoint/workflow exists. Shopping generations/purchases use composite same-user FKs. Meal-plan children rely on service queries for user scoping.

## 5. Existing API inventory

Success responses are generally `{status:"success",data:...}`; recommendations use `{success:true,data:{date,remaining,recommendations}}`. Validation is mostly hand-written despite TypeScript interfaces; consistency varies.

| Route family | Existing endpoints/contracts | Auth, validation and ownership facts |
|---|---|---|
| Auth | `POST /api/auth/register` `{email,password}`; `POST /login`; `POST /refresh` `{refresh_token}`; `GET /me` → ID/email; `POST /logout` optional refresh token | Register/login/refresh public; me/logout protected. Password min 8; basic `@` email check. Middleware verifies access-token signature/type/expiry. Logout revokes refresh family if token resolves; mobile clears tokens regardless. |
| Profile | `POST /api/profile` full profile; `GET /api/profile`; `PUT /api/profile` typed partial | Protected, owner from JWT. Create 409 if profile exists; GET 404 if absent. `validateProfile` requires all fields, so partial PUT fails. |
| Food | `GET /api/foods/categories`; `GET /api/foods?q=&category=&limit=&offset=`; `GET /api/foods/:id`; `GET /api/foods/category/:categoryId` | Public. Pagination capped at 100; query validation/range consistency is partial. |
| Meals | `GET /api/meals/types`; `POST /api/meals`; `GET /api/meals?date=`; `GET /api/meals/summary?date=`; `GET/PUT/DELETE /api/meals/:id` | Protected; JWT owner used in read/update/delete. Manual required/positive quantity checks; service computes nutrient snapshots from catalog and rejects future dates. Date/numeric checks vary. |
| Meal plan | `GET /api/meal-plan/:date`; `POST /:date/items` `{food_id,meal_type,servings}`; `PUT/DELETE /:date/items/:itemId` | Protected; real calendar date, allowed categories, positive serving up to four decimals. Service scopes child changes through owned plan. Returns plan/items/totals. |
| Recommendations | `GET /api/recommendations?date=YYYY-MM-DD` | Protected; real date validation; 404 without profile. Service uses profile targets, meal summary, paginated full catalog and user inventory. |
| Inventory | `GET/POST /api/grocery/inventory`; `GET/PUT/DELETE /:id` | Protected and user-scoped; validates name/unit, finite nonnegative amount, date and linked food/unit compatibility. |
| Shopping | `GET/POST /api/shopping-list`; `PUT/DELETE /:id`; `POST /preview`; `POST /generations`; `GET /generations[/:generationId]`; `POST /:id/purchase` | Protected and user-scoped. Date validation rejects invalid calendar dates; unresolved linked inventory can block generation with 409; purchase workflow updates inventory transactionally. |
| Health | `GET /health`, `/health/ready` | Public operational checks. |

### Calculation source and context assembly

`apps/api/src/nutrition.ts` is the current calculator: Mifflin–St Jeor BMR, fixed activity multipliers, fixed ±300 kcal goal adjustment, protein 1.6/1.8 g/kg, fat at 25% calories and carbs as remainder. `gender="other"` currently uses the same −161 branch as female. `ProfileService` computes and overwrites current targets; there is no calculator version, input snapshot or target history. This report proposes no formula change.

`RecommendationService.getRecommendations` is the natural first context assembly point: it already composes profile, meal, food and grocery services. A future `UserNutritionContextService(userId,date)` can add latest measurement, active goals, target snapshot, restrictions/preferences and completion flags. Keep user ID server-derived; pass normalized context into the existing pure engine.

## 6. Existing mobile screen/client map

| Flow/screen | Current behavior and data path |
|---|---|
| Register/login | Email/password only; no profile questions, consent or setup progress. `AuthScreens.tsx` → `AuthContext.tsx` → `authClient.ts`. |
| Authenticated bootstrap | `App.tsx` calls `profileClient.getProfile`; 404 displays profile form; success enters tab shell. |
| Profile create/edit | Form requires age/gender/height/weight/activity/one goal. It initializes defaults; submit always calls `profileClient.createProfile`. App edit handler only sets edit state. It does not prefill values or call existing `updateProfile`. |
| Home / nutrition | Profile target props flow through `App.tsx` into Home and Plan. `HomeScreen.tsx`, `MealPlanScreen.tsx`. |
| Meals | Dated tracking/summary through `MealScreens.tsx` → `mealClient.ts`. |
| Recommendations | Displays results/rationale and supports add-to-plan; no feedback controls. `RecommendationScreens.tsx` → `recommendationClient.ts`. |
| Plan/groceries | `MealPlanScreen.tsx` → `mealPlanClient.ts`; inventory and shopping screens → grocery/shopping clients. |
| State | Auth context + SecureStore; profile, tabs, and handoffs held in `App.tsx` component state. No durable profile completion/onboarding state. |

## 7. Personalization domain gap matrix

| Domain | Existing/reusable | Missing; backend/mobile work, dependencies and risks |
|---|---|---|
| Identity | Account email, JWT root, current-user API | Optional display name/locale/timezone only if needed. Avoid mandatory fields. Progressive settings and localization decision. |
| Body metrics/history | Current snapshot in profile | Add effective-dated observations and correction/supersession semantics. Mobile needs history/edit. Sensitive data requires access/export/delete/retention plan. Decide age vs DOB; minimize. |
| Primary/secondary goals | One goal field and three codes | Add assignments, primary/order, status and lifecycle; migrate current goal as primary. Mobile needs selection/reorder. Taxonomy/conflict behavior requires domain approval. |
| Targets/history | Persisted current targets and one calculator | Immutable target snapshots with inputs/version/source/effective time. Mobile history/explanation optional. Decide historical comparison semantics; no formula invention. |
| Preferences | Linked grocery inventory gives a soft recommendation bonus | Missing liked/disliked foods/categories, cuisines/diet pattern. Add explicit, separate soft signals; UI is optional. Avoid noisy overfitting. |
| Allergies/restrictions | None in profile or catalog | Add user restriction records and catalog ingredient/allergen metadata with source/certainty/unknown. Separate from preference; safety claims risk until coverage is owned. |
| Lifestyle | Activity enum used by current calculation | Missing schedule, cooking limits, budget/household/equipment. Add only fields tied to real features; optional setup and purpose-limitation. |
| Progress/feedback | Meal history/summaries and planned meals | Missing progress trends and recommendation feedback. Add append-only feedback/action events; optional prompts; avoid diagnosis and feedback bias. |
| Privacy/consent | Authenticated user scoping | No consent, export or deletion workflows. Add purpose/version/grant/withdraw, access rules and retention; jurisdiction/legal review required. |

## 8. Proposed target architecture

1. Preserve account IDs and auth; user IDs always come from authenticated principal.
2. Keep a compatibility profile projection while separating facts by lifecycle: body observations, goal assignments, target snapshots, preferences, restrictions, lifestyle, feedback, consent and onboarding state.
3. Use a target service that accepts validated, effective inputs and a reviewed calculator version. Initially it may call the current calculator only where inputs match; save immutable snapshots and supersession links.
4. Assemble minimum-necessary, source-aware user context on the backend. Do not make mobile-supplied targets/goals/owner IDs authoritative.
5. Preserve the deterministic recommendation engine as a pure module. Apply hard restriction exclusions before scoring; unknown catalog safety metadata must not be presented as safe. Preferences are soft ranking signals. AI remains deferred.
6. Additive API contracts and migration rollout; preserve legacy endpoints/responses during migration. Define PATCH or full replacement semantics clearly.
7. Mobile onboarding coordinator stores resumable stages server-side; skips are distinct from “none” and from consent. Profile settings edit each domain independently.

## 9. Multi-goal architecture

Initially retain only approved existing nutrition-affecting codes: `weight_loss`, `maintenance`, `muscle_gain`. Additional behavioral goals require product/domain approval and must not be assigned unapproved formulas. Model assignment with goal code, primary/order, status, start/end, audit timestamps and provenance. A catalog plus user assignments is appropriate if localized labels/rule ownership are needed. Enforce at most one active primary per user with a partial unique index and unique secondary order if ordering is meaningful.

Lifecycle may be `active`, `paused`, `completed`, `archived`; only active assignments contribute. Require one primary when essential setup is complete; permit none while incomplete. Reject duplicate active assignments and invalid effective ranges. Primary transitions should be atomic and audited. Migration maps the existing single profile goal to primary, without inventing secondary goals.

For the first release, primary alone enters the existing calculator. Secondary goals only affect deterministic recommendation ranking where an explicit rule is approved. Never average conflicting goals or invent a compromise. Explain a conflict and ask the user to select primary/disable one. On a primary or calculation input change, write a new target snapshot, retain the old one, and return the new version/reason; do not mutate history.

**Unresolved historical rule:** daily summary currently compares every date’s meal snapshots to today’s current profile targets. Decide whether a historical day uses then-effective targets or current targets before exposing target history.

## 10. Progressive onboarding proposal

1. Create account with current email/password route; no optional health disclosure at registration.
2. Explain target benefit and request only current calculator inputs: age, height, weight, activity, one supported primary goal, and the existing gender input required by current BMR branch. Explain the current `other` branch behavior and get product/domain review of inclusive wording/choice before broad use. Do not silently choose a branch.
3. Decide whether logging/food browsing can be used without target setup. Current NOT NULL profile schema requires every field; deferred setup needs a draft/incomplete model or separate optional profile before it can be enabled.
4. Ask optional preferences and restrictions separately; allow skip, “none,” and “not sure,” with edit later. Never treat a skipped restriction as none or consent.
5. Ask lifestyle fields only when tied to a concrete planning feature. Do not use them to change medical-style calculations absent reviewed rules.
6. Offer contextual ongoing completion prompts; optional sections never gate basic use.
7. Persist flow version/stage/status server-side; resume across app restart/device; make saves idempotent and tolerate stale client versions.

Reuse `RegisterScreen`, `AuthContext`, `App.tsx` bootstrap, `ProfileFormScreen` controls, `profileClient`, shared components/theme. First fix create-vs-update and prefill. Do not overload auth payloads.

## 11. Proposed additive database changes

Illustrative names only; confirm deployed migration ledger and source-control state before numbering. Never rewrite applied migrations.

| Entity | Purpose |
|---|---|
| `body_measurements` | Immutable/effective-dated user observations, source, correction/supersession; user FK, checks, `(user_id, measured_at)` index. Decide age vs birth date and minimize. |
| `nutrition_goal_types` + `user_goals` (or code check) | Controlled vocabulary and user assignment, primary/order, lifecycle, effective dates, provenance; partial unique active primary. Backfill existing goal as primary. |
| `nutrition_target_snapshots` | User, input/measurement reference, goal reference, outputs, calculator/version, effective/created time, reason and supersession; one current per user. Keep old profile fields temporarily as compatibility projection. |
| `food_preferences` | Soft user signals (food/category, like/dislike, optional strength/source/effective state), distinct from restrictions. |
| Catalog ingredient/allergen metadata | Provenance and certainty/unknown, maintained by a named data owner; avoid unmaintainable booleans. |
| `user_restrictions` | Type/code, optional severity, source/verification, active dates and consent purpose; preserve unknown vs explicit none. |
| `user_lifestyle_preferences` | Typed, purpose-limited fields only after product defines use. |
| `recommendation_feedback` | User, item/food, shown/saved/dismissed/feedback event, context version/time; avoid duplicating sensitive context. |
| `user_consents` | Purpose, policy version, status, granted/withdrawn timestamps and channel; preserve immutable revisions/events. Separate restriction data and future AI purpose. |
| `onboarding_progress` | User, flow version, stage, status, completed/skipped sections and timestamps; skipped does not imply “none.” |
| Optional export/deletion job | Only if asynchronous operational flow is required; minimize retained export artifacts. |

Use user cascades, ownership indexes, composite same-user FKs for sensitive children where feasible, and explicit retention/deletion policy. Make primary-goal transition, target snapshot, and compatibility projection transactionally consistent.

## 12. Proposed API changes

Keep existing routes during client migration. All user-resource endpoints are protected and derive user ID from JWT.

- Profile summary/completion endpoint (or compatible `GET /api/profile`); return only minimum necessary fields.
- Validated `PATCH /api/profile` or documented replacement `PUT`; define clear/null semantics and field allowlist. Correct existing partial validator.
- Measurement read/create; goal read/create/update/transition; target current/history reads as product requires.
- Separate preference, restriction and lifestyle endpoints. Restrictions distinguish unknown/none/active and require catalog matching support.
- Onboarding status/read/save endpoint with flow version, resumable stage and idempotent saves.
- Consent read/grant/withdraw endpoints keyed by purpose and policy version. No implicit opt-in.
- Authenticated export and account deletion endpoints/process, with confirmation/re-auth and retention rules.
- Extend recommendations using server-assembled context while preserving existing response fields. Never accept mobile-supplied targets/restrictions as authoritative.

Adopt Fastify JSON Schema or consistent runtime schemas, reject invalid/unknown fields appropriately, standardize error envelopes, and add API contract tests. Avoid errors that reveal another user’s record existence or sensitive values.

## 13. Privacy and authorization requirements

- Collect purpose-limited data. Explicit, purpose-specific opt-in for optional sensitive records; preserve policy version/grant/withdrawal time. Withdrawal promptly disables future use subject to approved retention obligations.
- Authentication is not consent for secondary uses. Restriction data needs least-privilege access and audit; never emit it in ordinary logs, analytics, crash reports or explanations.
- Maintain JWT-derived user scope on every query; test cross-user reads, nested child updates, export and deletion. Add composite user FKs where practical. Current services generally scope correctly, but meal-plan child FK is parent-only.
- Export should include account/profile, measurements, goals, targets, preferences/restrictions/consents, meals, plans, groceries/lists and feedback. Deletion policy must cover cascades, backups, logs and legal/security exceptions. No such workflow currently exists.
- Future AI sharing stays disabled and out of current recommendations. If proposed later: separate explicit purpose consent, data minimization, provider/retention disclosure and withdrawal.
- Keep product in wellness/nutrition planning; no diagnosis or treatment. Medical-condition/medication collection needs separate privacy/domain review.

## 14. Implementation phases and dependencies

| Phase | Work / exit dependency |
|---|---|
| 0. Baseline and P0 fixes | Confirm deployed migrations; fix profile edit and partial validation; regression tests; decide historical target semantics. Preserve existing user data. |
| 1. Contracts | Approve goal vocabulary/lifecycle, restriction taxonomy/data ownership, consent purposes, measurement semantics and retention. Product, nutrition-domain and privacy/legal input. |
| 2. Additive schema/services | Backfill legacy goal as primary; add measurements, target snapshots, consent/onboarding etc.; verify parity and compatibility on representative DB backup. |
| 3. API/context | Add validation, ownership tests, context assembler, idempotent resumable saves; legacy clients continue working. |
| 4. Mobile progressive setup | Essential stage, optional skip, editing, consent settings, retry/offline/accessibility; depends on stable APIs and approved copy. |
| 5. Deterministic personalization | Curated restrictions metadata; hard exclusions before soft scoring; explicit feedback; deterministic tests. AI stays deferred. |
| 6. Export/delete and rollout | Export/deletion operations, retention runbooks, monitoring, staged migration and support; privacy/legal approval and backup/deletion verification. |

## 15. Regression test plan

- Migrate empty and representative legacy DBs; preserve every existing profile/meal/plan/inventory/list/purchase; backfill exactly one primary; validate rollback/failure, constraints and same-user FKs.
- Profile create/get/update, partial fields and explicit clears; reject invalid enums/ranges; atomic target history; old response compatibility; regression for edit UI calling update and prefill.
- Goals: one primary, multiple ordered secondaries, duplicate/conflicting goals, lifecycle/effective dates, transaction rollback, and no unapproved secondary formula effects.
- Measurement/target versioning and historical target rule; meal nutrients remain snapshots.
- Unknown vs none vs explicit restriction; catalog unknown never claims safety; hard restriction before ranking; preference affects ranking only; cross-user isolation.
- Registration without optional data; onboarding resume after restart/new device; skips do not imply none/consent; legacy user migration.
- Auth route matrix, token expiry/rotation/revocation, IDOR and cross-user nested records; consent withdrawal; export completeness/deletion cascades and retention exceptions; sensitive logs.
- Recommendations deterministic for identical input and assembled server-side; existing response compatibility; plan/shopping/purchase flows remain intact after target/profile updates.

## 16. Risks and unresolved decisions

1. Migrations 006–010 are untracked in this worktree. Check actual DB `migrations` ledger and source-control ownership before migration numbering or deployment claims.
2. Edit Profile currently calls create and cannot save existing values; partial PUT also has validator mismatch.
3. Historical daily summaries use current targets for all dates; decide as-of-date versus current-target comparisons.
4. `gender="other"` uses the same BMR branch as female. Review wording, user choice and calculator suitability; do not silently represent this as neutral.
5. Optional/incomplete nutrition setup conflicts with required non-null profile columns. Decide whether app use without targets is supported.
6. Food catalog has no allergen data; restriction filtering cannot be safety-reliable until source, coverage, matching and unknown handling are defined.
7. Goal taxonomy, secondary effects, tie-break, lifecycle UX and conflict policy are not fully approved.
8. Jurisdictions, privacy policy version source, retention/deletion exceptions and data-subject procedures need legal/privacy review.
9. Define target recompute triggers, effective timestamp/timezone and offline/stale behavior.
10. Add stronger DB child ownership constraints where feasible; today several guarantees rely on service filters.
11. Many relevant files are modified/untracked; confirm intended baseline before implementation or deployment.

---

**Stop point:** this document completes the investigation only. No implementation or other file modification was performed. Wait for approval before starting proposed changes.
