# SmartMeal P3.2 Body Measurements — Read-Only Integration Audit

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

## Evidence labels and scope

- **[Verified in source]** means confirmed by current repository source or test definitions. No database execution was used.
- **[Previously documented but not verified]** means stated in prior documentation or task context but not independently proven by this source audit.
- **[Proposed implementation]** means a recommendation for future P3.2 work, not current behavior.
- **[Product decision required]** means behavior should not be selected by implementation without approval.

**[Verified in source]** This audit is read-only apart from this new report. No application source, tests, API code, migration, database, or existing document was modified. No test suite, migration runner, or database command was run.

**[Previously documented but not verified]** The task context describes P3.1 Android acceptance as complete. The local P3.1 report says physical Android acceptance was NOT RUN. This audit did not resolve that status conflict; the P3.1 device result should be recorded in its acceptance evidence.

**[Previously documented but not verified]** P2 PostgreSQL verification remains blocked per the local P2 acceptance report. This audit verifies measurement code and DDL are present in the working tree, not that the configured application database has those objects or that routes work against a deployed database.

## 1. Executive summary

- **[Verified in source]** Fastify defines authenticated measurement list, create, and correction routes. The mobile app has no measurement UI, measurement client methods, or mobile measurement tests.
- **[Verified in source]** Measurement creation appends an observation to body_measurements; it does not update user_profiles and does not call nutrition target snapshot generation.
- **[Verified in source]** A correction is another append-only row pointing backward through corrects_measurement_id. The original observation is retained. Same-user ownership, same measurement type, and one direct correction per row are enforced in service/schema definitions.
- **[Verified in source]** The API allows a correction record to itself be corrected, so chains can continue. The response contains the backward link, but no explicit corrected, superseded_by, or chain-head field.
- **[Verified in source]** Two contract mismatches need attention: the generic measurement body parser accepts corrects_measurement_id on the base create endpoint but that route does not pass it to the service; and list date boundaries use SQL date-to-timestamptz casts without an explicit UTC zone.
- **[Proposed implementation]** Keep measurement history separate from current profile inputs. Use the existing authenticated transport and Profile tab. Do not infer profile or target changes from measurements.
- **[Product decision required]** Approve what “current measurement” means when corrections and historical observation dates differ, whether correction-of-a-correction is allowed in the UI, and what timezone the filters promise.

## 2. Current mobile architecture

### Navigation and Profile structure

- **[Verified in source]** App.tsx owns local navigation state. Existing bottom tabs are Home, Meals, Plan, Groceries, and Profile; tab scenes are retained after visiting, and horizontal swipes use the same tab order.
- **[Verified in source]** The Profile tab renders ProfileDisplayScreen. Profile editing opens ProfileFormScreen through app-level editing state. ProfileDisplayScreen currently contains personal details, the P3.1 GoalTargetsSection, profile setup/edit, and logout actions.
- **[Verified in source]** GoalTargetsSection owns goal/current-target/history loading, retry, save, and success/error state locally. After a goal mutation it calls the parent profile refresh and reloads personalization endpoints.
- **[Verified in source]** Profile data is fetched centrally by MainFlow through profileClient.getProfile(). A 404 is represented as null, and the authenticated app shell remains available without a profile.
- **[Verified in source]** Profile styling uses the existing theme tokens, Cabinet Grotesk fonts, neutral background/surfaces, green accent, and reusable components. Surface, SectionHeader, PrimaryButton, SecondaryButton, StatePanel, and LoadingState are available for a measurement subsection.

### Authenticated transport, envelopes, and errors

- **[Verified in source]** authenticatedRequest.ts is the shared fetch transport. authClient.ts binds it to the existing Expo SecureStore access_token and refresh_token values and /api/auth/refresh. The Axios interceptor shares its refresh flight; refresh failure clears tokens and notifies AuthContext.
- **[Verified in source]** Profile and personalization clients call through authClient.request. ApiRequestError retains HTTP status, backend code, message/error text, and validation details. Successful profile and personalization responses are unwrapped from {status:"success", data:...} envelopes in the clients.
- **[Verified in source]** Backend measurement errors use {status:"error", code, message}; validation may include errors. The shared transport handles both message and recommendation-style error fields, but there is no measurement-specific error UI yet.
- **[Proposed implementation]** Reuse this transport and ApiRequestError. Do not add another token store, Axios instance, refresh mechanism, or authentication lifecycle.

### Existing tests and measurement coverage

- **[Verified in source]** Relevant database-free mobile test files include authenticatedRequest.test.ts, profileClient.test.ts, profileFormModel.test.ts, personalizationClient.test.ts, and goalManagement.test.ts. Target presentation tests are in dailyTargetPresentation.test.ts.
- **[Verified in source]** Source inspection found no measurement type, observed_at, or corrects_measurement_id implementation under apps/mobile/src.
- **[Verified in source]** API test definitions include measurement contract tests, database-backed measurement/correction integration cases, and schema/PostgreSQL assertions. They were inspected but not executed in this audit.
- **[Verified in source]** No tests were run because this was a read-only audit and P2 PostgreSQL acceptance is blocked. In particular, no PostgreSQL-backed test was run.

## 3. Verified backend API contracts

All three routes are protected by authMiddleware; owner ID comes from the verified JWT userId. Route responses do not expose user_id.

### GET /api/profile/measurements

| Item | Verified contract |
|---|---|
| Success | **[Verified in source]** HTTP 200 { status: "success", data: Measurement[] }. Each row contains id, measurement_type, numeric value, unit, ISO observed_at, source_code, object provenance, corrects_measurement_id (normally null or a prior ID), and ISO created_at. No owner ID is returned. |
| Filters | **[Verified in source]** Optional measurement_type=age/height/weight, from=YYYY-MM-DD, and to=YYYY-MM-DD. Unknown query keys are rejected. Dates are checked as real calendar dates; from must be on or before to when both exist. |
| Ordering | **[Verified in source]** ORDER BY observed_at DESC, id DESC. The client should preserve this server order. |
| Date boundaries | **[Verified in source]** SQL uses observed_at >= from-date cast to timestamptz and observed_at < (to-date + one day) cast to timestamptz. The from day is inclusive and the to day is inclusive by calendar date in the timezone used for the cast. |
| Pagination | **[Verified in source]** No limit, offset, cursor, or pagination metadata is implemented. The service returns all matching rows for the user. |
| Errors | **[Verified in source]** Invalid/unknown query input is HTTP 400 code validation_error. Missing/invalid authentication is HTTP 401. Unexpected errors map to HTTP 500 internal_error. |

**[Previously documented but not verified]** The prior P3 integration plan described these filters as UTC dates. **[Verified in source]** The current query does not explicitly use AT TIME ZONE 'UTC'; PostgreSQL interprets the date-to-timestamptz cast using the session timezone. The configured database/session timezone was not inspected. Treat the UTC wording as unverified until SQL or deployment configuration proves it.

### POST /api/profile/measurements

| Item | Verified contract |
|---|---|
| Request | **[Verified in source]** Strict JSON object with required measurement_type, value, unit, observed_at; optional generic-parser field corrects_measurement_id. Unknown keys, including user_id and calculated targets, are rejected. measurement_type is exactly age, height, or weight. value must be a finite positive number. |
| Units | **[Verified in source]** Age accepts years; height accepts cm or in; weight accepts kg or lb. Response stores and returns the submitted value and unit. Conversion is used for range checking, not to canonicalize stored values. |
| Ranges | **[Verified in source]** Service checks age 0 < value < 150 years; height 0 < normalized cm < 300; weight 0 < normalized kg < 600. Inches are converted using 2.54 cm/in; pounds are converted by division by 2.2046226218. Upper bounds are exclusive. SQL column is NUMERIC(10,3) and independently checks only value > 0; service supplies the upper bounds. |
| Timestamp | **[Verified in source]** observed_at must be timezone-qualified RFC3339-like input. Parser rejects impossible calendar/time/offset components and normalizes valid input through JavaScript Date to UTC ISO milliseconds. Service rejects an instant later than its server clock with HTTP 400 future_measurement. |
| Success | **[Verified in source]** HTTP 201 { status: "success", data: Measurement }; source_code is profile_api, provenance is {}, and corrects_measurement_id is null for an ordinary insert. |
| Errors | **[Verified in source]** Malformed/unknown input is HTTP 400 validation_error; unsupported range is HTTP 400 measurement_out_of_range; future time is HTTP 400 future_measurement; authentication is HTTP 401; unexpected errors are HTTP 500 internal_error. |
| Idempotency | **[Verified in source]** No idempotency key or uniqueness rule exists for ordinary observations. Retrying a successful create after a lost response can append another row. |

**[Verified in source] Contract mismatch:** parseBodyMeasurementRequest permits corrects_measurement_id, but POST /api/profile/measurements calls createMeasurement(userId, parsedBody) without the separate correctionId argument. The service inserts corrects_measurement_id from that argument, so the optional body value is ignored on this route. The correction endpoint, not the base create endpoint, establishes a correction link.

**[Proposed implementation]** The mobile create method should omit corrects_measurement_id; the correction method should use the source ID in the URL and send only the measurement fields. **[Product decision required]** Decide whether the backend should reject corrects_measurement_id on base create rather than silently accepting and ignoring it.

### POST /api/profile/measurements/:id/corrections

| Item | Verified contract |
|---|---|
| Path ID | **[Verified in source]** Must be a positive safe integer. Invalid IDs return HTTP 400 invalid_id. |
| Request | **[Verified in source]** Required body fields are the same measurement fields as create. Body may include corrects_measurement_id; if present it must equal :id, otherwise HTTP 400 validation_error. The path ID is authoritative. |
| Ownership/type | **[Verified in source]** Service selects source by both id and authenticated user_id under FOR UPDATE. Missing or foreign source returns HTTP 404 not_found. Type changes return HTTP 400 correction_type_mismatch. |
| Success | **[Verified in source]** HTTP 201 with the same measurement DTO; new row's corrects_measurement_id is the route ID. The source row is not updated. |
| Duplicate | **[Verified in source]** One direct correction per source is enforced by a partial unique index. A duplicate maps to HTTP 409 correction_conflict. |
| Other errors | **[Verified in source]** Body/range/future errors use the same 400 codes as create. Authentication is 401; unexpected errors are 500 internal_error. |
| Idempotency | **[Verified in source]** No idempotency key is supported. Repeating a correction request creates a 409 after the first insert rather than returning the first result. |

**[Verified in source]** A correction record can itself be referenced by a later correction. The service checks existence, ownership, and matching type, but does not reject a source that already corrects another row. The unique index limits each row to one direct child, so inserts can form a linear chain of arbitrary length. Each edge points to a row that already exists; records are append-only.

**[Verified in source] DTO discrepancy:** BodyMeasurementResponse extends a request interface where corrects_measurement_id is optional, but actual serialized root DTO returns null, and the database-record interface separately declares number-or-null. A mobile response type should represent the field as required nullable and should not reuse the request type as the response type.

## 4. Data model and historical integrity

- **[Verified in source]** user_profiles stores age, height, and weight alongside gender, activity, and goal. ProfileService reads these values and uses them as server nutrition calculation inputs.
- **[Verified in source]** body_measurements.user_id references users(id), not user_profiles. The table has no foreign key to user_profiles, nutrition_target_snapshots, or a target snapshot ID. It is a separate per-user observation history.
- **[Verified in source]** createMeasurement inserts only into body_measurements; it does not call ProfileService.updateProfile, calculateNutritionTargets, or appendTargetSnapshotIfChanged.
- **[Verified in source]** Profile create/update and P2 goal changes are separate paths that may create target snapshots from user_profiles. Measurement inserts/corrections do not trigger those paths.
- **[Verified in source]** A correction row points backward through corrects_measurement_id. Schema definitions include a composite same-user foreign key, no-self-correction check, same-user/same-type insert trigger, one-child partial unique index, and append-only update/delete/truncate trigger.
- **[Verified in source]** The list DTO exposes the backward correction link, so a client can derive a successor map when it has all relevant rows. There is no explicit corrected, superseded_by, or chain-head field. A date-filtered response may omit a successor outside the selected range.
- **[Verified in source]** Neither API nor schema source specifies that measurements become current profile inputs. Existing target calculation inputs remain profile fields.
- **[Product decision required]** Decide how Profile should show a corrected history row. Preserve the old row and do not present it as silently overwritten.
- **[Product decision required]** Decide what “current measurement” means: latest by observed_at, latest non-superseded row in the correction chain, or another rule. A correction can refer to an older observation date, so these interpretations can differ.
- **[Product decision required]** Decide whether correction should retain the original observed_at by default and whether a correction may change that time.
- **[Product decision required]** Account deletion/retention is not an approved P3.2 policy. The table references users with ON DELETE CASCADE while measurement rows have an append-only trigger definition; actual deletion behavior was not exercised. Do not add retention/deletion behavior in mobile work.

## 5. Proposed Profile UI/UX

**[Proposed implementation]** Add a BodyMeasurementsSection inside the existing ProfileDisplayScreen, alongside profile details and P3.1 GoalTargetsSection. Do not add a bottom tab or change tab/swipe navigation.

**[Proposed implementation] Component hierarchy:**

1. ProfileDisplayScreen
2. Existing profile details and setup action
3. Existing GoalTargetsSection
4. BodyMeasurementsSection
5. Latest-observation summary by measurement type
6. Measurement type/date filters
7. MeasurementHistoryList with MeasurementRow values, saved units, observed timestamps, and correction state
8. Inline MeasurementForm for create/correct

- **[Proposed implementation]** Reuse Surface, SectionHeader, TextInput, TouchableOpacity, PrimaryButton, SecondaryButton, StatePanel, LoadingState, and existing theme tokens. Keep touch targets accessible and avoid stacked modals.
- **[Proposed implementation]** Show the stored value with its stored unit. Do not silently convert a saved record or imply the input was normalized.
- **[Proposed implementation]** Offer only supported type/unit pairs: age/years, height/cm-or-in, weight/kg-or-lb. Keep type fixed when correcting because the API rejects a type change.
- **[Proposed implementation]** Provide explicit observation date and time entry and serialize a timezone-qualified timestamp. Show field-level validation and server validation messages; do not allow future instants.
- **[Proposed implementation]** Explain before submitting that correction appends a row and preserves the previous observation. Show the relationship where returned records establish it.
- **[Proposed implementation]** Model list states as loading, ready, empty, and error; mutations as idle, saving, saved, and error. Provide retry without discarding form values.
- **[Proposed implementation]** Authenticated users without a profile can still use measurements because the schema references users rather than user_profiles. Do not fabricate profile fields or nutrition targets.
- **[Product decision required]** Approve the meaning and label of the “current” summary, whether corrected source rows remain visible by default, how chains are represented, and whether date filters use UTC day boundaries.
- **[Product decision required]** Choose whether age is entered/displayed as a whole number or decimal. The backend accepts finite fractional years within its range.
- **[Product decision required]** Choose default observation date/time and time display convention.
- **[Product decision required]** Choose correction form initial values and whether an additional confirmation is needed for the append-only action.

## 6. Proposed typed mobile client

- **[Proposed implementation]** Extend existing personalizationClientCore.ts/personalizationClient.ts with measurement methods, or place DTO definitions in a small type module if the core grows. Preferred first step: extend the existing client, since these routes share the profile personalization domain and it already uses the shared request transport.
- **[Proposed implementation]** Reuse authClient.request through the current client factory. Do not introduce another token store or refresh mechanism.
- **[Proposed implementation]** Define separate request/response types: MeasurementType, a validated type/unit mapping, BodyMeasurementCreateRequest without owner IDs or correction link, and BodyMeasurement response with corrects_measurement_id:number|null plus source, provenance, and timestamps.
- **[Proposed implementation]** listMeasurements(filters) should validate real dates and range order, build the query, preserve server order, and validate the {data: Measurement[]} envelope. Do not label date filtering UTC until the SQL/session-timezone mismatch is resolved.
- **[Proposed implementation]** createMeasurement(input) should POST the four supported fields to /api/profile/measurements and omit corrects_measurement_id.
- **[Proposed implementation]** correctMeasurement(id, input) should POST the fields to /api/profile/measurements/:id/corrections, using the path ID as the relationship and omitting the optional duplicate body ID.
- **[Proposed implementation]** Preserve ApiRequestError status, code, message, and details. Present 400 validation/range/future errors distinctly, 401 as authentication/session state, 404 as unavailable source without disclosing ownership, and 409 as already-corrected conflict with refresh guidance. Preserve network errors as retryable and reject malformed envelopes.
- **[Product decision required]** Confirm the base-create correction-ID mismatch and UTC filter interpretation before the mobile client depends on those semantics.

## 7. Database-free test strategy

**[Proposed implementation]** Add isolated mobile client/presentation tests with mocked JsonRequester responses. Never connect tests to a live database.

- **[Proposed implementation]** Response tests: root row with null link, correction row with prior ID, provenance/timestamps, malformed envelope, malformed IDs/numbers/dates, and server ordering preserved.
- **[Proposed implementation]** Query tests: each supported type, no filters, from only, to only, both, invalid calendar dates, reversed range, and URL encoding.
- **[Proposed implementation]** Request tests: supported type/unit pairs, create body, correction path/body, no user_id, no calculated targets, no body correction ID.
- **[Proposed implementation]** Error tests: 400 validation/range/future, 401, 404, 409 duplicate correction, network failure, unexpected status, malformed JSON.
- **[Proposed implementation]** Presentation tests: empty/loading/error/retry, saved units, correction link derivation, source marked corrected only when successor exists in loaded data, and corrected history remains visible.
- **[Proposed implementation]** Regression tests: measurement create/correction must not call profile update or target refresh APIs; P3.1 target state remains unchanged.
- **[Verified in source]** Existing API test definitions include parser, authenticated integration, and PostgreSQL trigger/append-only tests. **[Proposed implementation]** Later, use database-free API contract tests for request/error semantics and the approved disposable PostgreSQL procedure for trigger/FK/unique behavior.
- **[Verified in source]** Database-backed tests were not run. Mobile tests cannot prove same-user FK behavior, trigger enforcement, append-only protection, race behavior, database date timezone, or account deletion behavior.

## 8. Physical Android acceptance checklist

**[Proposed implementation]** Run on a non-production Android build/account only after P2 DB verification is unblocked and a safe test environment is approved.

1. Open Profile for a user with existing profile data; confirm P3.1 details and goals remain intact.
2. Open Measurements and verify loading, empty, loaded, retry, and network-error states.
3. Add age in years; verify value, unit, and observation time.
4. Add height in cm and in, and weight in kg and lb; verify submitted units remain visible.
5. Attempt invalid, out-of-range, and future values; confirm server errors appear without losing input.
6. Filter by measurement type and date boundaries; compare against server results and approved timezone semantics.
7. Correct an observation; verify a new row appears, the original remains, and the relationship is labeled.
8. Attempt to correct a foreign/missing source and a source already corrected; verify 404 and 409 handling.
9. If product approves chains, correct a correction and verify lineage/current-row treatment.
10. Confirm measurement changes do not alter profile age/height/weight, P3.1 snapshots, or target displays.
11. Verify keyboard scrolling, date/time picker, small-screen layout, Cabinet Grotesk, theme tokens, touch targets, tabs, swipes, and Android Back.
12. Repeat with an authenticated user without a profile; verify measurements remain available with no fabricated profile or target data.

## 9. Product decisions and unresolved questions

- **[Product decision required]** What does Profile “current” mean when observation time and correction-chain order differ?
- **[Product decision required]** Should UI allow correction-of-correction chains, or only offer correction on a chain leaf? Backend currently permits chains.
- **[Product decision required]** Should corrections default to original observed_at, and may correction change it?
- **[Product decision required]** Are filter dates UTC calendar dates? Earlier documentation says UTC; current SQL casts depend on session timezone.
- **[Product decision required]** Should age allow decimals, as backend currently does, or be constrained to whole years in a future approved contract?
- **[Product decision required]** How should UI label a source when its successor is outside the active date filter?
- **[Product decision required]** What account data-retention policy applies? This audit makes no deletion/retention recommendation.
- **[Verified in source]** No idempotency exists for measurement create/correction. **[Product decision required]** Decide whether mobile prevents repeat taps and treats post-timeout retries as uncertain, or whether a separately approved backend idempotency change is desired.

## 10. Risks and dependencies

- **[Verified in source]** Runtime DB availability is unverified because P2 PostgreSQL acceptance remains blocked. Source routes and migration files do not prove schema deployment.
- **[Verified in source]** List date-cast timezone may shift boundaries if the session timezone is not UTC.
- **[Verified in source]** Base POST silently ignores its accepted optional correction ID; mobile must not rely on it.
- **[Verified in source]** Backend response type declarations do not accurately express nullable corrects_measurement_id.
- **[Verified in source]** No pagination means response size grows with account history.
- **[Verified in source]** Measurement business upper bounds live in service validation; the DB DDL checks positive values and numeric scale. No DB constraint behavior was executed in this audit.
- **[Verified in source]** Measurements do not affect profile or target state today. **[Product decision required]** Any later use as calculation input needs an explicit profile/target contract and is not inferred by P3.2.
- **[Proposed implementation]** P3.2 can remain mobile-only if current contracts are accepted. If product confirms UTC date boundaries or rejects correction links on base create, make a scoped backend contract correction and test it.
- **[Verified in source]** Preferences, consent, onboarding, recommendation feedback, and P3.3 are not dependencies for this feature.

## 11. Recommended implementation sequence

1. **[Product decision required]** Resolve UTC filter semantics, correction-chain UI policy, summary semantics, age precision, correction timestamp defaults, and idempotent retry expectations.
2. **[Proposed implementation]** If UTC remains intended, make backend date-boundary SQL explicit and add focused contract/integration tests. If base create should not accept a correction link, reject that field at the route boundary. No schema change appears necessary for these contract clarifications.
3. **[Proposed implementation]** Add typed request/response parsing and list/create/correct methods to the existing personalization client using shared auth.
4. **[Proposed implementation]** Add pure history/presentation helpers and database-free tests, including that measurement mutations do not touch profile or target state.
5. **[Proposed implementation]** Add the Profile subsection with loading/empty/error/retry states, type/unit/date filters, append-only correction explanation, and accessible inline form.
6. **[Proposed implementation]** Run API/mobile type checks and database-free tests. After P2 acceptance is restored, use only the approved disposable PostgreSQL procedure.
7. **[Proposed implementation]** Complete and record Android acceptance separately from source/unit tests.

## 12. Exact files likely to change during implementation

- **[Proposed implementation]** apps/mobile/src/personalizationClientCore.ts — measurement methods/parsers.
- **[Proposed implementation]** apps/mobile/src/personalizationClient.ts — facade exports if needed.
- **[Proposed implementation]** apps/mobile/src/ProfileScreens.tsx — mount subsection in Profile.
- **[Proposed implementation]** apps/mobile/src/BodyMeasurementsSection.tsx — proposed list, form, and local state.
- **[Proposed implementation]** apps/mobile/src/measurementPresentation.ts — optional correction-chain and summary helpers after product decisions.
- **[Proposed implementation]** apps/mobile/src/personalizationClient.test.ts or a focused measurementClient.test.ts — client contract tests.
- **[Proposed implementation]** apps/mobile/src/measurementPresentation.test.ts — pure history presentation tests if a helper is introduced.
- **[Proposed implementation]** If contract fixes are approved: apps/api/src/personalizationRoutes.ts, apps/api/src/personalizationContracts.ts, apps/api/src/personalizationContracts.test.ts, and apps/api/src/personalization.integration.test.ts.
- **[Verified in source]** No schema change is required for list/create/correct based on the current DDL. This audit does not authorize executing migrations.

## 13. Read-only and Git status record

- **[Verified in source] Initial Git status:** the first command was git status --short; it showed 36 modified tracked paths and 106 untracked entries before this report. Migrations 006–012, P0–P3.1 files, and UI/UX work were already present and treated as protected.
- **[Verified in source] Final Git status:** expected to show the same 36 modified tracked paths and 107 untracked entries after adding this report. No pre-existing path was removed or intentionally edited by the audit.
- **[Verified in source]** No source, test, API, migration, configured database, database contents, or existing documentation was changed. The sole created file is docs/P3_2_BODY_MEASUREMENTS_INTEGRATION_PLAN.md.
- **[Verified in source]** No commit, destructive Git operation, migration execution, migration runner, PostgreSQL-backed test, or P3.3 implementation was performed.
