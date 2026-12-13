# SmartMeal Plan Page UX Implementation

## 1. Existing implementation audit

The Plan screen already had date-keyed reads and writes, food search handoff, serving and food-unit quantity editing, item removal, and projected nutrition totals. `MealPlanService` stores one `meal_plans` row per user and `plan_date`, with items in `meal_plan_items`; the unique `(user_id, plan_date)` constraint prevents duplicate daily plans. Empty reads return a zero-total plan without inserting a row. The mobile screen uses a request sequence guard to ignore stale plan fetch responses.

The authenticated `/api/meal-plan/:date` route family validates real `YYYY-MM-DD` dates and scopes reads and item mutations to the authenticated user's plan. Planned records are separate from `meal_entries`, whose `mealService` continues to own actual consumed food and reject future log dates. Nutrition for plans is computed from planned items via `calculatePlannedNutrition`.

Date strings are persisted as PostgreSQL `DATE` and passed as date-only API path segments. The mobile `getTodayDateString` uses local calendar fields. Before this change the Plan screen reused meal-tracking navigation helpers that deliberately stopped at today, displayed the raw date string, and offered no week or month selection.

## 2. Identified problems

- Next-day navigation was disabled on today, so future planning was blocked.
- Date navigation was limited to one day at a time and offered no week strip or month picker.
- The primary date label was raw ISO text.
- Planned food rows omitted their calorie value.
- Macro targets had no visual progress indicators (calories already had one).

The existing data model, endpoints, item editing and removal flows, and plan/log separation did not require changes. The development gear overlay could not be assessed from repository source or supplied screenshots in this task context; no gear control was added.

## 3. Architecture and data flow

Kept the existing flow: local selected calendar date → authenticated mobile client request with that date → route date validation and auth → user-scoped plan service → PostgreSQL date-keyed plan/items → plan response and server-calculated totals → screen state. Calendar manipulation uses local date constructors at midday and formats the resulting date without parsing it as UTC. The existing request ID guard remains active when switching dates quickly.

Planning does not call meal logging APIs. Logging actual consumed food does not call plan APIs. No changes to historical records or consumed nutrition were made.

## 4. Files changed

- `apps/mobile/src/MealPlanScreen.tsx`: unrestricted day/week navigation, selected week strip, month calendar modal, readable date heading, per-item calories, and macro progress indicators.
- `apps/mobile/src/mealPlanDateUtils.ts`: local calendar day/week/month helpers and date formatting.
- `apps/mobile/src/mealPlanDateUtils.test.ts`: boundary, week, month-grid, and local formatting tests.
- `docs/PLAN_PAGE_UX_IMPLEMENTATION.md`: this implementation and verification report.

## 5. Database and API changes

None. Existing plan tables, uniqueness constraint, endpoint contracts, authentication, authorization, validation, persistence, and calculated nutrition were reused.

## 6. UI/UX improvements

The screen now presents a seven-day Monday–Sunday strip with selected and today states, previous/next week controls, and a calendar control. The month grid supports month navigation, dates outside the current month, today shortcut, and selecting historical or future dates. The selected date remains the screen's data key. The readable date label follows device locale. Planned item rows include quantity, servings, and calories. Projected nutrition remains explicitly labeled as planned food, displays zero totals for empty dates, and includes progress against available calorie, protein, carbohydrate, and fat targets. Existing meal categories and add/edit/remove controls remain.

No copy-meal-plan action was implemented; it was a secondary enhancement and would require an explicit duplication contract and idempotency behavior. The floating development gear could not be verified from available screenshots.

## 7. Automated test results

- `npm run type-check`: passed for API and mobile.
- `npm run test --workspace=@smartmeal/mobile`: passed, 59 tests.
- Root `npm test`: API tests started and relevant meal-plan route/service tests passed, but the overall API test process failed during concurrent database setup. Multiple tests attempted to create the existing PostgreSQL type `goal_catalog` simultaneously (`duplicate key value violates unique constraint pg_type_typname_nsp_index`). This prevented a clean full-suite result; failures should not be treated as implementation regressions.

## 8. TypeScript verification

Both API and mobile `tsc --noEmit` checks passed through `npm run type-check` after the changes.

## 9. Android testing instructions

On an Android device or emulator, open Plan and verify:

1. Today is selected and has a distinct today marker.
2. The next-day arrow selects tomorrow and loads its plan; previous-day and week controls reach historical dates.
3. Select a day from the week strip, move to a future week, and select a distant month/date using the calendar.
4. Add different foods on two dates, switch between them, and confirm each date keeps its own plan and nutrition. Restart the app and confirm persistence.
5. Edit servings, remove an item, and verify planned totals/progress update; confirm an empty date shows zero.
6. Log a consumed meal through Meals and verify it does not alter the plan. Confirm adding a planned meal does not create a consumed entry.
7. Check narrow and short device screens, scrolling, and bottom navigation with the calendar closed.

Physical Android testing was not performed in this environment.

## 10. Status and remaining improvements

- **Implemented and verified:** local date helpers, week/month date navigation, future date selection without an arbitrary horizon, readable date, item calorie display, projected macro progress, mobile tests, TypeScript checks.
- **Implemented but not physically verified:** Android layout and interaction behavior.
- **Not implemented:** copy an entire plan to another date.
- **Deferred:** inspect the development gear overlay against a development screenshot; resolve API test database setup concurrency and rerun the full suite cleanly.

## 11. Add Food quantity selection refinement (2026-11-06)

### Original inconsistency

The Add Food dialog exposed only servings, while Edit Meal exposed servings and the food's supported `g` or `ml` unit. Users had to add first and edit afterward to enter a physical quantity.

### Changes

Add Food now uses the same quantity selector, decimal input, measurement label, and conversion hint as Edit Meal. Servings remain the default at `1`; the alternate option appears only when the existing `supportsFoodUnitQuantity` rule accepts the selected food metadata (`g` or `ml`). The serving-mode hint shows that food's serving size and unit. The food-unit mode labels the input with that unit and shows the servings equivalent. The meal category selector is unchanged.

### Shared logic and persistence

Both dialogs render `MealPlanQuantityInput`. Their mode switching and save resolution now use shared `convertQuantityMode` and `resolveQuantityServings` helpers in `servingQuantity.ts`, which reuse the existing `servingsToFoodQuantity`, `quantityToServings`, and `parsePositiveQuantity` functions. The existing four-decimal serving validation still runs before requests. The API contract persists normalized servings; the selected display mode is not stored as separate metadata. When reopened, the saved serving amount and the food's unit metadata let the UI derive the equivalent physical quantity without applying conversion twice. Nutrition is still calculated by the backend from normalized servings and authoritative per-serving nutrition. No API or schema changes were needed.

### Verification

- `npm run type-check --workspace=@smartmeal/mobile`: passed.
- `npm run test --workspace=@smartmeal/mobile`: passed, 61 tests, including g/ml normalization, mode switching, unit support, precision validation, and calculated nutrition examples.
- API tests were not rerun because no API contract or backend code changed.

### Android verification instructions

On Android, open Plan and Add Food for a food whose serving unit is `ml`, then verify Servings is selected by default with `1` and its serving-size hint. Switch to `ml`, enter an amount, switch back, and confirm the equivalent serving amount is retained. Repeat with a `g` food and an unsupported unit (which should show no alternate selector). Add each item to a meal, reopen Edit Meal, and confirm saved servings and derived physical quantity agree, totals update correctly, and meal category selection still works. Check keyboard visibility and dialog scrolling on a short display. Physical device/emulator testing was not performed in this environment.

## 12. Missing Chicken Breast measurement selector follow-up (2026-11-06)

### Root cause and metadata trace

The catalog record in migration `003_create_food_database.sql` stores Chicken Breast as serving size `100`, unit `g`, with nutrition `165 kcal`, `31 g` protein, and `3.6 g` fat per serving. The same catalog stores Oatmeal as `30 g`; White, Brown, Basmati, and Jasmine Rice as `150 g`; Egg, Egg White, and Egg Yolk as `50 g`, `33 g`, and `17 g`; Milk as `240 ml`; Banana as `118 g`; and Apple as `182 g`. `FoodService.searchFoods` runs every result through `normalizeFoodRecord`, which preserves `serving_size` and trims/preserves `serving_unit`. The mobile search response and selection state preserve the full `Food` object. The loss happened afterward: `App.tsx` built `initialAddItem` with only food ID/name and servings for ordinary search (and Food Details) handoffs. `MealPlanScreen` therefore constructed pending food with fallback serving size `0` and unit `""`. The existing conditional `supportsFoodUnitQuantity` correctly hid the alternative because it accepts only `g` or `ml`.

### Fix

Added `createMealPlanInitialAddItem` as the shared metadata-preserving handoff mapper and used it in `App.tsx` for both ordinary food selection and recommendation selection. The pending food now receives the catalog serving size and unit. `MealPlanQuantityInput` remains shared between Add and Edit, and `supportsFoodUnitQuantity` remains conditional; there is no food-name special case or arbitrary unit option. No conversion math, nutrition calculation, API, or database contract changed.

### Verification

Added tests proving the Chicken Breast food-search handoff supplies `100 g` metadata to the selector support rule, Milk retains its `ml` metadata, unsupported `piece` metadata remains unsupported, and `150 g` Chicken Breast resolves to `1.5` servings with `247.5 kcal` and `46.5 g` protein using existing per-serving nutrition. This verifies catalog fixture → metadata-preserving handoff → selector support decision and quantity normalization. Physical Android rendering still requires device/emulator verification.

## 13. Populated meal card UX refinement (2026-11-06)

### Existing implementation audit

Planned items already carry food name, servings, serving size/unit, per-serving calories and macros, and meal category. Item edits persist through the existing update route; removal is scoped to the selected plan item and already uses a confirmation dialog. Daily planned nutrition is calculated by the API's `calculatePlannedNutrition` helper. The previous card showed item name, quantity, and calories, with a direct Remove button, but did not show item count, a clear Edit/Remove actions menu, or meal-level macro summaries.

### Updated meal cards

Populated cards show the meal name, food item count, and Add Food action. Compact rows show food name, derived quantity/unit plus serving count, calories, and an accessible more-actions button. The menu exposes Edit and Remove; Edit opens the existing dialog with that planned item's metadata/category, while Remove opens the existing confirmation before deleting only that item. Empty cards retain their name and Add Food action without an empty nutrition summary.

### Nutrition calculation and API

To avoid reimplementing or drifting from the existing nutrition math in mobile, the meal-plan response now includes `totals_by_meal` for breakfast, lunch, dinner, and snack. `MealPlanService` groups the existing authoritative item data and calls its existing `calculatePlannedNutrition` helper for each category. Empty categories return zero totals. The mobile card displays calories, protein, carbohydrates, and fat from this response. Add, edit, remove, and date loads already return/reload the plan, so the summary reflects the selected date and the latest persisted items. No schema change or meal logging change was made.

### Files and verification

- `apps/mobile/src/MealPlanScreen.tsx`: populated/empty card rendering, action menu, meal summary display.
- `apps/mobile/src/mealPlanClient.ts`: per-meal totals response typing.
- `apps/api/src/mealPlanService.ts`: per-category totals via the existing nutrition helper.
- `apps/api/src/mealPlanService.test.ts` and `apps/api/src/shoppingRequirements.test.ts`: service response and test-double contract coverage.
- API and mobile TypeScript checks passed.
- All 64 mobile tests passed.
- Relevant API meal-plan service tests passed all 12 assertions and route tests passed all 18 assertions. Both test commands then reported teardown failures because deleting their test users is rejected by the existing append-only `body_measurements` trigger (`reject_personalization_history_mutation`).

### Android verification

On Android, open dates with empty and populated meals. Verify 1-item and multi-item headers/counts, compact rows at 5–10 items, unit/serving text, calories, per-meal macros, and selected date independence. Open More actions for an item: Edit should restore the correct category and quantity; Remove should require confirmation and update only that meal's list and totals. Add an item, edit servings and g/ml quantity, remove an item, and confirm totals refresh each time. Check menu touch targets, scrolling, keyboard behavior, and bottom navigation on short and narrow screens. Physical Android verification has not been performed.

## 14. Plan meal-card runtime crash follow-up (2026-11-06)

### Root cause

The crashing expression was `plan.totals_by_meal[section.category]` in the `MEAL_SECTIONS.map` callback. The undefined value was the parent `plan.totals_by_meal` object. Each of the four sections is generated from a fixed category list, and their food arrays are filtered from `plan.items`; absent categories correctly produce empty arrays. The failure was instead that per-meal nutrition was added as an extension to the plan API response, while `mealPlanClient` returned `data.data` without normalizing or validating that extension. A backend instance returning the existing plan shape (`items` and daily `totals`) but not the newer `totals_by_meal` field therefore passed an incomplete object to the renderer. The previous implementation typed `totals_by_meal` as required and assumed the mobile and API deployments were always upgraded together; it had no legacy/partial-response handling.

The local plan endpoint is listening but returned `401` without an authenticated app token, so the exact response from the user's authenticated Android session could not be captured here. The runtime line and the code path identify the missing parent object; the compatibility regression test reproduces that response shape.

### Fix and regression protection

Added `mealPlanResponse.ts` and routed every get/add/update/remove plan response through it. It normalizes the optional nutrition extension into entries for Breakfast, Lunch, Dinner, and Snacks. Missing meal nutrition stays unavailable; missing individual nutrient values format as `—`, never as invented zero. `getMealPlanSections` safely supplies all four categories and empty item arrays for absent categories. A missing/non-array `items` collection or an item with an invalid meal category is rejected with a clear response error, which the screen shows in its load-error state rather than disguising corruption as an empty plan.

Regression tests reproduce a legacy response with no `totals_by_meal`, an all-empty plan, each individual populated meal, multiple foods and categories, partial/invalid nutrition values, malformed item collections, add/edit/remove response refreshes, and switching between dates. They exercise the exact normalization-to-section-data path used by the screen.

### Files changed

- `apps/mobile/src/mealPlanResponse.ts`: response normalization and safe four-section projection.
- `apps/mobile/src/mealPlanClient.ts`: normalize every plan read and mutation response.
- `apps/mobile/src/MealPlanScreen.tsx`: render from normalized sections and show an unavailable summary state when totals are absent.
- `apps/mobile/src/mealPlanClient.test.ts`: regression coverage for empty/populated/partial/date-specific plans and malformed data.
- `docs/PLAN_PAGE_UX_IMPLEMENTATION.md`: this root-cause and verification note.

### Verification status

- `npm run type-check --workspace=@smartmeal/mobile`: passed.
- `npm run test --workspace=@smartmeal/mobile`: passed, 70 tests.
- `npx expo export --platform android --output-dir .expo/plan-page-runtime-check`: passed; Metro produced the Android bundle (649 modules).
- Automated tests verify the data preparation used by all four rendered sections; a native React component renderer is not installed in this project, so no component snapshot/render harness was added.
- Physical Android verification was not possible: `adb` is unavailable in this environment. The endpoint also required an authenticated request to inspect its live payload. The successful Android bundle export confirms bundling, not device rendering.
