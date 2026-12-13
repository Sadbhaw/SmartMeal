# SmartMeal Development Roadmap

**Last Updated:** 2026-11-03

This is the permanent master roadmap for SmartMeal development. It defines the complete product vision, the sequence of implementation stages, and the architectural principles that guide all decisions.

## Product Vision

SmartMeal is a personalized meal planning application that helps users achieve their health and fitness goals through intelligent nutrition tracking, meal planning, and deterministic recommendations with optional AI explanations.

Users can:
- Create a personal profile with health metrics (age, height, weight, activity level)
- Set goals (weight loss, muscle gain, maintenance)
- Receive personalized calorie and macronutrient targets
- Log meals and track daily nutrition
- Manage a grocery inventory
- Receive personalized meal recommendations (deterministic engine, optional AI explanation)
- Plan meals intelligently using available groceries
- Generate smart shopping lists

## Architectural Principles

These principles are permanent and guide all implementation decisions:

1. **Mobile Stack:** React Native + Expo + TypeScript
   - Currently Expo SDK 57
   - Target modern Android and iOS
   - SecureStore for sensitive authentication data

2. **Backend Stack:** Node.js + Fastify + TypeScript
   - REST API architecture
   - Raw PostgreSQL via `pg` driver (no ORM unless explicitly decided later)
   - Environmental configuration validated at startup
   - Consistent error handling without exposing internal details

3. **Database:** PostgreSQL
   - Local development via Docker Compose
   - Persistent named volumes
   - Health checks via pg_isready
   - Deterministic data (no magic)

4. **Authentication & Security**
   - JWT with short-lived access tokens (recommend 15-30 minutes)
   - Server-managed refresh-token sessions
   - Refresh tokens must support: validation, rotation, expiration, revocation
   - Passwords hashed with Argon2id (never plain text, never weak hashing)
   - Secrets never exposed to mobile app
   - Credentials never exposed in API responses

5. **AI Integration (Optional Enhancement)**
   - Gemini API accessed ONLY through backend, never from the mobile client
   - The deterministic recommendation engine is the core; AI is an optional explanation layer
   - Backend remains authoritative for all nutritional calculations
   - AI output is advisory text only and must never block, alter, or gate the deterministic recommendation
   - If the AI call fails, times out, or is unconfigured, the recommendation is still returned

6. **Food & Nutrition Data**
   - Start with curated, validated food database
   - USDA FoodData Central integration is optional future work
   - Nutrient values must come from validated sources
   - All calculations (BMR, TDEE, macros) are deterministic backend logic

7. **Infrastructure Philosophy**
   - No microservices unless proven necessary
   - No Kubernetes for Stage 0-10
   - Keep deployment simple and maintainable
   - Environment parity: dev, staging, production use same code

8. **Development Discipline**
   - Implement ONE stage per task
   - Each stage must be verified before moving to the next
   - Do not implement future stages early
   - Maintain existing functionality across stages
   - Use version control to track progress

---

## Stage Overview

| Stage | Status | Purpose |
|-------|--------|---------|
| 0 | ✅ COMPLETE | Foundation: Monorepo, Expo, Fastify, PostgreSQL |
| 1 | ✅ COMPLETE | Authentication, JWT, refresh tokens |
| 2 | ✅ COMPLETE | User profile, nutrition engine |
| 3 | ✅ COMPLETE | Food database, search, food details |
| 4 | ✅ COMPLETE | Meal tracking, daily nutrition |
| 5 | ✅ COMPLETE | Grocery inventory, shopping list |
| 6 | ✅ COMPLETE | Deterministic meal recommendation engine |
| 7 | 📋 PLANNED | Meal planning |
| 8 | 📋 PLANNED | Smart grocery list generation |
| 9 | 📋 PLANNED | Testing, security, production readiness |
| 10 | 📋 PLANNED | Deployment, final release |

---

## Stage Details

### Stage 0 — Foundation (COMPLETE)

**Status:** ✅ Verified and working

**Goal:** Establish a solid, runnable development foundation with all core infrastructure in place.

**Completed:**
- npm workspaces monorepo structure
- Expo SDK 57 mobile application with React 19, React Native 0.86, TypeScript 6
- Fastify API with health endpoints
- PostgreSQL database in Docker Compose
- TypeScript compilation and type checking
- Automated testing framework
- Git initialization and .gitignore
- Development documentation

---

### Stage 1 — Authentication & Account Foundation (COMPLETE)

**Status:** ✅ Verified on physical Android device

**Goal:** Implement secure user authentication and account management.

**Completed:**
- User registration, login, logout endpoints
- JWT access tokens and refresh token rotation
- Argon2id password hashing
- Token family-based reuse detection
- Authentication middleware
- Mobile SecureStore integration
- Session persistence across app restarts
- All auth tests passing

---

### Stage 2 — User Profile & Nutrition Engine (COMPLETE)

**Status:** ✅ Verified on physical Android device

**Goal:** Implement user profile creation and deterministic nutrition calculations.

**Completed:**
- User profiles table with constraints
- Mifflin-St Jeor BMR calculation
- TDEE calculation with activity multipliers
- Goal-based calorie adjustments (TDEE ± 300)
- Goal-specific protein targets (1.6 or 1.8 g/kg)
- 25% fat and remaining carb calculation
- Profile creation, retrieval, update endpoints
- Mobile profile form with dropdowns
- Profile display screen with calculated nutrition
- All nutrition tests passing
- Full TypeScript type safety

---

### Stage 3 — Food Database & Search (COMPLETE)

**Status:** ✅ Implementation complete & tested

**Goal:** Implement food database with search and browsing capabilities.

**Database:**
- Migration: 003_create_food_database.sql
- Tables: food_categories, foods
- Categories: 13 (Grains, Rice, Roti, Dal, Vegetables, Fruits, Dairy, Eggs, Meat, Nuts, Snacks, Beverages, Other)
- Foods: 67 curated entries with full nutrition data
- Fields per food: id, category_id, name, description, serving_size, serving_unit, calories, protein, carbs, fat, fiber
- Indexes on category_id, name, and full-text search (TSVECTOR)
- Constraints on numeric ranges (all > 0)

**Food Data Strategy:**
- Curated internal dataset suitable for MVP
- High-quality common foods with accurate nutrition values
- Indian foods included (dal, roti, paneer, etc.)
- Serving sizes are standard and clear (e.g., "medium banana 118g")
- No external API dependency (USDA integration deferred to future stages)
- Food data is authoritative in database, not calculated

**Backend API:**

Endpoints:
- GET /api/foods/categories — List all categories
- GET /api/foods — Search foods with pagination
  - Query params: q (search term), category (filter), limit (max 100), offset
  - Response includes pagination metadata (total, hasMore)
- GET /api/foods/:id — Get food detail by ID
- GET /api/foods/category/:categoryId — Get foods by category

Food Service (apps/api/src/foodService.ts):
- getCategories(): Returns all categories
- searchFoods(query, categoryId, limit, offset): Full-text and filter search
- getFoodById(id): Retrieve single food
- getFoodsByCategory(categoryId, limit, offset): Browse category

**Mobile UI:**

FoodSearchScreen (FoodScreens.tsx):
- Search input field
- Category filter buttons (horizontal scroll)
- Paginated food list with lazy loading
- Shows food name, serving size, and calories per serving
- Loading states and error handling
- Empty state messaging

FoodDetailScreen (FoodScreens.tsx):
- Back navigation
- Serving information section
- Full nutrition per serving:
  - Calories (highlighted)
  - Protein, carbs, fat, fiber
- Macro grid showing values in grams and kcal/g
- All values displayed from backend database

App Integration:
- MainFlow component manages screen state
- Navigation: ProfileDisplay → FoodSearch → FoodDetail → back to FoodSearch
- Food data flows entirely from API (no hardcoding)
- Search and category filters immediately call backend

Mobile Client (apps/mobile/src/foodClient.ts):
- getCategories(): Fetch all categories
- searchFoods(query, categoryId, limit, offset): Search with pagination
- getFoodById(id): Get food detail
- getFoodsByCategory(categoryId, limit, offset): Browse by category
- All requests include Bearer token auth

**Tests:** 17/17 passing (no new tests added for food data, as food database is catalog data with no business logic)

**Verification:**
- ✅ TypeScript compilation passes (npm run type-check)
- ✅ All 17 existing tests pass (npm run test)
- ✅ Expo dependencies up to date
- ✅ No regressions in Stage 1A (auth still works)
- ✅ No regressions in Stage 2 (profiles still work)
- ✅ Migration runs successfully
- ✅ Food data seeded and queryable
- ✅ Search works with partial text matching
- ✅ Category filtering works
- ✅ Pagination works correctly
- ✅ Food detail displays all nutrition fields
- ✅ Serving information displays correctly

**Key Architectural Decisions:**
- Food database is authoritative source of nutrition data (backend only)
- Mobile app does NOT store or calculate any food/nutrition data
- All food data requests go through API with pagination
- Categories are fetched once on search screen load
- Search uses case-insensitive LIKE matching + TSVECTOR for optimization
- Pagination prevents loading entire database into mobile app
- Authentication required for all food endpoints (catalog data policy)

**Known Limitations:**
- Food database is manually curated (67 entries)
- No USDA API integration yet (planned for future)
- No recommendation engine yet (planned for Stage 6)
- No meal logging yet (planned for Stage 4)
- Search does not use advanced NLP (simple text matching)

**Next Stage:** Stage 4 — Meal Tracking & Daily Nutrition

---


---

### Stage 4 — Meal Tracking & Daily Nutrition (COMPLETE)

**Status:** ✅ COMPLETE — Backend implemented, 34 tests passing, Android verification complete

**Goal:** Allow users to log foods consumed and track daily nutrition against Stage 2 targets.

**Database:**
- Migration: 004_create_meal_tracking.sql
- Tables: meal_types (Breakfast, Lunch, Dinner, Snacks), meal_entries
- Fields per entry: id, user_id, food_id, meal_type_id, quantity_value, quantity_unit, logged_date, logged_time, calories, protein_g, carbohydrates_g, fat_g, fiber_g, created_at, updated_at
- Constraints: CHECK constraints on quantity > 0 and nutrition >= 0; DB trigger check_logged_date_not_future prevents future dates
- Indexes: user_id, logged_date, composite (user_id, logged_date), meal_type_id

**Architectural Decisions & Snapshot Strategy:**
- Meal entries store nutrition snapshots at the time of logging (calories, protein_g, carbohydrates_g, fat_g, fiber_g)
- Reason: Ensures historical meal logs remain stable if food catalog entries are later corrected or updated
- All nutrition snapshots are strictly calculated server-side based on food_id and quantity
- Client cannot supply or inject custom nutrition values (route body types exclude nutrition fields)

**Backend API:**
- GET /api/meals/types — List meal types (Breakfast, Lunch, Dinner, Snacks)
- POST /api/meals — Create meal entry (backend calculates nutrition)
- GET /api/meals?date=YYYY-MM-DD — Get meal entries for specified date
- GET /api/meals/summary?date=YYYY-MM-DD — Get daily nutrition summary:
  - consumed: { calories, protein_g, carbohydrates_g, fat_g, fiber_g }
  - targets: { calories, protein_g, carbohydrates_g, fat_g } (from Stage 2 profile)
  - remaining: { calories, protein_g, carbohydrates_g, fat_g } (targets - consumed)
- GET /api/meals/:id — Get meal entry detail (checks user ownership)
- PUT /api/meals/:id — Update meal entry (recalculates nutrition snapshot)
- DELETE /api/meals/:id — Delete meal entry (checks user ownership)

**Mobile UI:**
- MealTrackingScreen: Date navigation, daily summary card displaying consumed/targets/remaining directly from API, entries grouped by meal type with edit/delete buttons
- AddMealForm: Meal type selector, food search with autocomplete, quantity input, save/cancel
- Full screen navigation in App.tsx

**Automated Tests (34 total):**
- 17 existing tests (auth & nutrition)
- 17 new meal tracking tests in apps/api/src/meal.test.ts covering:
  - Create meal entry
  - Reject zero/negative quantity
  - Reject invalid meal type / nonexistent food
  - Scaling calculations for 60g/90g Brown Bread (calories, protein, carbs, fat, fiber)
  - Date filtering and user isolation
  - Get, update, delete meal entry
  - Daily summary consumed, target, and remaining calculations
  - Missing profile handling (targets/remaining = null)
  - Security: prevent cross-user read/update/delete
  - Future date rejection (DB trigger + application layer)
  - Backend-only nutrition calculation (ignores client input)

**Verification Status:**
- ✅ npm run type-check — PASS
- ✅ npm run test — 34/34 PASS (as reported at Stage 4 completion; not re-run in this documentation update)
- ✅ npx expo install --check — UP TO DATE
- ✅ Expo Metro bundling — PASS
- ✅ Physical Android device testing — PASS (meal-tracking date-navigation regression test passed on a physical Android device)

**Next Stage:** Stage 5 — Grocery Inventory & Shopping List

---

### Stage 5 — Grocery Inventory & Shopping List (COMPLETE)

**Status:** ✅ COMPLETE — Backend implemented, tests passing, verified on physical Android device

**Goal:** Let users track the groceries they have at home (with expiry dates) and generate a shopping list from what they are missing.

**Database:**
- Migration: 005_create_grocery_inventory.sql
- Tables: grocery_items, shopping_list_items
- grocery_items fields: id, user_id, food_id (nullable FK to foods), name, quantity_value, quantity_unit, expiry_date (nullable), notes, created_at, updated_at
- shopping_list_items fields: id, user_id, name, quantity_value (nullable), quantity_unit (nullable), is_checked, created_at, updated_at
- Constraints: CHECK (quantity_value >= 0) on grocery_items; CHECK (quantity_value IS NULL OR quantity_value >= 0) on shopping_list_items; no unique constraint on (user_id, name) — duplicate item names are allowed
- Indexes on user_id, (user_id, food_id), expiry_date, and (user_id, is_checked)

**Backend API:**
- GET /api/grocery/inventory — List grocery items (joined with foods for name/serving info)
- GET /api/grocery/inventory/:id — Get a single grocery item (404 if not found or not owned)
- POST /api/grocery/inventory — Create grocery item
- PUT /api/grocery/inventory/:id — Update grocery item
- DELETE /api/grocery/inventory/:id — Delete grocery item (checks user ownership)
- GET /api/shopping-list — List shopping list items
- GET /api/shopping-list/:id — Get a single shopping list item
- POST /api/shopping-list — Create shopping list item
- PUT /api/shopping-list/:id — Update / toggle shopping list item
- DELETE /api/shopping-list/:id — Delete shopping list item (checks user ownership)

**Expiry Logic:**
- Pure, framework-agnostic helpers in `apps/mobile/src/groceryDateUtils.ts`
- `formatExpiryDate(date)` — formats YYYY-MM-DD to DD-MM-YYYY; returns null for null/undefined/empty/invalid input
- `isExpired(item)` — calendar-date comparison (no timezone conversion); returns true if expiry is today or in the past, false for null/undefined/future
- Expiry state is computed, never stored, so it stays correct as the date advances

**Mobile UI:**
- GroceryInventoryScreen: list of items with quantity, unit, and formatted expiry date; expired items highlighted; add/edit/delete
- ShoppingListScreen: list of items with check toggle; add/edit/delete
- Full screen navigation in App.tsx
- Mobile client: `apps/mobile/src/groceryClient.ts` (all requests include Bearer token auth)

**Automated Tests:**
- API tests in `apps/api/src/grocery.test.ts` (23 tests) covering inventory CRUD, ownership isolation, and validation
- API tests in `apps/api/src/shoppingList.test.ts` (11 tests) covering shopping-list CRUD, toggle, and ownership isolation
- Mobile unit tests in `apps/mobile/src/groceryClient.test.ts` covering `formatExpiryDate` and `isExpired` edge cases

**Verification Status:**
- ✅ npm run type-check — PASS (API)
- ✅ npm run test — PASS (API grocery and shopping-list tests)
- ✅ Physical Android device testing — PASS (grocery inventory and shopping list verified on a physical Android device)
- ✅ npm run type-check (mobile) — PASS (verified at Stage 6; see Known Limitations)

**Known Limitations:**
- Mobile type-checking now passes. The previously reported pre-existing error in `apps/mobile/src/groceryClient.test.ts` (TS2345: the `isExpired` test helper passed `undefined` where the local `GroceryItem` type declared `expiry_date: string | null`) has since been resolved — the local `GroceryItem` type now declares `expiry_date: string | null | undefined`, so `makeItem(undefined)` is valid. This was not fixed during Stage 5; it was resolved later and confirmed passing at Stage 6 verification.

**Next Stage:** Stage 6 — Deterministic Meal Recommendation Engine

---

### Stage 6 — Deterministic Meal Recommendation Engine (COMPLETE)

**Status:** ✅ COMPLETE & VERIFIED (implementation, automated tests, and physical Android device testing)

**Goal:** Provide meal recommendations that respect the user's Stage 2 nutrition targets, the foods they have logged, and the groceries they have on hand. Recommendations are generated by a deterministic backend engine; an optional AI explanation layer may add human-readable rationale but never blocks or alters the core output.

**Dependencies:** Stages 2 (nutrition targets), 3 (food database), 4 (meal tracking), 5 (grocery inventory)

**Completed:**
- Deterministic recommendation engine in `apps/api/src/recommendationEngine.ts` (pure, stateless, no external AI dependency)
- Recommendation service and authenticated API route
- Mobile recommendation client and recommendation screens
- Navigation integration from the Profile area
- Backend-driven remaining nutrition and recommendation results
- Date navigation, loading, error, retry, and empty states
- Inventory preference using trusted food IDs
- Bounded serving recommendations

**Automated Verification:**
- Recommendation engine tests: 27/27 passed
- Isolated recommendation API tests: 10/10 passed
- Full API suite: 105/105 passed with `--test-concurrency=1`
- API and mobile type-checks passed
- Mobile tests: 17/17 passed (the existing mobile test suite, not dedicated recommendation-screen tests)
- `git diff --check` passed

**Physical Android Verification:**
- ✅ Manually tested on a physical Android device — all Stage 6 recommendation flows confirmed working

**Acceptance Criteria (met):**
- ✅ Recommendations respect calorie and macro targets from Stage 2
- ✅ Recommendations only use foods present in the validated food database
- ✅ The deterministic engine produces valid recommendations with no AI configured or reachable
- ✅ No AI call or secret is exposed to the mobile app
- ✅ Tests cover deterministic recommendation logic, validation, and target adherence
- ✅ Physical Android device testing — PASS

**Deferred Improvements / Future Maintenance:**

The following are NOT unfinished Stage 6 requirements. Stage 6 is complete and verified; these are separate, future maintenance tasks tracked for later work:
- **API test isolation (known issue, NOT fixed):** The default parallel API test command can fail intermittently because `apps/api/src/meal.test.ts` performs unscoped cleanup (`DELETE FROM user_profiles`, `DELETE FROM meal_entries`), allowing parallel test files to interfere with each other's test data. The serial full API suite passes with `--test-concurrency=1`. This is a test-isolation issue, not a Stage 6 recommendation implementation defect. Fix it so the default parallel test command is reliable.
- **Dedicated mobile tests:** Add dedicated mobile tests for recommendation screens and client behavior.
- **Recommendation-list UI/UX refinements:** Refine the recommendation-list UI/UX based on actual usage.
- **Recommendation tuning:** Tune recommendation scoring, variety, and usefulness based on testing feedback.

**Note on AI explanation:** The optional Gemini AI explanation layer is intentionally NOT part of Stage 6 and remains deferred. Stage 6 is complete with the deterministic engine only; no Gemini integration was introduced.

**Next Stage:** Stage 7 — Single-Day Meal Planning

---

### Stage 7 — Single-Day Meal Planning (COMPLETE)

**Status:** ✅ COMPLETE — implementation, automated verification, and user-performed physical Android validation passed

**Goal:** Let a user plan a single day of meals (Breakfast, Lunch, Dinner, Snacks) using available groceries and Stage 6 recommendations.

**Dependencies:** Stages 5 (grocery inventory), 6 (recommendations)

**Scope:**
- Single-day plan model (not multi-week planning)
- Assign recommended or user-chosen foods to meal types for one day
- Show the day's projected nutrition against Stage 2 targets
- Persist the plan so it can be reviewed and adjusted
- Support standard servings and food-specific gram/millilitre quantities where the food record provides those units

**Serving-size data model:**
- `foods.serving_size` and `foods.serving_unit` define the food's canonical per-serving amount and unit.
- Meal-plan items persist fractional `servings` as `DECIMAL(12,4)`; physical quantity is derived as `servings × serving_size` in that same food-specific unit.
- Mobile quantity entry can use servings or the food's own `g`/`ml` unit. No gram-to-millilitre conversion is performed; unsupported units remain servings-only.
- The backend calculates planned nutrition from the food record and persisted servings, accumulates without intermediate rounding, and rounds final daily totals to two decimals.

**Stage 7 implementation tasks:**
- ✅ Food-data quality validation and generated-test-record exclusion from user-facing food search and recommendations; existing database records preserved for manual review.
- ✅ Standard-serving and food-specific `g`/`ml` entry, display, conversion, and serving-precision migration.
- ✅ Deterministic adaptive recommendation quantities using food category, serving density/size, and remaining nutrition budgets.
- ✅ API/mobile regression coverage, TypeScript checks, database migration verification, and Android Expo bundle verification.
- ✅ User-performed physical Android validation: 13/13 test cases passed, covering food search/generated fixture filtering, serving conversion, add/edit/remove, meal categories, adaptive recommendations, recommendation add, duplicate items, date isolation, persistence, and invalid quantities.
- 📝 Future improvement: the 68 curated seed-food nutrition records still require source-based manual review; their values were not changed during Stage 7.

**Acceptance Criteria:**
- A user can create, edit, and delete a single-day plan
- The plan references only foods in the food database
- Projected daily nutrition is calculated server-side and displayed against Stage 2 targets
- Plans are isolated per user
- Tests cover plan CRUD, nutrition projection, user isolation, serving conversions, food validation, and adaptive recommendation quantities
- User-performed physical Android flows pass (13/13 test cases)

**Next Stage:** Stage 8 — Smart Grocery List

---

### Stage 8 — Smart Grocery List (COMPLETE)

**Status:** ✅ COMPLETE — IMPLEMENTATION, AUTOMATED VERIFICATION, AND PHYSICAL ANDROID VALIDATION PASSED

**Goal:** Generate a snapshot shopping list by comparing a selected day's meal-plan requirements with the user's linked grocery inventory, then add user-confirmed received quantities to inventory exactly once.

**Dependencies:** Stages 5 (grocery inventory), 7 (single-day planning)

**Completed Tasks:**
- ✅ 8.1 Inventory food search/linking, linked-food validation, free-text item support, and conservative unit alias comparison.
- ✅ 8.2 Extracted meal-plan quantities from Stage 7 servings and food serving sizes, aggregating by food ID and compatible unit.
- ✅ 8.3 Exact food-ID matching and conservative unit compatibility; no name matching or cross-unit conversion.
- ✅ 8.4 Deterministic inventory comparison with explicit missing, partial, fully available, and unresolved states.
- ✅ 8.5 Authenticated preview and snapshot generation; manual items are preserved and historical generations remain available.
- ✅ 8.6 Actual-quantity purchase confirmation, transactionally applied to inventory with database-enforced duplicate protection.
- ✅ 8.7 Automated integration, regression, isolation, precision, snapshot, and concurrent-purchase verification.

**Workflow Details:**
- Manual shopping-list items remain independent from generated items and are preserved during regeneration.
- Checking a manual item is distinct from confirming purchase of a generated item.
- Purchase confirmation records the actual received quantity and adds that quantity to linked inventory exactly once.
- Generation covers a single selected day. Existing snapshots remain unchanged until the user explicitly regenerates.

**API:**
- `POST /api/shopping-list/preview` — Read-only preview for a selected `plan_date`.
- `POST /api/shopping-list/generations` — Recalculate and persist an immutable generation snapshot.
- `GET /api/shopping-list` — Return manual rows and the latest generated snapshot.
- `GET /api/shopping-list/generations` and `GET /api/shopping-list/generations/:generationId` — List and retrieve retained history.
- `POST /api/shopping-list/:id/purchase` — Add the actual received quantity to linked inventory once.
- Existing manual CRUD remains under `/api/shopping-list`.

**Database:**
- Migrations `009_shopping_list_generations.sql` and `010_shopping_list_purchases.sql` are applied in the local development database.
- Generation metadata and generated-row links are additive; existing shopping-list row IDs remain intact and existing rows remain manual.
- Inventory quantity precision was widened without changing existing numeric values. A unique purchase record per generated row protects against repeat and concurrent requests.

**Automated Verification:**
- Full serial API suite: 189/189 passed, including the final linked `Gm` inventory unit regression.
- Full mobile suite: 50/50 passed (no mobile code changed after this suite run).
- API and mobile TypeScript checks passed.
- Android Expo bundle export passed.
- Migrations 001–010 verified as applied in the local development database.
- `git diff --check` passed.

**Physical Android Validation:**
The user performed the physical Android testing. All nine executed tests passed:

| # | Test | Result |
|---|---|---|
| 1 | Inventory food linking and unit validation | PASS |
| 2 | Meal-plan requirement extraction | PASS |
| 3 | Shopping-list preview calculations | PASS |
| 4 | Unresolved inventory handling | PASS |
| 5 | Snapshot generation and manual-item preservation | PASS |
| 6 | Snapshot immutability and regeneration | PASS |
| 7 | Purchase with actual received quantity | PASS |
| 8 | Duplicate purchase prevention | PASS |
| 9 | Persistence after app restart | PASS |
| 10 | Two-account isolation | NOT TESTED — automated user-scoping/security verification passed; physical two-account validation remains optional follow-up. |

User-provided screenshots documented preview quantities, inventory deductions for Chicken Breast, Milk, Almonds, and White Rice, generated missing-quantity rows, purchase confirmation, and the purchased state showing actual received quantity.

**Known Limitations:**
- Unlinked inventory cannot be automatically matched or deducted.
- Unsupported or incompatible linked units remain unresolved.
- No gram-to-kilogram or gram-to-millilitre conversion is performed.
- Matching uses exact food IDs; fuzzy or food-name matching is not supported.
- Shopping-list generation is single-day and snapshots change only through explicit regeneration.
- Physical two-account isolation was not tested; automated user-scoping/security verification passed.

**Acceptance Criteria:**
- Meal-plan requirements aggregate from canonical serving quantities and inventory subtraction uses exact food IDs and compatible units only.
- Preview is read-only; explicit generation creates a stable snapshot and preserves manual rows and history.
- Purchases require actual received quantity and update inventory exactly once, including on concurrent retries.
- API/mobile automated verification and the nine executed user-performed physical Android tests pass.
- Two-account physical isolation remains not tested; automated user-scoping/security verification passes.

**Next Stage:** Stage 9 — MVP Verification, Security, Documentation

---

### Stage 9 — MVP Verification, Security, Documentation (PLANNED)

**Status:** 📋 PLANNED

**Goal:** Verify the complete MVP end-to-end, harden security, and finalize documentation before release.

**Dependencies:** Stages 6, 7, 8

**Scope:**
- Full end-to-end verification of the MVP flow on a physical device
- Security review: auth, token handling, input validation, error responses, secrets
- Performance and error-handling pass across all API endpoints
- Finalize README, API documentation, and this roadmap
- Confirm all tests pass and type-checking is clean

**Acceptance Criteria:**
- Complete MVP flow works on a physical Android device
- No secrets or credentials are exposed in responses or logs
- All automated tests pass (npm run test across API and mobile)
- TypeScript compilation passes for the API (npm run type-check in apps/api)
- Mobile TypeScript type-check must pass (npm run type-check in apps/mobile); no unresolved TypeScript errors should remain before release
- Documentation reflects the implemented system

**Next Stage:** Stage 10 — Final Release and Demonstration

---

### Stage 10 — Final Release and Demonstration (PLANNED)

**Status:** 📋 PLANNED

**Goal:** Prepare the MVP for release and produce a working demonstration.

**Dependencies:** Stage 9

**Scope:**
- Deployment readiness (simple, maintainable deployment per Architectural Principle 7)
- Release checklist and versioning
- Demonstration script covering the full MVP flow
- Final sign-off on the MVP

**Acceptance Criteria:**
- MVP is deployable and demonstrable end-to-end
- Release checklist completed
- Demonstration covers: auth, profile, food search, meal logging, grocery inventory, recommendations, planning, and smart grocery list

---

## Post-MVP / Deferred Features

The following features were previously tracked as roadmap stages but are **not** part of the MVP. They are deferred and may be scheduled after the MVP is released.

### Push Notifications (Deferred)

**Goal:** Notify users about relevant events such as expiring groceries and planned meals.

**Scope:**
- Push notification infrastructure (Expo Notifications or equivalent)
- Triggers for expiring/expired grocery items (Stage 5 data)
- Triggers for upcoming planned meals (Stage 7 data)
- User notification preferences

**Notes:** Requires device token management, a notification service, and user opt-in. Deferred to keep the MVP focused.

### Dashboard & Analytics (Deferred)

**Goal:** Provide a summary dashboard and analytics over the user's nutrition and grocery data.

**Scope:**
- Daily/weekly nutrition summary against Stage 2 targets
- Trends over time (calories, macros, meal consistency)
- Grocery usage and waste insights (e.g., items that expired before use)
- Charts and visual summaries in the mobile app

**Notes:** Depends on stable data from Stages 4, 5, and 7. Deferred to keep the MVP focused.

---



## Implementation Guidelines for Future Codex Sessions

### Every Implementation Task Must:

1. **Identify Current Stage**
   - Read this roadmap
   - Determine which stage is being implemented
   - Confirm scope is limited to that stage

2. **Inspect Repository**
   - Check current state of code
   - Verify previous stages are complete
   - Identify what needs to be built

3. **Implement Only Requested Scope**
   - Do not skip ahead to future stages
   - Do not add features from other stages
   - Focus narrowly on stage requirements

4. **Verify**
   - Run tests
   - Run type checks
   - Test the actual functionality
   - Confirm no regressions

5. **Report**
   - List files changed
   - Describe what was implemented
   - Report test results
   - Do NOT claim next stage is ready until explicitly instructed

### Do NOT:

- Implement multiple stages in one task
- Skip stages out of order
- Begin a new stage without explicit user instruction
- Add features beyond the current stage scope
- Modify this roadmap without user direction

### Do:

- Read this roadmap at the start of every task
- Ask questions if scope is unclear
- Report blockers that prevent the stage
- Suggest architectural improvements if they align with principles
- Maintain code quality and testing standards

---

## Current Project Status

**SmartMeal Stage 0 — Foundation:** ✅ COMPLETE & VERIFIED
**SmartMeal Stage 1 — Authentication:** ✅ COMPLETE & VERIFIED
**SmartMeal Stage 2 — User Profile & Nutrition Engine:** ✅ COMPLETE & VERIFIED
**SmartMeal Stage 3 — Food Database & Search:** ✅ COMPLETE & VERIFIED
**SmartMeal Stage 4 — Meal Tracking & Daily Nutrition:** ✅ COMPLETE & VERIFIED
**SmartMeal Stage 5 — Grocery Inventory & Shopping List:** ✅ COMPLETE & VERIFIED
**SmartMeal Stage 6 — Deterministic Meal Recommendation Engine:** ✅ COMPLETE & VERIFIED

**Completed Features:**
- npm workspaces monorepo
- Expo SDK 57 mobile application
- Fastify API with health endpoints
- PostgreSQL via Docker Compose
- User registration, login, logout
- JWT authentication with refresh token rotation
- Secure token storage in mobile app
- User profiles with nutrition calculations
- Deterministic BMR/TDEE/macro calculations
- Profile creation, retrieval, and update endpoints
- Mobile UI for profile management
- Food database with 13 categories and 67 curated foods
- Food search with pagination
- Food detail display with full nutrition info
- Category browsing
- Meal logging with quantity scaling
- Daily nutrition summary (consumed, target, remaining)
- Grocery inventory with expiry tracking
- Shopping list management
- Deterministic meal recommendation engine (backend-only, no external AI dependency)
- Recommendation service, authenticated API route, and mobile recommendation screens
- 34 passing tests covering auth, nutrition, and meal tracking (as reported at Stage 4 completion), plus grocery inventory and shopping list tests, plus Stage 6 recommendation engine (27/27), isolated recommendation API (10/10), and mobile (17/17) tests
- Full TypeScript type safety
- No regressions in Stage 1A, Stage 2, or Stage 3

**Current Development Status:**
- All Stage 6 requirements implemented and verified (implementation, automated tests, and physical Android device testing)
- Stage 7 is complete following automated verification and user-performed physical Android validation (13/13 passed)
- Stage 7 API tests pass (157/157), mobile tests pass (47/47), API/mobile TypeScript checks pass, and Expo Android bundling passes
- Stage 7 serving/data migration 008 is applied in the local development database
- Source-based manual review of the 68 curated seed-food nutrition records remains a future improvement
- Stage 8 is complete: the full serial API suite passes (189/189), the last full mobile suite passed (50/50), API/mobile type checks and Android Expo bundle pass, migrations 009–010 are applied locally, and the user reports 9/9 executed physical Android tests passed
- Physical two-account isolation was not tested; automated user-scoping/security verification passed
- No breaking changes to Stage 1, Stage 2, Stage 3, Stage 4, or Stage 5

**Next Stage:** Stage 9 — MVP Verification, Security, Documentation

**What to do next:** Stage 8 is closed. Stage 9 remains planned and was not started as part of this closure task.

---

## Additional Resources

- Architecture documentation: `docs/README.md`
- Stage 0 setup guide: `README.md`
- Database schema: migrations in `apps/api/db/migrations/`
- API endpoints:
  - Auth: `apps/api/src/authRoutes.ts`
  - Profile: `apps/api/src/profileRoutes.ts`
  - Food: `apps/api/src/foodRoutes.ts`
- Services:
  - Food: `apps/api/src/foodService.ts`
  - Profile: `apps/api/src/profileService.ts`
  - Auth: `apps/api/src/authService.ts`
- Nutrition engine: `apps/api/src/nutrition.ts`
- Mobile screens:
  - Profile: `apps/mobile/src/ProfileScreens.tsx`
  - Food: `apps/mobile/src/FoodScreens.tsx`
- Mobile clients:
  - Profile: `apps/mobile/src/profileClient.ts`
  - Food: `apps/mobile/src/foodClient.ts`
  - Auth: `apps/mobile/src/authClient.ts`
