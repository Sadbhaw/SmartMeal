# SmartMeal technical guide

[Local setup](../README.md) · [Scope and verification](PROJECT_STATUS.md) · [Route reference](#18-api-endpoint-reference)

## 1. System overview

A phone runs the Expo client. A single Fastify process serves JSON over HTTP in development and accesses PostgreSQL through a connection pool. The client never connects directly to PostgreSQL. The [README diagram](../README.md#architecture) shows these boundaries.

## 2. Architectural principles

- The server owns target calculations, nutrient totals, ranking and stock changes. The client handles input, presentation and navigation.
- Keep consumed meals, planned meals and received groceries separate. A plan projects nutrition. A log records intake. A confirmed purchase updates stock.
- Use authenticated user identity for personal records, stable food IDs for matching and explicit dates for daily operations. Preserve historical snapshots instead of rewriting them.

## 3. Verified stack

| Layer | Versions at consolidation |
| --- | --- |
| Mobile | React 19.2.3, React Native 0.86.3, Expo 57.0.31, SecureStore 57.0.4, TypeScript 6.0.3 |
| Server | Fastify 5.12.5, pg 8.23.1, jsonwebtoken 9.0.3, argon2 0.45.1, TypeScript 5.9.3 |
| Storage | Compose image `postgres:16-alpine`, persistent named volume, host loopback port 5432 |
| Local tools observed | Node.js 24.13.0, npm 11.21.0, Docker 29.10.1, Compose 5.8.1 |

Versions reflect the [lockfile](../package-lock.json), [Compose definition](../compose.yaml) and local tools. The image tag does not establish the running server's patch version.

## 4. Monorepo organization

The [root manifest](../package.json) runs npm workspaces under `apps/*` and reserves `packages/*` for shared packages. The two active workspaces are [@smartmeal/mobile](../apps/mobile/package.json) and [@smartmeal/api](../apps/api/package.json). Each owns its TypeScript configuration, dependencies and colocated tests. No shared package is tracked.

## 5. Mobile architecture

[App.tsx](../apps/mobile/src/App.tsx) loads four Cabinet Grotesk weights, switches between authentication and main flows, and tracks the active screen and visited tabs. Home, Meals, Plan, Groceries and Profile share navigation. The Plan add-food flow keeps its own selection context. Standalone search and detail have separate screen states.

`AuthContext.tsx` manages session state. Domain clients handle REST requests. The [authenticated request helper](../apps/mobile/src/authenticatedRequest.ts) shares an in-flight refresh across callers using that helper. Presentation and quantity helpers can be tested without a device. Keep the font files and [license](../apps/mobile/assets/fonts/CabinetGrotesk-FFL.txt) together.

## 6. Backend architecture

[Server startup](../apps/api/src/index.ts) reads process variables, creates a `pg` pool, configures Fastify and CORS, runs migrations, registers domain routes and starts listening. Route handlers parse requests and call services using parameterized SQL. Pure modules handle calculations such as nutrition, meal projections, ranking and shopping comparisons. No separate ranking service or model deployment is required.

## 7. Database and migrations

The [runner](../apps/api/db/migrate.ts) creates a `migrations` ledger if needed, sorts SQL filenames, skips recorded names and records each successful script. Inspect the target environment before startup. File presence alone cannot confirm deployment.

| [Migration](../apps/api/db/migrations/) | Data and relationships |
| --- | --- |
| 001–002 | `users` own `refresh_tokens` and a `user_profiles` row with calculation inputs and targets. |
| 003–004 | `foods` belong to `food_categories`. User `meal_entries` reference foods and `meal_types` and store scaled intake. |
| 005 | `grocery_items` track stock. `shopping_list_items` hold list entries. |
| 006–008 | `meal_plans` group `meal_plan_items` by user and date. Later scripts add item update timestamps and refine serving precision and food quality. |
| 009–010 | `shopping_list_generations` group generated rows. `shopping_list_purchases` links a generated row to inventory with a unique shopping item ID. |
| 011 | `goal_catalog`, `user_goals` and `nutrition_target_snapshots` preserve goal and target history. Adds lifestyle types and user values, recommendation contexts and feedback, consent events, onboarding and section progress, plus the two retired tables. |
| 012 | Strengthens goal and feedback constraints, validates corrections and snapshot succession, and protects append-only histories including consent and feedback. |

`body_measurements` and `food_preferences` remain dormant. No active tracking routes or ranking dependency remain. Foreign keys and triggers can still restrict deletion. Any future cleanup requires separate approval, a retention/export decision, dependency review, a restore rehearsal and a forward migration on an isolated copy. Never rewrite applied migrations.

## 8. Authentication and sessions

Registration accepts email and a password of at least eight characters. [Auth primitives](../apps/api/src/auth.ts) use Argon2id, signed JWT access tokens and 32 random bytes for opaque refresh tokens. PostgreSQL stores SHA-256 refresh hashes, expiry, family and revocation metadata. Defaults are 15 minutes for access and 30 days for refresh.

The client stores tokens in SecureStore. Protected routes verify the bearer token and derive user ID from its subject. Refresh checks expiry and revocation, revokes the previous token and rotates within the family. Reuse of a revoked token triggers family revocation. Logout revokes a matching family when a refresh token is supplied. An issued JWT can remain valid until expiry. See the [security review items](#22-security-design-and-known-limitations).

## 9. Profile and targets

Nutrition setup is optional. A complete profile supplies `age`, `gender`, `height_cm`, `weight_kg`, `activity_level` and `goal`. Edits merge supplied fields with stored values before validation and recalculation. The goal service accepts primary nutrition assignments and coordinates changes under row locks. Secondary assignments are unsupported.

[Target snapshots](../apps/api/src/nutritionTargetService.ts) record changes and can supersede unverified legacy data on validated profile save. Current lookup requires an active primary goal. Daily lookup selects the latest snapshot before the next UTC midnight, ordered by effective time then ID descending. History filters use inclusive UTC dates. A summary can report `verified`, `unverified_legacy` or `unavailable`. Do not substitute today's targets for missing history.

## 10. Nutrition calculations

[The calculator](../apps/api/src/nutrition.ts) uses weight W in kg, height H in cm and age A in years. These are estimates.

1. Mifflin–St Jeor BMR in kcal/day = `10W + 6.25H − 5A + k`. The code uses +5 for `male` and −161 for both `female` and `other`. The latter is a shared formula branch requiring domain review.
2. TDEE = BMR × activity factor. In order, `sedentary` 1.2, `lightly_active` 1.375, `moderately_active` 1.55, `very_active` 1.725 and `extra_active` 1.9.
3. Target calories C = TDEE − 300 for `weight_loss`, TDEE for `maintenance`, or TDEE + 300 for `muscle_gain`.
4. Protein P = 1.6W grams for loss or maintenance and 1.8W for gain. Fat = `0.25C / 9` grams. Carbohydrates = `max(0, (C − 4P − 0.25C) / 4)` grams.

BMR, TDEE and calorie targets are rounded to two decimals at each step. Macro outputs round to two decimals after allocating calories.

## 11. Food database and units

[Catalog search](../apps/api/src/foodService.ts) joins categories, filters names with case-insensitive substring matching and supports category, limit and offset. A food has a serving size, unit and per-serving nutrients. A 50 g portion of a 100 g serving represents 0.5 servings. Plan entry supports the food's own g or ml basis where available. There is no general mass-to-volume conversion. Catalog rows require source review. Do not assume fixture-like names are filtered.

## 12. Meal tracking

[MealService](../apps/api/src/mealService.ts) scales each nutrient by `quantity_value / serving_size` and rounds entry values to two decimals. Supply the food's own quantity unit because the arithmetic does not convert arbitrary units. The date summary aggregates consumed values and compares them with the effective target. Editing consumption is independent of planning.

## 13. Deterministic recommendations

[RecommendationService](../apps/api/src/recommendationService.ts) loads the dated summary, paged catalog and inventory. A verified target is required. The [engine](../apps/api/src/recommendationEngine.ts) derives remaining budgets from logged intake. It returns no candidates when calories are exhausted and excludes foods that cannot fit a half serving within remaining calories, protein, carbohydrate and fat.

- Aim for 20% of remaining calories, bounded to 150–400 kcal. Limit by available calories, category, energy density, 250 g/ml where applicable and 40% of each remaining macro budget for nutrients present. Round down in half-serving steps with a floor of 0.5 and ceiling of 4. The minimum can override soft caps.
- Score = `100 × calorie fit + 50 × protein density score + 25 × macro balance + 10 × fiber density score + 20 × inventory match`. Fit is the fraction of remaining calories filled, capped at one. Protein and fiber per calorie are normalized against candidate maxima. Balance rewards proximity to the target macro energy split. The binary inventory bonus uses linked food IDs and does not certify sufficient stock.
- Sort by rounded score descending, per-serving protein descending, per-serving calories ascending, name then ID ascending. Results include suggested servings and quantity. Each returned recommendation gets a stored context ID for feedback, so this GET can write history. Feedback does not train a model.

## 14. Daily planning

A selected date has breakfast, lunch, dinner and snack slots. The client converts quantities to fractional servings. The server persists `DECIMAL(12,4)` servings, scales food data, sums unrounded projections and rounds daily totals to two decimals. Adding an item does not log intake. See [plan calculations](../apps/api/src/mealPlanNutrition.ts).

## 15. Grocery inventory

Inventory accepts a name, quantity and unit with optional food link, expiry date and notes. Free-text entries stay visible but cannot offset a particular food by name. [Unit normalization](../apps/api/src/groceryUnits.ts) recognizes spelling and case aliases for g, ml, kg, l, piece and serving. It does not convert kg to g or l to ml.

## 16. Smart shopping lists

The service aggregates `servings × serving_size` by food ID and compatible unit for one day. [Comparison](../apps/api/src/shoppingComparison.ts) calculates `max(required − compatible stock, 0)` for resolved rows. Results distinguish missing, partially available, fully available and unresolved quantities. Incompatible or unsupported units can require manual review.

Preview uses a read-only repeatable-read transaction. Resolve incompatible rows before generating. Generation recalculates and saves a snapshot. The list shows manual rows and the latest generation. Previous generations remain accessible. Regenerate explicitly after stock or plan edits.

## 17. Purchase synchronization

[Purchase confirmation](../apps/api/src/smartShoppingListService.ts) locks the user's generated row, checks for a prior receipt and validates the unit and positive received quantity (up to six decimal places). It increments matching inventory or creates a linked row, then records the purchase in the same transaction. A repeat can return `already_purchased`. The unique item constraint guards against duplicate receipts. Checking a manual row never performs this operation. Live concurrency verification remains pending.

## 18. API endpoint reference

The 54 method and path combinations below come from [registered handlers](../apps/api/src/). Use JSON bodies, calendar dates in `YYYY-MM-DD` and `Authorization: Bearer <access_token>` for protected operations. Health, food reads, registration, login and refresh do not require an access JWT. Refresh requires its own token. All other routes require authentication. Some personalization contracts are backend-only.

| Method | Path | Request or result |
| --- | --- | --- |
| POST | `/api/auth/register` | Email and password, returns session tokens |
| POST | `/api/auth/login` | Email and password, returns session tokens |
| POST | `/api/auth/refresh` | Rotate with refresh_token |
| GET | `/api/auth/me` | Current identity |
| POST | `/api/auth/logout` | Supply refresh_token to revoke the family |
| GET | `/api/foods/categories` | Category list |
| GET | `/api/foods` | Search with q, category, limit, offset |
| GET | `/api/foods/:id` | Food detail |
| GET | `/api/foods/category/:categoryId` | Browse by category |
| GET, POST | `/api/grocery/inventory` | List or create stock as in §15 using name, quantity_value, quantity_unit, optional food_id, expiry_date, notes |
| GET, PUT, DELETE | `/api/grocery/inventory/:id` | Read, replace or delete one stock row |
| GET | `/api/meal-plan/:date` | Plan and projection |
| POST | `/api/meal-plan/:date/items` | Add food_id, meal_type and servings |
| PUT, DELETE | `/api/meal-plan/:date/items/:itemId` | Change one or more item fields or remove item |
| GET | `/api/meals/types` | Meal type IDs |
| POST, GET | `/api/meals` | Read by date or log food_id, meal_type_id, quantity_value, quantity_unit, logged_date and optional logged_time |
| GET | `/api/meals/summary` | Consumed, target and remaining by date |
| GET, PUT, DELETE | `/api/meals/:id` | Read, update with the meal fields or delete |
| GET, POST | `/api/profile/goals` | List or assign goal_code with goal_category nutrition and assignment_type primary |
| PATCH | `/api/profile/goals/:id/status` | Request a lifecycle status change |
| POST | `/api/profile/goals/:id/make-primary` | Promote eligible assignment |
| GET | `/api/profile/targets/current` | Current target state |
| GET | `/api/profile/targets/history` | Snapshots with optional from and to |
| GET, PUT | `/api/profile/lifestyle` | Read or set preferences array |
| GET | `/api/profile/consents` | Consent state |
| POST | `/api/profile/consents/events` | Append purpose_code, policy_version, event_type, source_code and optional provenance |
| GET, PUT | `/api/profile/onboarding` | Read or save flow_code, flow_version, current_stage, status and sections |
| POST | `/api/recommendation-feedback` | Submit context_id and feedback_code |
| POST | `/api/recommendation-feedback/:id/withdraw` | Record withdrawal |
| POST, GET, PUT | `/api/profile` | Read, create or update §9 inputs |
| GET | `/api/recommendations` | Ranked foods and remaining targets by date |
| POST | `/api/shopping-list/preview` | Preview using plan_date |
| POST, GET | `/api/shopping-list/generations` | List history or generate using plan_date |
| GET | `/api/shopping-list/generations/:generationId` | Read retained snapshot |
| POST | `/api/shopping-list/:id/purchase` | Confirm received_quantity and unit |
| GET, POST | `/api/shopping-list` | Read current list or add manual name with optional quantity_value, quantity_unit and is_checked |
| PUT, DELETE | `/api/shopping-list/:id` | Update or remove manual item |
| GET | `/health` | Process liveness |
| GET | `/health/ready` | Database readiness |

## 19. Validation and error handling

Profile validation requires positive finite age, height and weight below 150 years, 300 cm and 600 kg respectively, plus supported enum values. Plan servings must be positive and fit four decimal places. Catalog search defaults to 50 rows with a maximum of 100. [Personalization contracts](../apps/api/src/personalizationContracts.ts) validate allowed fields and request shapes.

Check HTTP status before interpreting a response. Common cases include 400 invalid input, 401 invalid session, 404 missing record, 409 conflict and 500 server error. Many handlers use `status` with `data` or `message`. Recommendations use `success` with `data` or `error`. Auth returns token fields at the top level. Readiness returns 503 on database failure.

## 20. Development environment

Follow [Windows setup](../README.md#local-setup-on-windows) and the [environment template](../.env.example). Keep `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_NAME` and `DB_PASSWORD` consistent between Compose and the API. Compose initializes credentials on a fresh volume. Editing the template does not reset an existing database.

`API_HOST` and `API_PORT` control binding. `CORS_ORIGIN` controls browser origin handling. Configure `JWT_SECRET`, `JWT_EXPIRE`, `REFRESH_TOKEN_EXPIRE` and `NODE_ENV` in the API process. Set only the public API origin in `EXPO_PUBLIC_API_URL` for mobile. Restart Expo after changing it. Never put credentials in client configuration.

## 21. Testing architecture and commands

Run from the repository root. The selected API unit files cover pure logic, static schema checks, guard behavior and simulated routes. Mobile tests exercise clients, state and presentation helpers. Neither suite substitutes for a physical device or a live PostgreSQL server.

```powershell
npm run type-check --workspace=@smartmeal/api
npm run type-check --workspace=@smartmeal/mobile
npm run test:unit --workspace=@smartmeal/api
npm test --workspace=@smartmeal/mobile
```

### PostgreSQL integration runbook

Root `npm test` and the default API test script include integration tests. They are separate from the baseline above.

1. An operator must provision a fresh disposable PostgreSQL server and database for one run. Use `smartmeal_test` or `smartmeal_pN_test` with N a positive integer. Optional underscore-separated lowercase alphanumeric suffixes are allowed. Never use development or production storage.
2. Independently record `inet_server_addr()` and `inet_server_port()` for that server. Only on the disposable database, set its database comment to exactly `smartmeal:disposable-test-database:v1`. The marker alone cannot prove disposability.
3. Set `SMARTMEAL_TEST_DATABASE_URL` to that database URL and `SMARTMEAL_TEST_DATABASE_SERVER_ID` to the recorded `address:port` (bracket IPv6 addresses). Application `DB_*` and `DATABASE_URL` variables are not test configuration.
4. After the unit suite, run `npm run test:postgres --workspace=@smartmeal/api` only in that isolated environment. The [guard](../apps/api/src/testDatabase.ts) checks name, server identity and marker before migration preparation. Integration files run serially.
5. Record results and have the operator discard the entire disposable server. Fixtures remain by design. Do not bypass append-only triggers or delete individual histories to reuse the database.

## 22. Security design and known limitations

- Passwords and refresh tokens are hashed. Review signing-secret defaults and reject unsafe configuration before deployment. Local HTTP is for trusted development networks only. CORS does not authorize a user.
- Verify object ownership across accounts, logout token ownership, concurrent refresh, revocation and expiry. The logout handler looks up a supplied refresh hash without an explicit comparison to the requesting user's ID. Physical account switching covers only the observed UI path.
- Review logs and failure responses before exposure. Readiness can return database error text. Check input bounds, rate limits and transport configuration independently.
- Feedback references owned recommendation contexts. The retention period and safe archival policy are undecided. Consent records do not imply external model sharing. The catalog provides no allergy-safety guarantee.

## 23. Troubleshooting and maintenance

| Symptom | First checks |
| --- | --- |
| API never starts | Check the target database, `docker compose ps`, `npm run docker:logs` and startup migration errors. Inspect the ledger before retrying. |
| Phone cannot connect | Test the PC's LAN health URL from the phone. Check API binding, trusted firewall rules, Wi-Fi and the Expo origin variable. |
| No recommendations | Check the selected date, verified target, remaining macros and calorie budget. A validated profile save can verify legacy values. |
| Generation blocked | Resolve unsupported units and correct food links. Preview again before generating. |
| Purchase response interrupted | Refresh purchase and stock state before retrying the same generated row. |

When contracts change, update the route table, workspace tests and [verification record](PROJECT_STATUS.md) together. Keep the API and mobile versions aligned.
