# SmartMeal — Personalization Architecture Decisions (ADR)

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

**Status:** proposed decision review; no product-owner approvals are implied. **Scope:** architecture and product decisions only. No implementation performed.

Labels used throughout: **VERIFIED** = confirmed in inspected source; **RECOMMENDED** = proposed architecture; **UNVERIFIED** = not established by source inspection; **REQUIRES APPROVAL** = product/privacy/domain owner decision.

## 1. Executive summary

**VERIFIED** The current app has account authentication, a required single-row nutrition profile, current calculated targets, meal logging/summary, deterministic recommendations, dated meal plans, inventory and shopping lists. User-owned operations mostly derive `user_id` from the JWT and scope service queries. The current app bootstrap requires a nutrition profile before it displays the tab shell.

**VERIFIED** The current Profile Edit path is broken: the app toggles into `ProfileFormScreen`; that screen has no profile prop/prefill path and submits via `profileClient.createProfile`; backend create returns 409 for an existing profile. `profileClient.updateProfile` exists but is unused by the screen. Backend `PUT /api/profile` is typed partial but passes the submitted body to `validateProfile`, which requires every field. Exact code paths: `apps/mobile/src/App.tsx` (`handleEdit`, conditional profile form), `apps/mobile/src/ProfileScreens.tsx` (`ProfileFormScreen` submission), `apps/mobile/src/profileClient.ts` (`createProfile`/`updateProfile`), `apps/api/src/profileRoutes.ts` (`POST`/`PUT`), `apps/api/src/nutrition.ts` (`validateProfile`).

**RECOMMENDED** Make account creation independent of optional health information. Let users reach non-target features without a complete profile, show no fabricated targets, and gate only functions that truly require targets. Keep current calculation behavior until its input policy is reviewed. Use additive, versioned domain records, a server-assembled deterministic recommendation context, explicit purpose-specific consent, and a staged rollout.

**UNVERIFIED** No configured database or `migrations` ledger was inspected. Migrations 006–010 exist as untracked files in the inspected worktree; neither deployment nor commit status is established. No physical Android run was performed for this architecture review.

## 2. Verified current architecture

### Runtime and data flow

| Area | Verified behavior | Source |
|---|---|---|
| Account/auth | Register/login with email and password; Argon2id; JWT access token; hashed refresh tokens with rotation/family revocation; mobile SecureStore and refresh retry. | `apps/api/src/auth.ts`, `authService.ts`, `authRoutes.ts`, `middleware.ts`; `apps/mobile/src/authClient.ts`, `AuthContext.tsx` |
| Profile bootstrap | After auth, `App.tsx` fetches `GET /api/profile`; on 404 displays profile form; other errors also prevent normal app tab rendering. | `apps/mobile/src/App.tsx`; `profileClient.ts` |
| Profile/calculation | Required age, gender, height, weight, activity and one goal; current target outputs stored on same row. `nutrition.ts` uses Mifflin–St Jeor, fixed activity multipliers, ±300 kcal for three goals, protein 1.6/1.8 g/kg, fat at 25% calories and carbs as remainder. `other` uses same BMR branch as female. | migration `002_create_user_profiles.sql`; `profileRoutes.ts`, `profileService.ts`, `nutrition.ts` |
| Meals | Dated meals store computed nutrient snapshots; daily summary aggregates those values but joins current profile targets for any requested date. | migration `004_create_meal_tracking.sql`; `mealRoutes.ts`, `mealService.ts` |
| Recommendations | Protected date endpoint; service assembles current profile targets, same-day summary, full paginated catalog and user inventory. Pure engine applies calorie/macro feasibility and deterministic fit/protein/macro/fiber/inventory scoring. | `recommendationRoutes.ts`, `recommendationService.ts`, `recommendationEngine.ts` |
| Plans | One plan per user/date; plan item serving data; totals derive from catalog nutrition. User ownership on item edits/deletes is resolved through caller-owned plan. | migrations `006`–`008`; `mealPlanRoutes.ts`, `mealPlanService.ts`, `mealPlanNutrition.ts` |
| Food/inventory/shopping | Public catalog read endpoints; user-owned inventory; shopping list may be manual or generated from plans, with generation/purchase history. | migration `003`; migrations `005`, `009`, `010`; corresponding route/service modules |
| Mobile screens | Register/login, profile form/display, Home, Meals, Plan, Groceries, Recommendations; profile state and tabs held in `App.tsx`; no persisted onboarding progress. | `apps/mobile/src/AuthScreens.tsx`, `ProfileScreens.tsx`, `App.tsx`, feature screens/clients |

### Existing route inventory

- **VERIFIED** Auth: `POST /api/auth/register`, `/login`, `/refresh`, `/logout`; `GET /api/auth/me`.
- **VERIFIED** Profile: `POST`, `GET`, `PUT /api/profile`.
- **VERIFIED** Catalog: `GET /api/foods/categories`, `/api/foods`, `/api/foods/:id`, `/api/foods/category/:categoryId` (public).
- **VERIFIED** Meals: `GET /api/meals/types`, `POST/GET /api/meals`, `GET /api/meals/summary`, `GET/PUT/DELETE /api/meals/:id`.
- **VERIFIED** Plan: `GET /api/meal-plan/:date`, `POST /:date/items`, `PUT/DELETE /:date/items/:itemId`.
- **VERIFIED** Recommendation: `GET /api/recommendations?date=YYYY-MM-DD`.
- **VERIFIED** Inventory: `GET/POST /api/grocery/inventory`, `GET/PUT/DELETE /:id`.
- **VERIFIED** Shopping: `GET/POST /api/shopping-list`, `PUT/DELETE /:id`, preview/generation/list/detail/purchase endpoints under `/api/shopping-list`.

Most API validation is manual; shape interfaces do not alone validate runtime input. Success/error envelopes vary. User IDs are usually taken from middleware principal, not request bodies.

## 3. Confirmed gaps and verification conflicts

| Finding | Label and evidence |
|---|---|
| No goal assignment history, measurements history, target history, preferences, restriction/allergen model, lifestyle data, recommendation feedback, consent or onboarding state in migrations 001–010. | **VERIFIED** by migration/source inspection. |
| Existing schema needs all profile fields; current UI routes into profile form before showing app tabs. | **VERIFIED** `002`, `App.tsx`, `ProfileScreens.tsx`. This conflicts with allowing optional/incomplete target setup and requires an incomplete-state model. |
| Edit Profile calls create, does not prefill, and cannot update existing record; API partial PUT validator requires all fields. | **VERIFIED** exact paths in Executive Summary. Existing audit accurately described this. No contrary implementation found. |
| Historical meal summary uses current targets for any requested date, not targets effective on that date. Meal nutrient values themselves are stored snapshots. | **VERIFIED** `MealService.getDailyNutritionSummary` and `create/updateMealEntry`. |
| Restrictions cannot currently be reliably applied. Food catalog lacks verified ingredient/allergen coverage. | **VERIFIED** migrations 003/008 and recommendation input. Hard filtering now would be unjustified. |
| Migration files 006–010 and many source files are untracked in current worktree. | **VERIFIED** current Git status; deployment state is not implied. |
| Actual database schema, migration ledger, production data, secret/environment validity, route behavior against a running server. | **UNVERIFIED**; no DB/server inspection in this review. |
| Whether Android target supports current onboarding interaction or screen behavior. | **UNVERIFIED**; no physical device run. |

Existing tests include nutrition calculation/validation in `apps/api/src/profile.test.ts`, recommendation engine/service tests, meal/plan/shopping tests. **VERIFIED gap:** profile tests exercise `validateProfile` and calculator rather than the complete mobile edit flow; no `profileClient`/`ProfileScreens` edit regression test was found in the inspected mobile test files.

## 4. Decision table

| Decision | Recommended choice | Alternatives | Reason | Impact | Approval required? |
|---|---|---|---|---|---|
| What is required at registration? | **RECOMMENDED** Require only account credentials needed for auth; request no optional nutrition/personalization data at registration. | Collect complete profile during registration; allow anonymous use. | Separates account access from sensitive disclosure; matches progressive onboarding. | Auth contract remains stable; onboarding starts after account creation. | **REQUIRES APPROVAL** terms/privacy acceptance requirements and anonymous-use policy. |
| Enter app without complete nutrition profile? | **RECOMMENDED** Yes. Provide catalog browsing/search, meal logging, inventory and manual shopping. Show target-dependent panels as unavailable/setup-prompt; do not fabricate values. | Gate the whole app until complete; provide defaults. | Features already have non-target backend contracts; defaults would be invented. | App shell/bootstrap must support nullable profile. Meals summary already returns null targets when profile absent. | **REQUIRES APPROVAL** exact feature access and whether meal plan can be used without targets. |
| Which functions require targets? | **RECOMMENDED** Target display/comparison and current recommendation ranking require a valid target snapshot. Logging, catalog, inventory, manual list, and plan CRUD need not. | Gate all personalization/meal features. | Keep basic utility available; make target dependency explicit. | Home/Plan screens must tolerate no targets; recommendations return setup-required state, not fabricated values. | **REQUIRES APPROVAL** UX/product policy. |
| How represent incomplete setup? | **RECOMMENDED** Dedicated server-side onboarding state/version and section state, distinct from profile domain records. | Null-heavy profile row; client-only state; JSON blob only. | Resumes across devices and distinguishes skipped/unknown/none. | Add progress endpoint/table and app coordinator. | No, if approved direction is accepted; exact flow version is implementation detail. |
| Skip optional question semantics? | **RECOMMENDED** Store `not_asked/skipped/answered` (or equivalent); explicit “none” is an answer; skipping never grants consent. | Treat missing as none. | Prevents unsafe inference and false preference/consent. | Separate state from preference/restriction records. | No. |
| Identity vs body measurements? | **RECOMMENDED** Keep auth identity in `users`; optional display/profile settings separately; measurements as dated observations, not overwritten history. Initial source `user_reported`; corrections create superseding/corrected observation with reason/time, preserving audit. | Continue overwriting current fields only; immutable edit ledger. | Preserves trend and explains target changes while supporting corrections. | Add measurement table; compatibility projection may remain. | **REQUIRES APPROVAL** age representation (age-at-observation vs birth date), units and correction policy. |
| Targets and history? | **RECOMMENDED** Immutable target snapshots include calculation inputs/reference, goal, calculator/source version, output, effective timestamp and supersession. New calculations append; current pointer is explicit. | Overwrite profile targets; event-only history. | Reproducible, audit-friendly targets without changing past outputs. | Add snapshot service/table and temporary profile compatibility fields. | **REQUIRES APPROVAL** historical target semantics and target recalculation triggers. |
| Historical day summary rule? | **RECOMMENDED** Historical day uses target effective on that date; today uses current target. Meals retain their existing nutrient snapshots. | Always use today’s target; recalculate historical meal nutrition from latest catalog. | Makes historical comparisons stable and consistent with target history. | Update summary query/response and mobile labels. Legacy days without a snapshot must be marked unavailable/legacy; do not guess a target. | **REQUIRES APPROVAL** this is a product-visible reporting rule. |
| Goal taxonomy and secondary goals? | **RECOMMENDED** Model assignments separately with domain (`nutrition` vs future behavioral), code, primary/order, lifecycle/effective dates. Enable only existing three calculation codes initially. Exactly one active primary after essential setup. Secondary goals never change targets unless explicitly approved rule exists. Do not add new goal types in this ADR. | Store array in profile; let all goals influence formula; weighted blending. | Supports cardinality/history without hidden formula conflicts. | `user_goals` + catalog/check and one-primary constraint; migration maps existing goal to primary. | **REQUIRES APPROVAL** what secondary goal vocabulary to expose and priority UX. |
| Conflicting goals? | **RECOMMENDED** No averaging. Primary alone chooses existing target path. Keep conflicting secondary for display/ranking only if explicitly supported; prompt user if primary intent itself is ambiguous. | Weight/average goals; silently select latest. | Avoids unsupported nutrition logic. | Validation and clear UX; no target formula change. | **REQUIRES APPROVAL** conflict copy and whether conflicting assignments are allowed at all. |
| Preferences vs dietary pattern/restrictions? | **RECOMMENDED** Separate soft likes/dislikes and patterns from hard exclusions. Allergy/intolerance/religious/ethical/user exclusions are distinct typed reasons, and require explicit selection. | One generic “diet” field or one boolean per user. | Different semantics and consequences; user-defined exclusions can be represented without falsely treating preference as safety. | Separate tables/API semantics and recommendation context fields. | **REQUIRES APPROVAL** supported categories and terminology; religious/ethical category support is not yet approved. |
| Missing food safety metadata? | **RECOMMENDED** Unknown/unverified remains explicit unknown and is never rendered as safe. Do not enable allergy-safe filtering/claims until catalog coverage, provenance, update process, matching rules and review ownership are adequate. Any conservative exclusion policy needs review because it can yield zero results. | Assume missing means absent; filter only known allergens; fail closed for all unknown foods. | Catalog presently has no verified coverage; false reassurance is a material risk. | Food data work precedes restriction-driven ranking; safety notice and unknown behavior tests. | **REQUIRES APPROVAL** taxonomy, minimum coverage threshold, unknown policy and product claims. |
| Consent purposes? | **RECOMMENDED** Distinct purpose/versioned consent for optional sensitive personalization, restrictions where policy requires, research/analytics if introduced, and future AI/provider processing. Use explicit opt-in, granted/withdrawn times; app use is not AI consent. | One blanket consent; consent bundled with registration; implied consent. | User control and purpose limitation. | Add consent record/API/UI; enforce withdrawal in every dependent service. | **REQUIRES APPROVAL** privacy/legal text, purposes, retention and jurisdictions. |
| Recommendation context authority? | **RECOMMENDED** Backend assembles targets, consumption, goals, restrictions, preferences, inventory and feedback using JWT user identity. Mobile sends date/request options only, never authoritative user ID/targets/restrictions. | Mobile assembles context; accept target payload for convenience. | Server owns data, ensures cross-user isolation and consistent decisions. | New context service; pure engine gets normalized deterministic input. | No. |
| Profile information architecture? | **RECOMMENDED** Sections: essentials/setup status; current measurements/history; goals/targets; food preferences/restrictions; lifestyle; progress/feedback; privacy/consent; account/export/delete. Collect essential target inputs at setup; optional preference/restriction/lifestyle contextually or in settings; history/consent controls in profile settings. | Put every field in registration or one long form. | Progressive, resumable and allows clear user control. | Backend progress + mobile navigation; no visual design in this decision review. | **REQUIRES APPROVAL** exact initial questions and disclosure copy. |
| Defer AI? | **RECOMMENDED** Yes; current phase deterministic only. Any future provider sharing requires separate explicit consent and review. | Add AI recommendation/rationale now. | Approved direction explicitly defers AI; data model should not assume it. | No AI dependency or sharing fields required for P1. | No; already approved direction. |

## 5. Proposed domain model

Proposals are additive; all entities below remain recommendations until approved. Ownership means user FK and every API query must scope to authenticated user. Use composite user-parent FKs for child tables where practical.

| Entity | Purpose / important fields / relationships | Constraints, history and priority |
|---|---|---|
| `body_measurements` | User, observed time, entered values with units, source, created time, optional correction/supersedes link. Age should be age at observation unless a separate DOB decision is approved. | User FK/index `(user_id, observed_at DESC)`; positive/range checks aligned with approved input policy; corrections append and identify superseded record. **Required for reliable measurement history; P1.** |
| `user_goals` (+ goal catalog or constrained code) | User, goal code/domain, primary flag/order, lifecycle status, start/end, created/updated, optional provenance. Existing three goal codes are calculation-approved; no new codes assumed. | One active primary per user (partial unique); unique active rank if ordered; valid date/status checks; append transitions or audit events. Backfill legacy one as primary. **Required for multiple goals; P1.** |
| `nutrition_target_snapshots` | User; input/measurement references or immutable input snapshot; primary goal reference/code; BMR/maintenance/calories/macros; calculator/source version; effective/created time; reason and superseded link. | User/current indexes; at most one current snapshot; append-only historical outputs. Existing profile columns remain compatibility projection during rollout. **Required before historical-target semantics; P1.** |
| `food_preferences` | User, subject type/id (food/category/pattern), preference kind/value, optional strength/source/status/effective dates. | Unique active signal per user/subject/type; user scope. Soft ranking only; no safety meaning. **Defer until preference UX/ranking approved; can be P2.** |
| `user_restrictions` | User, type/code, scope (food/ingredient/category/pattern), active/unknown state, source/verification, optional severity, effective dates and consent reference as required by approved policy. | User ownership/index; avoid duplicate active restriction; append/update history intentionally; explicit none is a separate response/state, not a fake restriction row. **Schema can be P1; hard filtering deferred pending verified food data.** |
| Catalog ingredient/allergen metadata | Food ↔ ingredient/allergen/pattern terms; data source, verification/certainty, last reviewed/version, unknown coverage. | Catalog ownership, provenance/version and coverage audits; no “absence means safe.” **Required prerequisite to hard restriction matching; P1 data contract, population/review may be phased.** |
| `user_lifestyle_preferences` | User plus only typed settings with a current feature use (e.g., scheduling/planning constraints if approved). | User FK; avoid generic sensitive JSON; current values may be replaceable if no history need. **Defer until a specific feature consumes it.** |
| `recommendation_feedback` | User, recommendation/request context version, food ID, event such as shown/saved/dismissed/explicit feedback, time. | User FK/index by user/time; event idempotency key; retention; avoid copying sensitive context into event. **Defer until feedback UX and use are approved; P4.** |
| `user_consents` | User, purpose, policy version, status, granted/withdrawn time, channel/evidence reference. | Preserve immutable versions/events; current purpose state uniquely resolvable; no blanket consent. **Required before collecting/using optional sensitive personalization; P1.** |
| `onboarding_progress` | User, flow/version, stage, section states, updated time. | Unique current flow per user/version; idempotent writes; skipped differs from answered-none and consent. **Required for cross-device progressive flow; P1.** |

**VERIFIED reusable entities:** `users`, `user_profiles`, `foods`, `meal_entries`, `meal_plans/items`, `grocery_items`, shopping generations/purchases. Avoid duplicating their stable identifiers/data. **RECOMMENDED** keep `user_profiles` as a transitional read projection until all clients use new services; do not delete or rewrite legacy records.

## 6. Proposed API contracts and validation

Contracts are illustrative, not approved. All person-specific endpoints authenticate, derive user ID from principal, validate input at runtime, use consistent errors, and avoid leaking another account’s row existence.

| API proposal | Contract intent |
|---|---|
| `GET /api/profile` (compatible) | Return current profile if complete, target availability and onboarding section states. No fabricated defaults. Decide whether incomplete returns 200 with `targets:null` or existing 404 plus a separate status endpoint; prefer explicit 200 summary once compatibility allows. |
| `PATCH /api/profile` or full `PUT` | Define partial/full semantics and null/clear behavior. Validate merged complete calculator inputs before recalculation; never interpret omitted fields as zero/default. Current mobile edit can submit full prefetched values. |
| `GET/POST /api/profile/measurements` | List/create observations; server sets owner/time defaults; validated unit/ranges; corrections refer to prior entry. |
| `GET/POST/PATCH /api/profile/goals` | Read/create/change goal assignments and primary transition; validate catalog code/status/dates/order; primary switch atomic. Never accept target numbers as user-authoritative. |
| `GET /api/profile/targets` | Current target plus optional history, calculation version/source/effective time. Legacy version clearly `legacy_unversioned` when original version cannot be established. |
| `GET/PUT /api/profile/preferences`, `/restrictions`, `/lifestyle` | Separate soft preference vs hard restriction contracts; unknown/none/active explicit; metadata cannot imply safety. Lifestyle accepts only approved fields. |
| `GET/PATCH /api/profile/onboarding` | Flow version, current stage and section states; idempotent state saves; skipped optional sections distinct from explicit none/consent. |
| `GET/POST /api/profile/consents`, `POST /api/profile/consents/:purpose/withdraw` | Purpose and policy version; explicit status/grant/withdraw time; versioned immutable audit. No implied AI consent. |
| Export/delete endpoints | Authenticated export (possibly async) and account deletion workflow; confirmation/re-auth/retention policy required. Not present today. |
| Existing `GET /api/recommendations?date=` | Backend context assembly; preserve existing response fields during rollout. Add deterministic reason/context version as needed, not raw sensitive inputs. Mobile may send date, not user ID or target/restriction authority. |

**RECOMMENDED validation:** Fastify JSON Schema or equivalent runtime schemas for body/query/params; strict finite numeric and real-calendar-date checks; enum allowlists; text length/unit checks; explicit unknown/null semantics; idempotency/concurrency control for primary transitions and event writes; automated contract and cross-owner tests. Existing interface types alone are not runtime validation.

## 7. Migration and compatibility strategy

**UNVERIFIED** actual database migration ledger/deployment state. The `apps/api/db/migrate.ts` runner sorts files by name and records applied filenames in `migrations`; it does not prove which files have run in any configured database. Files 006–010 are untracked locally. Do not number new migrations until repository state and real ledger are verified.

**RECOMMENDED rollout:**

1. Inventory source control and inspect a protected database copy/ledger before any migration planning. Back up and capture row counts/invariants.
2. Fix Profile Edit and PUT validation in a separately reviewed code change before onboarding depends on editability. Add regression tests without changing data shape.
3. Add new tables/indexes/FKs only; leave 001–010 untouched. Deploy code that can read both legacy profile columns and new records.
4. Backfill each existing `user_profiles.goal` as one active primary. Preserve current target values as a clearly labeled legacy snapshot with unknown historical calculator/input version; do not fabricate past versions.
5. Backfill a current measurement only if the values/time semantics can be represented honestly. Mark provenance/time as legacy-imported/unknown as appropriate; do not invent observation dates. Preserve original profile row.
6. Dual-write or transactionally project new profile/goal/target changes into legacy columns while old clients remain. Monitor parity; new API reads prefer versioned records only when valid.
7. Change daily summary to effective-date target lookup only after migration policy is approved. For dates with no historical snapshot, expose unavailable/legacy target state; do not infer or recompute historic targets. Keep logged nutrient snapshots unchanged.
8. Release mobile progressive onboarding behind compatibility-safe API behavior; support existing clients and cross-version sessions.
9. After adoption and backup/rollback window, separately approve removal of compatibility reads/writes. No destructive cleanup in this ADR.

**Tests/data compatibility:** preserve existing account IDs, profile data, meal snapshots, meal dates, plans, inventory, manual and generated shopping rows, purchase history. Existing API response shapes and mobile clients remain supported through additive rollout. Migration 006–010 commit/deploy status must be reconciled first.

## 8. Privacy and security requirements

- **RECOMMENDED required account data:** credentials and security metadata only. **REQUIRES APPROVAL** whether separate terms/privacy acceptance is required to use the service; do not equate service terms with personalization consent.
- Optional sensitive data uses purpose-specific explicit opt-in where required; record purpose, policy version, grant/withdraw timestamp and channel. Consent can be withdrawn; future use stops subject to approved retention exceptions.
- Access is least privilege. Restrictions/measurements do not enter generic logs, analytics, crash reports or user-visible recommendation explanations. Redact request bodies and avoid retaining unnecessary copies.
- Continue authenticated user scoping for all reads/writes and test IDOR/cross-user nested resources. Add composite user-parent FKs for new children. Audit sensitive access.
- Provide export covering identity, profile, measurements, goals, targets, preferences/restrictions/consent, meals, plans, inventory/lists and feedback. Deletion must define effects on refresh tokens, cascaded user data, backups, logs, legal/security records, and operational exports.
- **REQUIRES APPROVAL** retention periods, legal basis, data-subject workflow, jurisdictions, consent wording and deletion exceptions need privacy/legal review.
- AI/provider processing remains off. Future use requires separate purpose-specific consent, data minimization, provider/retention disclosure, withdrawal handling and separate approval; consent to SmartMeal is not AI consent.
- Keep scope to nutrition/wellness planning; do not introduce diagnosis/treatment. **REQUIRES APPROVAL** before any medical-condition or medication collection.

## 9. Implementation roadmap

| Phase | Scope and likely modules | Dependencies / acceptance criteria | Automated tests | Physical Android tests | Risks |
|---|---|---|---|---|---|
| **P0 Correctness/blockers** | Fix edit form data contract/prefill, route update path and partial validation; agree target availability behavior. `ProfileScreens.tsx`, `App.tsx`, `profileClient.ts`, `profileRoutes.ts`, `profileService.ts`, `nutrition.ts`. | **RECOMMENDED** edit existing profile successfully; no create 409 on edit; create remains create; partial update merges and validates complete result; failed edits preserve old values; no target defaults. | Route create/get/update/full+partial/invalid tests; service merge; mobile client/form update regression; auth/ownership. | Narrow Android: keyboard/scroll, dropdown, submit/error, edit prefill, offline/error retry, no-profile entry. | Current form may have uncommitted user edits; preserve. User-facing formula recalculation policy unresolved. |
| **P1 Contracts/data foundation** | Approve goal codes/lifecycle, consent purposes, measurement semantics, incomplete profile contract; additive schemas and compatibility services. `apps/api/db/migrations` (new only after ledger check), profile/domain service/routes/types, tests. | Ledger verified; backups and migration rehearsal; existing data preserved; existing goal maps to one primary; no made-up history; old API client still works. | Empty/legacy DB migration; constraints/ownership; backfill row parity; API schema contracts; consent version tests. | Android smoke test legacy and fresh account against additive API; upgrade/login continuity. | 006–010 status unknown; not inspectable from repo alone; sensitive-data policy approvals. |
| **P2 Backend personalization services** | Context assembler, target snapshots, measurements/goals, preferences/restrictions/lifestyle APIs as approved. `recommendationService.ts`, `profileService.ts`, new service/routes, `mealService.ts`. | P1 stable; target as-of policy approved; only approved calculation behavior. | Context composition, transaction rollback, owner isolation, target effective-date and legacy-null behavior, idempotency. | API-backed profile/settings read/write and stale-session testing. | Context may expose excess sensitive fields; historical reporting changes. |
| **P3 Progressive onboarding** | Account-to-app bootstrap, resumable stages, skip/unknown/none states, profile setup/update. `App.tsx`, `AuthContext.tsx`, `ProfileScreens.tsx`, `profileClient.ts`, onboarding client/screens. | P1 contracts; product decides no-profile feature access and approved copy. | Registration without profile; resume/device/version, optional skip semantics, no fabricated target, existing-user migration. | Physical Android: fresh install, register, skip optional questions, app kill/restart, second-device resume, back navigation, network loss, accessibility/keyboard. | Current app assumes non-null `ProfileData` in Home/Plan; broad UI nullability work. |
| **P4 Recommendation personalization** | Add restrictions/preferences/goal priorities/feedback to server-assembled engine input, deterministic safety-aware matching. `recommendationEngine.ts`, service/routes, catalog metadata, mobile recommendations. | Verified food metadata and explicit unknown policy; no AI; all domain rules approved. | Hard exclusions before rank; unknown never safe; preferences only soft; reproducibility; no cross-user context; empty result behavior. | Android restriction disclosure, no-match/unknown states, preference updates, recommendation add-to-plan regression. | Incomplete catalog can cause false confidence or zero results; data maintenance ownership. |
| **P5 Profile UX redesign** | Organize profile sections, current vs history, goal/target explanation, settings and completion status. `ProfileScreens.tsx`, shared theme/components only where needed. | P0 edit fix; APIs/data contracts stable; no visual work in this review. | Navigation/content state, accessibility labels, profile section data mapping. | Multiple screen sizes, Android font scaling, touch targets, status/navigation/safe areas, scroll and TalkBack. | Redesign can obscure consent/unknown meanings or break legacy accounts. |
| **P6 Privacy/export/deletion** | Consent controls, export pipeline, deletion workflow/runbooks, retention, sensitive access audit. Auth/profile/API + operational tooling. | Privacy/legal decisions and retention policy; backup/log/vendor inventory. | Export completeness, deletion cascade plus exceptions, consent withdrawal enforcement, audit/log redaction, cross-user denial. | Android confirmation/re-auth, export status/download, withdrawal/delete UX, recovery/error cases. | Irreversible deletion, delayed backups/log expiry, legal obligations differ by jurisdiction. |

Stage 9 and unrelated product features are outside this plan.

## 10. Open questions requiring product-owner approval

1. May users enter the full app without nutrition setup? Precisely which tabs/features are available without targets?
2. Is nutrition target setup skippable, or is it essential while other data remains optional?
3. What gender/sex wording and calculation choice should the app use given the current `other` calculation branch? This requires domain review; no formula is proposed here.
4. Should primary goal be mandatory only when targets are requested? Which secondary goal types will be exposed initially? Current source supports only the three listed nutrition goals.
5. Are conflicting nutrition goal assignments allowed as secondaries, or should they be mutually exclusive? What copy explains primary-only target behavior?
6. Is historical target-by-effective-date the approved summary rule? How should dates without snapshots be displayed?
7. Are measurements age-at-observation or date-of-birth based? Which units/ranges, edit correction, source and retention semantics are acceptable?
8. Which dietary patterns, allergy/intolerance, religious/ethical and user-defined exclusion categories are in scope? Who owns food metadata verification and updates?
9. What minimum catalog coverage and unknown behavior are required before restriction-driven filtering or any safety claim?
10. Which data collection purposes require explicit consent, which policy versions/jurisdictions apply, and what are retention/deletion exceptions?
11. Is future AI/provider sharing a separate opt-in purpose? (Recommendation: yes; AI remains disabled in this phase.)
12. What historical records are included in export and what legal/security records can survive deletion?
13. Confirm actual status/ownership of migrations 006–010 and inspect configured DB ledger before migration sequencing.

## 11. Decision status

**RECOMMENDED** This ADR is a proposed architecture baseline only. **REQUIRES APPROVAL** items above must be resolved before implementation details become product requirements. **UNVERIFIED** database/deployment status remains open. No formula changes, medical rules, allergen guarantees, SQL, or code changes are authorized by this document.
