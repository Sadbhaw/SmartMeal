# SmartMeal P3 Mobile Personalization Integration Plan

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

**Status:** audit and plan only; P3 implementation has not started.\
**P2 status:** P2 IMPLEMENTED — STABILIZATION PARTIALLY COMPLETE. PostgreSQL integration and migration verification remain blocked in the P2 acceptance report.

## 1. Current mobile architecture

### Navigation and screens

apps/mobile/src/App.tsx is the navigation shell. Navigation is local React state, not a navigation library: five bottom tabs (Home, Meals, Plan, Groceries, Profile), a visited-tab list to keep tab scenes mounted, full-screen overlays for food search/detail, recommendation results, and meal-plan food search, a horizontal tab pan responder, and Android back handling in the same component.

The Profile tab displays ProfileDisplayScreen and ProfileFormScreen. It shows current profile inputs and calculated targets, allows profile editing, and logs out. There is no separate Settings destination. Profile forms are used during account bootstrap and Profile edit.

### Authentication, clients, and data state

AuthContext restores access/refresh tokens from Expo SecureStore, calls /api/auth/me, and owns login, registration, logout, and authenticated state. authClient.ts uses Axios. Its response interceptor retries one 401 through /api/auth/refresh, stores rotated tokens, and clears tokens if refresh fails.

Feature clients such as profileClient, mealClient, and recommendationClient use direct fetch and read the access token from SecureStore. They do not use authClient.getAuthenticatedAxios(), so Axios refresh handling does not cover their calls. Clients repeat the API base URL and parse errors independently. There is no P2 personalization client, shared API/mobile type package, query/cache library, offline queue, or global request state. Screens mostly own data via useState/useEffect; request IDs or LatestRequestGate prevent stale updates in some flows.

### Forms, reusable UI, and tests

Profile forms use TextInput and a local dropdown, show validation messages, and use Alert on save errors. Existing reusable components include PageHeader, SectionHeader, Surface, PrimaryButton, SecondaryButton, StatePanel, LoadingState, NutritionMetric, and ProgressBar. theme.ts defines the neutral background, white surfaces, dark text, green accent, Cabinet Grotesk fonts, spacing, radii, typography, and touch targets. P3 should reuse these and integrate into Profile/Recommendations.

Mobile tests are colocated *.test.ts files run by npm test --workspace=@smartmeal/mobile. Existing coverage includes profile form model, recommendation response filtering, meal/recommendation clients, dates, nutrition presentation, serving quantities, and shopping data. No tests cover P2 personalization clients or screens because they do not exist.

## 2. Actual backend API contract inventory

All P2 routes are registered by registerPersonalizationRoutes and protected by authMiddleware. Owner identity comes from the verified access token; request bodies do not accept ownership IDs. Most success responses use {status:"success",data:...}. Personalization validation errors return HTTP 400 with {status:"error",code:"validation_error",message:"Validation failed",errors:[...]}. Domain errors use {status:"error",code,message} and statuses 400, 404, or 409. Unexpected errors return generic 500. Invalid/missing bearer tokens return 401.

### Existing profile APIs

| Method/path | Request | Actual response and behavior |
|---|---|---|
| GET /api/profile | No body | 200 with profile row (input fields, stored calculated fields, user_id); 404 with message "Profile not found" if no profile. |
| POST /api/profile | age, gender, height_cm, weight_kg, activity_level, goal; all required | 201 with server-calculated profile row. Invalid data returns 400; duplicate profile 409. |
| PUT /api/profile | Non-empty partial subset of the same six input fields | 200 with merged profile and recalculated targets. Unknown/calculated/ownership fields return 400; no profile returns 404. Profile, primary goal synchronization, and target snapshot are transactional. |

Constraints: age 1–149; height >0 and <300 cm; weight >0 and <600 kg; gender male/female/other; activity sedentary/lightly_active/moderately_active/very_active/extra_active; goal weight_loss/maintenance/muscle_gain. The server owns nutrition calculations. Mobile has no target-history client.

### P2 personalization APIs

| Feature | Method/path | Request/query | Success response and semantics |
|---|---|---|---|
| Measurements | GET /api/profile/measurements | Optional measurement_type=age/height/weight, from=YYYY-MM-DD, to=YYYY-MM-DD; no other query keys | 200 data array, ordered by observation time descending. Date range end is inclusive by date. |
| Measurements | POST /api/profile/measurements | {measurement_type, value, unit, observed_at}; units years, cm/in, kg/lb according to type; RFC3339 timestamp with timezone | 201 measurement DTO includes id, source_code, provenance, nullable correction link, timestamps. Future observations and out-of-range normalized values are rejected. Rows are append-only. |
| Correction | POST /api/profile/measurements/:id/corrections | Same measurement body; route id is source record | 201 new linked record. Source must belong to caller; type must match; one correction maximum. Missing/foreign is 404; duplicate correction 409. No edit/delete endpoint. |
| Goals | GET /api/profile/goals | None | 200 data array with goal code/category, assignment type, status, effective times, provenance, created/updated times. |
| Goal assignment | POST /api/profile/goals | {goal_code, goal_category:"nutrition", assignment_type:"primary"} | 201 active goal. Only weight_loss, maintenance, muscle_gain are supported; secondary assignments are rejected. If profile exists, service updates profile and target snapshot. Without profile, goal can be assigned. No idempotency header. |
| Goal lifecycle | PATCH /api/profile/goals/:id/status | {status:"active"|"paused"|"completed"|"archived"} | 200 goal DTO. Caller ownership is checked. Activating a primary uses primary-goal behavior. A profile-backed primary cannot be set non-active directly (409); change through primary-goal update. |
| Make primary | POST /api/profile/goals/:id/make-primary | No body | 200 goal DTO; only approved primary nutrition goals. Missing/foreign id is 404. |
| Current target | GET /api/profile/targets/current | None | 200 {target: Snapshot|null, availability:"available"|"unverified_legacy"|"setup_required"}. Snapshot includes calculator inputs/provenance, values, effective_at, legacy_unverified, supersedes id. No direct target mutation route. |
| Target history | GET /api/profile/targets/history | Optional from/to inclusive UTC dates in YYYY-MM-DD; rejects unknown query keys and from>to | 200 snapshot array newest first. Historical records immutable; legacy snapshots can be unverified. |
| Preferences | GET /api/profile/preferences | None | 200 preference array. |
| Preferences | POST /api/profile/preferences | Dietary choice: {preference_type:"dietary_choice",preference_code}. Like/dislike: {preference_type:"food_like"|"food_dislike",food_id} or display_value, exactly one | 201 preference DTO. Duplicate identity returns existing record but still 201. |
| Preferences | DELETE /api/profile/preferences/:id | No body | 200 success; missing/foreign id is 404. Types are dietary_choice, food_like, food_dislike. No allergy/intolerance. Dietary codes are syntax-validated, not served from a catalog. |
| Lifestyle | GET /api/profile/lifestyle | None | 200 {configurable, available_preferences:[{preference_code,schema_version,product_purpose}], preferences:[...]}. Catalog is currently empty. |
| Lifestyle | PUT /api/profile/lifestyle | {preferences:[{preference_code,schema_version,preference_value:object}]}; unique codes, version 1–32767 | 200 same view after upserts. Only enabled catalog entries accepted. Empty array preserves current entries; this is not replacement/clear semantics. No delete route. |
| Consent | GET /api/profile/consents | None | 200 {purposes:[{purpose_code,current_status,latest_event}]}; missing is not_recorded. Purposes are personalization and ai_provider_sharing. |
| Consent event | POST /api/profile/consents/events | {purpose_code,policy_version,event_type:"granted"|"withdrawn",source_code}; UUID Idempotency-Key header. Non-empty provenance rejected. | 201 new event; 200 exact replay with replayed:true. Conflicting reuse is 409. Withdrawal requires a grant; grant while already granted is 409. The purposes remain separate. |
| Onboarding | GET /api/profile/onboarding | None | 200 data null or progress with flow/version/stage/status, timestamps, and sections including resolved_at. |
| Onboarding | PUT /api/profile/onboarding | {flow_code:"nutrition_setup",flow_version,current_stage,status:"in_progress"|"completed",sections:[{section_code,answer_state:"not_answered"|"answered"|"explicit_none"|"skipped"}]} | 200 progress. Sections upsert by code; omitted sections remain. There are no configured required sections, so empty/unresolved sections do not block completed status. |
| Feedback set | POST /api/recommendation-feedback | {context_id:UUID,feedback_code}; UUID Idempotency-Key header | 201 set event; 200 exact replay. Codes: like, not_interested, too_expensive, takes_too_long, does_not_match_preferences, already_eaten_recently. Context must belong to caller. Conflicting key reuse is 409. |
| Feedback withdrawal | POST /api/recommendation-feedback/:id/withdraw | No body; UUID Idempotency-Key header | 201 append-only withdrawal; 200 exact replay. Only own set event may be withdrawn once. Missing/foreign is 404; invalid/repeated transition is 409. There is no feedback list/read endpoint. |

Parsers reject unknown fields. IDs are positive safe integers; context and idempotency values are UUIDs. SQL unique violations map to 409; FK/check violations map to 400. GET /api/recommendations?date=YYYY-MM-DD is separately protected and checks a real calendar date. It returns {success:true,data:{date,remaining,recommendations}}; each recommendation includes context_id. Missing target/profile returns 409 code nutrition_setup_required; legacy unverified target returns 409 code nutrition_target_unverified. Daily summary responses also include target_status (verified/unverified_legacy/unavailable) and target_snapshot_id. The service resolves the latest snapshot effective before the next UTC midnight for the requested date; same-day later snapshots win.

## 3. Mobile-to-backend integration matrix

| Feature | Existing API | Existing mobile support | Required mobile work | Dependencies |
|---|---|---|---|---|
| Goals and targets | Profile CRUD; goal list/create/lifecycle; current target/history | Profile form edits input values and shows current calculated profile row. No goal/history service. | Typed client; goal UI; current/history target display; refetch server state after change. Never calculate targets locally. | Resolve no-profile bootstrap, historical summary fallback, P2 PostgreSQL acceptance. |
| Measurements | List/create/correct | None | Profile subsection for dated history, filters, create and correction; no edit/delete. | Unit/date/time-zone UX; explain append-only correction. |
| Food preferences | List/add/delete | None | Profile subsection for dietary choice and food likes/dislikes; reuse food search for food-linked likes. | Product-approved dietary-code list; exclude allergy/intolerance. |
| Lifestyle | Catalog/read and catalog-backed upsert | None | Show empty/unavailable catalog state; controls only for server-provided enabled definitions. | Catalog empty; no invented values or types. |
| Consent | Purpose status and append-only event with key | None | Show purpose-specific approved copy/status and submit grant/withdraw with retry-stable UUID. | Product/legal content, policy version, source codes. No default grants. |
| Onboarding | Read/upsert nutrition_setup and section states | Mandatory profile bootstrap; no progress client | Resumable progress orchestration and explicit distinction among unanswered, none, skipped. | Decide required sections/completion rules. |
| Feedback | Recommendation contexts and set/withdraw | No feedback; mobile type omits context_id | Preserve context id and add agreed interaction with idempotent requests. | No read endpoint; one root set per context and one withdrawal only. Product decision on replacement. |

## 4. Recommended P3 implementation sequence

### P3.1 Goals and nutrition targets

- Extend Profile with primary-goal selection, current target status/effective date, and target history. Keep profile editing.
- Integrate profile, goals, current target, and history APIs. After a goal change, refetch profile/current target/history. Server owns calculations.
- Use only three goal values. Distinguish setup_required and unverified_legacy; handle 400 validation, 404 absent profile, and 409 conflict.
- States: loading/retry, no profile, unverified legacy, empty history, offline. No fabricated targets.
- Tests: request/response parsing, error codes, target status display, goal refresh. Android: existing user update, no-profile route access, legacy target labeling, effective dates.
- Out of scope: new goals and client nutrition formulas.

### P3.2 Body measurements

- Add chronological Measurements subsection to Profile with filter, add observation, and Correct action.
- Use GET/POST measurement routes and correction route. Validate type/unit/timezone; show correction as a new linked record. Handle future date, out of range, duplicate correction 409, ownership 404.
- States: empty, loading/retry, offline, pending save, validation error.
- Tests: timestamp serialization, units, route ID association, immutable UI. Android: add/history/correct across date boundaries.
- Out of scope: edit/delete or target calculation from measurements.

### P3.3 Food preferences

- Add dietary choices and likes/dislikes under Profile; reuse food search for linked food IDs.
- Use list/add/delete endpoints, distinguish types and support only dietary_choice/food_like/food_dislike.
- States: empty, loading/retry, pending change, offline, validation error.
- Tests: payload shapes, removal, food-search handoff. Android: add/remove/reload.
- Out of scope: allergies/intolerances and unapproved dietary taxonomies.

### P3.4 Progressive onboarding and consent

- Replace implicit mandatory profile bootstrap with resumable nutrition_setup state; Profile remains the long-term edit destination.
- Read/upsert onboarding and consent separately. Keep all four answer states distinct. Keep purpose-specific consent separate; never infer consent from onboarding.
- Persist same UUID across retry of unchanged event; use new key for changed payload. Handle replay success and key conflict 409.
- States: no progress, resume, skipped/none, not_recorded consent, pending, offline/retry.
- Tests: resume, states, completion policy, replay and no default grant. Android: restart mid-flow, skip vs none, separate AI-sharing opt-in.
- Out of scope: inventing required sections, consent purposes, or policy text/version.

### P3.5 Recommendation feedback

- Add feedback only within current recommendation cards after product approves interaction limits.
- Preserve response context_id; use POST set and optional withdrawal with stable idempotency key.
- Handle stale context 404, replay/transition 409, retryable network failures. Do not let feedback bypass nutrition constraints.
- States: none, pending, saved, retryable error, withdrawn. No backend read means no persisted state restore after app restart.
- Tests: context preservation, request headers/body, retry, 409, withdrawal. Android: one action, network retry, withdrawal, reload limitation.
- Out of scope: changing feedback code after root set, deriving recommendations from feedback, or adding a feedback-history API without approval.

### P3.6 Integration acceptance

- Run full profile-to-recommendation flow including no-profile/legacy state, historical targets, preferences, consent, onboarding, feedback.
- Require P2 disposable PostgreSQL verification first. Run API/mobile type and unit tests, contract/integration checks, and supported Android device acceptance in a non-production environment.
- Cover 400/401/404/409/500 mapping, token refresh, offline, retry, empty, loading, and no owner fields.
- Out of scope: Stage 9, schema changes, or application database use in tests.

## 5. Screen and navigation integration

- Profile tab: goal, targets/history, measurements, preferences, lifestyle availability, consent settings. Use subsections/cards; do not add bottom tabs.
- Setup flow: currently authentication with a missing profile forces the profile form. Add explicit resume/setup state while allowing other safe app access as product chooses.
- Recommendations overlay: feedback stays inside each card.
- Home and Meals: use date-specific summary target, never reconstruct historical target from current profile.
- Settings: none exists separately; consent belongs in Profile with approved text and policy links.

## 6. Reusable services and components

- Reuse AuthContext/token store; settle on authClient Axios transport or shared fetch wrapper with identical refresh behavior. Do not add a second token store.
- Add a typed personalization client with shared response/error parsing, central base URL, idempotency headers, and no owner IDs. Do not add a query library without need.
- Types should follow observed route payloads and fixture tests. API TypeScript interfaces are not runtime response validation and there is no shared API/mobile package.
- Reuse PageHeader, SectionHeader, Surface, buttons, StatePanel, LoadingState, and theme tokens. Keep local screen state and stale-response guards consistent with existing screens.

## 7. Risks, dependencies, and contract discrepancies

1. **P2 acceptance gate:** P2 PostgreSQL verification remains blocked. P3 integration acceptance requires successful disposable-database migration/schema/service tests.
2. **No-profile flow defect:** Backend supports users with no profile and setup_required targets. MainFlow.loadProfile sends profile 404 to profile-form and the !profileData render branch blocks all tabs. P3 must reconcile this without fabricating values.
3. **Historical target defect:** Backend DailyNutritionSummary includes target_status and target_snapshot_id; mobile DailyNutritionSummary omits both. HomeScreen falls back to profile.target_* when summary.targets is null. For a date with no applicable snapshot, this can show current profile values as a date target. Carry status/snapshot ID and avoid the fallback; display legacy-unverified separately.
4. **Recommendation integration defect:** Backend recommendations return context_id, but mobile Recommendation omits it, preventing feedback. In addition, recommendationData.ts still filters names matching ^mp-(add|update|remove|cross)-digits, although P2 removed that production suppression. Mobile can continue hiding legitimate matching names.
5. **Feedback semantics:** No feedback read/list route. One root set per context and one withdrawal; a replacement set after withdrawal is unsupported. Product must decide whether UI offers only one-time set/undo or requests a reviewed backend contract change.
6. **Error shape drift:** Personalization uses status/message/code; recommendation uses success/error/code; older profile uses status/message/errors. Shared mobile parser must accommodate actual shapes without silently changing backend.
7. **Auth refresh gap:** Direct-fetch feature clients bypass the Axios interceptor; expired access token calls may return an error rather than refresh. Test/reuse one authenticated transport.
8. **Goal refresh:** Profile-backed goal change recalculates server-side. Refresh profile and target state after success; handle concurrent 409.
9. **Measurement times:** Inputs require timezone-qualified RFC3339 and are normalized to UTC. Define clear local display/date treatment.
10. **Dietary taxonomy:** API checks dietary code syntax, not membership in an approved enumerated list; no choices endpoint exists. Product must provide codes and labels.
11. **Lifestyle catalog:** Currently empty. No speculative controls until approved definitions are returned.
12. **Consent content:** API accepts policy version but does not return copy/version metadata. Product/legal must provide approved text/version/source codes.
13. **Onboarding completion:** Backend supports only nutrition_setup but currently has no required sections and accepts empty/unanswered completion. Product must decide semantics; client should not invent requirements.
14. **Context retention:** Contexts are durable; feedback references them with RESTRICT. P2 documents retention as unresolved; no client should assume expiry.

Observed source/type mismatches:

- RecommendationFeedbackResponse interface declares created_at, but set/withdraw runtime results omit it; withdrawal also omits context_id and feedback_code.
- ConsentEventResponse interface omits runtime replayed boolean.
- BodyMeasurementResponse makes correction ID optional, while runtime DTO emits it nullable.
- OnboardingProgressResponse models section request fields, while returned sections include resolved_at; per-section updated_at is not returned.
- PUT /api/profile/lifestyle upserts included values; it does not replace/clear the full set. Empty array preserves values.
- Recommendation errors use {success:false,error,code?}, unlike personalization errors.

Client types should match actual runtime payloads; do not invent fields to force conformance. A backend contract change requires separate review.

## 8. Test strategy and manual Android acceptance

### Automated tests

- Unit-test request builders, response parsers, error normalization, UUID retry behavior, date conversion, and state transitions.
- Test auth refresh: a single 401 refresh, token rotation, one retry, refresh failure logout, and no duplicate event submission.
- Screen tests: no profile, setup-required, unverified legacy, empty histories/preferences, skipped onboarding, not-recorded consent, empty lifestyle catalog, feedback save/retry/withdraw, offline failures.
- Preserve context IDs and test removal/reconciliation of client-side test-name filtering.
- Run API unit/contract tests. PostgreSQL suites use the verified disposable DB procedure in P2_TEST_DATABASE_RUNBOOK.md; current P2 acceptance report still records them blocked.

### Android acceptance

Test small and large phones, portrait, keyboard-open forms, long histories, accessibility labels/TalkBack, slow/offline/restored network, expired token, and app restart mid-onboarding. Verify targets are server-sourced, date-specific target status is visible, consent is never preselected, and correction/withdrawal wording explains append-only behavior.

## 9. Milestone acceptance criteria

| Milestone | Acceptance criteria |
|---|---|
| P3.1 Goals/targets | No client calculations; only three goal values; no-profile and legacy states explicit; date-specific snapshot status/effective time shown; profile and target refresh after goal changes. |
| P3.2 Measurements | List/add/correct only; originals remain visible; date/unit/type/future/ownership errors clear; no edit/delete UI. |
| P3.3 Preferences | Supported categories only; allergy/intolerance absent; no invented dietary list; add/remove and food-linked flow reload correctly. |
| P3.4 Onboarding/consent | Progress resumes; four section states distinct; completion follows approved policy; purposes separate, explicit opt-in, stable retry keys. |
| P3.5 Feedback | Context ID preserved; approved codes only; retries idempotent; one-set/withdraw limits honored; no unsupported history implied. |
| P3.6 Acceptance | P2 stabilization accepted first; API/mobile type and unit checks pass; disposable PostgreSQL tests pass; Android cases cover profile, legacy, history, auth/network, consent, feedback; no application DB is used for tests. |

## 10. Audit method and scope

Inspected mobile navigation, auth context/client, profile screens/client/form model, recommendation screens/client/filter, reusable components/theme, meal client/screens/Home, API route registration, personalization routes/contracts/services, profile routes, target service, recommendation routes/service, migration-backed table contracts, and relevant tests. This was a read-only source audit plus creation of this planning document. No database, migration, or database-backed test was used. No source, API, or schema file was changed. `git diff --check` passed (Git reported existing line-ending conversion warnings).

Initial `git status --short` contained 33 modified tracked paths and 90 untracked entries. Final status contains 33 modified tracked paths and 93 untracked entries. The plan document is one new untracked entry; two mobile meal-section presentation files also appeared after the initial snapshot and were left untouched. Other pre-existing work remains present.

P2 acceptance status comes from docs/P2_STABILIZATION_AND_ACCEPTANCE_REPORT.md; database safety facts come from docs/P2_1_DATABASE_AND_TEST_SAFETY_AUDIT.md. This audit does not re-verify their database observations or upgrade P2 acceptance.
