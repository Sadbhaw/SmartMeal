# SmartMeal P3.3 Food Preferences — Read-Only Integration Audit

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

## Evidence labels and scope

- **[Verified in source]** confirmed by current repository files or test definitions. No database query or test execution was performed.
- **[Proposed]** a future implementation approach, not current behavior.
- **[Decision required]** product semantics or vocabulary are not defined by the current source.
- **[Unknown]** cannot be established from this source-only audit.

**[Verified in source]** This audit made no source, test, migration, configuration, or existing-document changes. It did not connect to a database, run migrations, or execute tests. The only created file is this report.

**[Previously documented, not re-verified]** The P2 acceptance report says PostgreSQL stabilization remains partially complete because the disposable database was unavailable. This audit does not establish the current deployed migration state.

## 1. Current implementation status

- **[Verified in source]** Migration 011 defines `food_preferences`; authenticated GET, POST, and DELETE preference routes and service methods exist.
- **[Verified in source]** Runtime request validation supports `dietary_choice`, `food_like`, and `food_dislike`. Allergy and intolerance types are rejected.
- **[Verified in source]** No mobile preference client methods or Profile preference UI were found. The shared mobile personalization client currently handles goals and nutrition targets; Profile currently mounts GoalTargetsSection and BodyMeasurementsSection.
- **[Verified in source]** RecommendationService does not read `food_preferences`; the pure recommendation engine has no preference input and applies no dietary or dislike filtering.
- **[Verified in source]** Existing tests cover basic preference parsing and an integration flow for a dietary choice, rejected allergy type, and foreign-owner deletion. The integration test is PostgreSQL-backed and was not run here.

## 2. Database schema and contracts

### `food_preferences` in migration 011

| Field/rule | Verified definition |
|---|---|
| Identity | `id SERIAL PRIMARY KEY` |
| Owner | `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE` |
| Types | `dietary_choice`, `food_like`, `food_dislike`; checked by a column constraint |
| Dietary choice shape | Requires `preference_code`; code must match `^[a-z][a-z0-9_]{0,79}$`; `food_id` and `display_value` must be NULL |
| Like/dislike shape | Requires exactly one of `food_id` or `display_value`; `preference_code` must be NULL |
| Catalog food | `food_id` references `foods(id) ON DELETE RESTRICT` |
| Free text | `display_value VARCHAR(255)` and, when non-NULL, must not be blank after trim |
| Timestamps | `created_at`, `updated_at`, both default to current timestamp |

- **[Verified in source] Uniqueness:** partial unique indexes enforce one row per `(user_id, preference_type, preference_code)`, per `(user_id, preference_type, food_id)`, and per `(user_id, preference_type, lower(btrim(display_value)))`. The ordinary lookup index is `(user_id, preference_type)`.
- **[Verified in source] Triggers:** migration 011 and 012 define no trigger for `food_preferences`. It is mutable and deletable through the service. The service updates `display_value` and `updated_at` when the same normalized free-text identity is submitted with different casing/spacing. No automatic timestamp trigger is defined for this table.
- **[Verified in source] Dietary vocabulary:** the database and parser validate code syntax only; they do not constrain codes to a server-owned catalog or a documented approved list.
- **[Verified in source] Validation gap:** the API parser accepts any positive JavaScript safe integer for `food_id`, while the column is PostgreSQL `INTEGER`; values above the database integer range are not rejected by the parser before persistence.
- **[Verified in source] Meaning limits:** `food_dislike` is a stored preference type, not a schema-level exclusion rule. There is no explicit “excluded food” preference type, category preference identifier, allergen/ingredient model, or safety metadata. Food-linked likes/dislikes can be stored by food ID; free-text entries cannot be reliably matched to catalog candidates by the schema alone.
- **[Decision required]** Approve the dietary-choice codes and their meanings before exposing selectable dietary patterns. Do not treat a dislike as a hard exclusion or a dietary code as a safety restriction without a separate reviewed contract.

### Existing API contract

All preference routes use `authMiddleware`; the authenticated `user.userId` supplies ownership. The body parser rejects unrecognized fields, including client-supplied ownership IDs.

| Endpoint | Request | Success | Relevant errors |
|---|---|---|---|
| `GET /api/profile/preferences` | No body/query filters. | HTTP 200 `{ status: "success", data: Preference[] }`; service selects only the authenticated user’s rows ordered by `preference_type, id`. DTO includes `id`, `preference_type`, `created_at`, `updated_at`, and whichever of `preference_code`, `food_id`, or `display_value` is present. | HTTP 401 unauthorized; unexpected failures use HTTP 500 `internal_error`. |
| `POST /api/profile/preferences` | Dietary: `{ preference_type: "dietary_choice", preference_code }`. Like/dislike: `{ preference_type: "food_like" | "food_dislike", food_id }` or `{ preference_type, display_value }`, exactly one identity. Code is lower-case-format validated, food ID is a positive safe integer, display text is trimmed, nonempty, max 255 characters. | HTTP 201 `{ status: "success", data: Preference }`. Existing identity is returned instead of inserted again; a duplicate free-text identity may update stored spelling/spacing and `updated_at`. | HTTP 400 `validation_error` with `errors`; HTTP 401; database uniqueness conflict maps to generic HTTP 409 `conflict`; FK/check failures map to HTTP 400 `constraint_violation`; unexpected failures use HTTP 500. |
| `DELETE /api/profile/preferences/:id` | No body. Path ID must be a positive safe integer. | HTTP 200 `{ status: "success" }`. | Invalid ID: HTTP 400 `invalid_id`; absent or foreign-owned row: HTTP 404 `not_found`; HTTP 401; unexpected failures use HTTP 500. |

- **[Verified in source]** No preference PUT, PATCH, bulk replacement, or recommendation-specific preference endpoint exists.
- **[Verified in source]** The contracts do not separately model “dietary restrictions,” “excluded foods,” allergies, or intolerances. The free-text field has only trimming/nonblank validation, not server catalog validation.

## 3. Recommendation engine and integration opportunity

- **[Verified in source]** `RecommendationService.getRecommendations(userId, date)` loads the daily summary, the validated food catalog, and grocery inventory in parallel. It requires verified nutrition targets, maps foods and inventory into normalized inputs, calls `recommendFoods`, then persists recommendation contexts for returned candidates.
- **[Verified in source]** The pure `recommendFoods` engine calculates remaining nutrition and hard-filters invalid candidates or candidates exceeding the remaining minimum-serving calorie/macro budgets. It scores fit, protein density, macro balance, fiber density, and a verified-food-ID inventory bonus. Sorting is deterministic. It has no user ID or preference input.
- **[Verified in source]** Preference data is not queried or applied in recommendation service, engine, recommendation tests, or route logic. Nutrition targets are obtained from the daily summary and are independent of preference records.
- **[Proposed] Safest integration seam:** load the authenticated user’s preference rows in `RecommendationService`, alongside its other user-specific inputs, then pass an explicit normalized preference signal into a pure engine/helper. Match only catalog-linked food IDs for food likes/dislikes. Keep ranking deterministic and preserve nutrition/serving calculations. Do not match free-text names as if they were verified catalog IDs.
- **[Proposed]** If approved, represent preference effects separately from inventory status and ranking rationale; do not pretend a preferred food is “in inventory.” Keep nutrition calculation and recommendation-context ownership unchanged.
- **[Decision required]** Decide whether likes add a bounded soft score, dislikes subtract a bounded soft score, or either type has another meaning. Decide whether any preference may hard-exclude a food and how zero-result recommendations should be presented. The current code does not decide this.
- **[Decision required]** Dietary codes need an approved vocabulary and a reliable mapping from food catalog entries to those codes before they can filter or rank foods. Current foods expose category and nutrition data but no verified dietary/allergen tags. Do not infer that a food is vegetarian, vegan, halal, kosher, allergen-free, or safe from its name/category.
- **[Verified in source]** Preferences can be integrated without changing nutrition formulas: the ranking eligibility/score path is separate from the daily summary’s target calculation. **[Proposed]** Preserve that boundary so preferences cannot alter calorie or macro targets.

## 4. Mobile integration points

- **[Verified in source]** `ProfileDisplayScreen` mounts `GoalTargetsSection` and `BodyMeasurementsSection` within the existing Profile tab. Existing app navigation has no preference destination.
- **[Verified in source]** `personalizationClientCore.ts` defines the shared `JsonRequester` interface and goal/target client factory. `personalizationClient.ts` binds it to `authClient`; that requester uses the shared authenticated transport and token-refresh behavior.
- **[Verified in source]** Existing reusable UI includes `Surface`, `SectionHeader`, `PrimaryButton`, `SecondaryButton`, `StatePanel`, and `LoadingState`. GoalTargetsSection and BodyMeasurementsSection show local loading, error, retry, save, empty, and success patterns.
- **[Verified in source]** No Food Preferences screen/component, preference client methods, or preference-specific mobile tests were found.
- **[Verified in source]** `foodClient.searchFoods` can search catalog foods, but its current implementation obtains an access token and issues direct fetch requests instead of using the shared refresh-aware requester.
- **[Proposed] Smallest UI change:** add a `FoodPreferencesSection` to `ProfileDisplayScreen`, keeping the current tabs and P3.1/P3.2 sections. Extend the existing personalization client for list/add/delete. Use explicit type-specific actions: add/remove a catalog food like/dislike, and show dietary choices only after an approved code list exists. Include a clearly separate free-text like/dislike path if product wants to retain that backend capability.
- **[Proposed]** Reuse the shared preference client transport for preference APIs. For catalog-food selection, either route search through a compatible shared requester or address the existing `foodClient` auth-refresh mismatch in a separately scoped change; do not add another token store or refresh mechanism.

## 5. Missing functionality and decisions

- **[Verified in source]** Mobile CRUD and loading/error/retry UI are absent.
- **[Verified in source]** Recommendation service/engine preference loading, matching, ranking, exclusion, rationale, and regression coverage are absent.
- **[Decision required]** Approved dietary-choice code set, labels, descriptions, and whether codes are multi-select.
- **[Decision required]** Whether free-text preferences remain supported in UI; handling duplicate/case-normalized values and display-name changes.
- **[Decision required]** Soft ranking semantics and weights for likes/dislikes; whether dislikes are ever exclusions.
- **[Decision required]** Whether profile preference saving alone is P3.3 scope or recommendation ranking must ship in the same phase. Do not imply saved data already changes recommendations.
- **[Decision required]** Product wording that clearly distinguishes personal taste from health/safety restrictions.
- **[Unknown]** Current deployed schema/migration availability and runtime behavior. No database was contacted.

## 6. Recommended minimal implementation scope

1. **[Proposed]** Reuse the existing authenticated GET/POST/DELETE API; add typed preference DTOs and client methods with request/response validation and preserved `ApiRequestError` details.
2. **[Proposed]** Add a Profile subsection with per-type display, add, remove, loading, empty, retry, and mutation states. Support catalog-linked food likes/dislikes using selected food IDs. Keep free-text separate and label it clearly if retained.
3. **[Decision required]** Keep dietary-choice inputs unavailable until product approves the exact taxonomy and selectable labels. The implementation must not invent codes.
4. **[Proposed]** Add recommendation behavior only after product approves ranking semantics and catalog matching. Start with exact food-ID soft signals if approved; preserve all current hard nutrition eligibility checks, serving calculations, target calculations, and deterministic ordering. Do not add allergy/exclusion safety claims.
5. **[Proposed]** No migration appears necessary for basic CRUD under the current DDL. A new taxonomy or food metadata model would be a separate reviewed schema decision; this audit authorizes no migration.

## 7. Likely files for implementation

**[Proposed]** Exact paths depend on product decisions; likely scope:

- `apps/mobile/src/ProfileScreens.tsx` — mount the subsection.
- `apps/mobile/src/FoodPreferencesSection.tsx` — add/remove/display UI.
- `apps/mobile/src/personalizationClientCore.ts` and `apps/mobile/src/personalizationClient.ts` — typed CRUD client operations.
- `apps/mobile/src/personalizationClient.test.ts` or a focused `foodPreferencesClient.test.ts` — request/response and error tests.
- `apps/mobile/src/foodPreferencesPresentation.ts` and its test — optional labels/grouping helpers.
- `apps/api/src/recommendationService.ts` — read user preferences if ranking integration is approved.
- `apps/api/src/recommendationEngine.ts` or a pure `preferenceRanking.ts` helper — explicit deterministic preference scoring/filter policy if approved.
- `apps/api/src/recommendationEngine.test.ts` or a focused preference-ranking test — pure ranking and invariance tests.
- `apps/api/src/personalizationContracts.test.ts` — extend parser coverage only if the contract changes.
- `apps/api/src/personalization.integration.test.ts` — add authenticated CRUD/ownership/recommendation integration coverage; this requires the guarded disposable PostgreSQL test environment.
- **[Decision dependent]** A migration may be required only if an approved dietary taxonomy requires a database catalog or verified food tags. Do not add one before that contract is approved.

## 8. Database-free tests needed

- **[Proposed] API unit:** parser accepts exactly supported type/shape pairs, trims free text, rejects unknown fields/owner IDs, invalid codes/IDs, empty or dual identities, allergies/intolerances, and unsupported type values.
- **[Proposed] API pure recommendation tests:** liked/disliked catalog IDs affect only the approved ranking behavior; no effect on remaining nutrition, target values, portions, or hard nutrition eligibility; free-text values do not create catalog matches; deterministic ties/order remain deterministic.
- **[Proposed] Mobile client tests:** list parsing and ordering; add payload shapes for dietary/food ID/free text; delete path; no owner IDs or calculated targets; status/error detail preservation; malformed responses; duplicate/idempotent server response handling.
- **[Proposed] Mobile UI/presentation tests:** empty/loading/retry/error/save states, distinct dietary/like/dislike presentation, confirmed removals, and no recommendation/target mutation when merely saving preferences.
- **[Proposed] Recommendation regression tests:** absent preferences preserve existing recommendation output; approved preferences change ranking/filter only according to policy and never change target/consumed totals or serving nutrition.
- **[Verified in source] Existing relevant tests:** `personalizationContracts.test.ts` covers basic dietary code, food ID like, invalid shape, and allergy rejection. `recommendationEngine.test.ts` covers deterministic scoring, hard nutrition constraints, and inventory bonus. `personalization.integration.test.ts` defines preference API/ownership checks but is PostgreSQL-backed. No preference mobile tests exist.

## 9. PostgreSQL and Android verification still needed

- **[Proposed] PostgreSQL:** after P2 unblocks, run the existing guarded disposable-database suite; add preference GET/POST/duplicate/DELETE/foreign-owner tests, schema uniqueness/FK/check tests, and recommendation preference-loading integration tests. Never run these against `smartmeal`.
- **[Unknown]** This source audit does not prove migration 011 is applied anywhere or that the configured database contains this table.
- **[Proposed] Android:** verify the Profile subsection with/without an optional nutrition profile; search and select foods; add/remove likes/dislikes; validate free-text behavior if enabled; retry on network/session errors; confirm the existing tabs, profile/targets, and recommendation flows remain intact; verify accessibility, keyboard, and small-screen layout.
- **[Verified in source]** No PostgreSQL test, Android emulator/device test, migration, or database access was performed for this report.

## 10. Git status record

- **Initial:** 36 modified tracked paths and 113 untracked entries, captured before inspection. Existing P0–P3.2 code, reports, migrations, and unrelated UI/API work were preserved.
- **Final:** 36 modified tracked paths and 114 untracked entries. The one additional untracked path is `docs/P3_3_FOOD_PREFERENCES_AUDIT.md`. No existing file was edited or removed; no commit or destructive Git command was used.
