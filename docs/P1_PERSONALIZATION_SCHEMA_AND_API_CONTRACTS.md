# SmartMeal P1: Personalization Schema and API Contracts

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

**Status:** P1 design/contract artifact with corrective hardening prepared. Routes described here are proposed contracts; no personalization routes are active. A subsequent read-only ledger check found migration 011 already recorded as applied locally; migration 012 is drafted as a forward correction and has not been applied.

## Scope and baseline

P1 adds an additive persistence model and runtime request validators for personalization. It does not implement domain services, route handlers, onboarding UI, recommendation ranking, allergy filtering, or changes to nutrition calculations.

The repository contains migrations 001–012. A read-only inspection of the configured local database ledger first found 006–011 recorded, and direct catalog inspection confirmed that the three supported nutrition goals are the only catalog rows and no hardening triggers exist. Migrations 006–010 are currently untracked repository files but are recorded in that local database. This describes the configured local database only, not another environment. The existing runner applies missing SQL files in sorted order and records their filenames. Relevant data lives in `users`, `user_profiles`, and `foods`; profile columns hold current calculation inputs and targets, while dated measurement/target-history tables did not exist before P1. The P0 report records the profile API and calculator baseline.

Migration 011 was the next number when originally drafted. It is now applied in the configured local database. Its source has been hardened for unapplied environments, and migration 012 repeats the corrective DDL as a forward migration for databases where 011 was already applied. Migration 012 first checks for any non-approved goal catalog row. If one exists, it raises an exception with a hint requiring manual review or a separately approved taxonomy migration; the transaction aborts before replacing the constraint and does not modify catalog rows. Neither migration was executed against the configured database during corrective reviews. Existing profile tables and APIs remain the source of live profile values until P2 compatibility work is ready.

## Approved domain rules

- An account can use app features without nutrition setup. Nutrition targets and features that require them remain unavailable until setup is complete.
- Exactly one active primary nutrition goal is allowed: `weight_loss`, `maintenance`, or `muscle_gain`. Project documentation says the secondary-goal vocabulary still requires product/domain approval and does not define approved codes. Therefore no secondary goal assignment is currently available; add only via a future approved catalog migration. Goals are not averaged.
- Preserve the existing Mifflin–St Jeor calculation, activity factors, calorie adjustments, macro rules, and `other` gender BMR branch.
- Measurements are dated observations. A correction is a new observation linked to the one it corrects; do not overwrite the old row or invent historical values.
- Target snapshots record inputs, primary goal, calculator identity/version, outputs, effective time, reason/source, and supersession. A legacy row is not evidence of a verified historical target for an arbitrary prior date.
- Food preferences cover dietary choices, likes, and dislikes. Allergy/intolerance handling is out of scope and this schema does not provide allergy safety filtering.
- Lifestyle fields must have a concrete product purpose and schema. The catalog is intentionally empty pending P2 confirmation.
- Feedback codes are `like`, `not_interested`, `too_expensive`, `takes_too_long`, `does_not_match_preferences`, and `already_eaten_recently`.
- Consent is purpose-specific, versioned, and event-recorded. AI use requires a separate opt-in. Onboarding answers are distinct from consent events.
- Onboarding states distinguish `not_answered`, `answered`, `explicit_none`, and `skipped`. No inferred answers or consent are created.

## Data model

```mermaid
erDiagram
  USERS ||--o{ USER_GOALS : owns
  GOAL_CATALOG ||--o{ USER_GOALS : classifies
  USERS ||--o{ BODY_MEASUREMENTS : observes
  BODY_MEASUREMENTS o|--o{ BODY_MEASUREMENTS : corrects
  USERS ||--o{ NUTRITION_TARGET_SNAPSHOTS : has
  GOAL_CATALOG ||--o{ NUTRITION_TARGET_SNAPSHOTS : primary_goal
  NUTRITION_TARGET_SNAPSHOTS o|--o| NUTRITION_TARGET_SNAPSHOTS : supersedes
  USERS ||--o{ FOOD_PREFERENCES : chooses
  USERS ||--o{ USER_LIFESTYLE_PREFERENCES : sets
  LIFESTYLE_PREFERENCE_TYPES ||--o{ USER_LIFESTYLE_PREFERENCES : validates
  USERS ||--o{ RECOMMENDATION_CONTEXTS : receives
  RECOMMENDATION_CONTEXTS ||--o{ RECOMMENDATION_FEEDBACK : contextualizes
  USERS ||--o{ RECOMMENDATION_FEEDBACK : submits
  USERS ||--o{ USER_CONSENTS : records
  USERS ||--o{ ONBOARDING_PROGRESS : completes
  ONBOARDING_PROGRESS ||--o{ ONBOARDING_SECTION_PROGRESS : tracks
```

Migration 011 creates `goal_catalog`, `user_goals`, `body_measurements`, `nutrition_target_snapshots`, `food_preferences`, `lifestyle_preference_types`, `user_lifestyle_preferences`, `recommendation_contexts`, `recommendation_feedback`, `user_consents`, `onboarding_progress`, and `onboarding_section_progress`. Its corrected catalog constraint and the duplicate corrective DDL in migration 012 keep only approved nutrition goal entries available. A future secondary-goal vocabulary needs product/domain approval and a separate reviewed migration.

Ownership is represented by `user_id` and composite owner foreign keys where records reference each other. Partial unique indexes enforce one active primary goal and prevent duplicate active goal assignments. Measurement correction links, target supersession links, and feedback withdrawal links are owner-scoped. Insert triggers require a correction to reference a same-owner measurement of the same type, require target successors to have a later effective timestamp, and require feedback withdrawals to refer to a current set event in the same owner/context. Single-successor indexes prevent branching. Query indexes cover user timelines and current/status lookup paths.

History rows for measurements, target snapshots, recommendation feedback, and consent use database triggers to reject UPDATE/DELETE/TRUNCATE. Because rows can only point to already existing immutable predecessors, cycles cannot be introduced after insertion; a self-reference is separately rejected by existing checks. Snapshot effective-time ordering and feedback lifecycle validity are trigger-enforced. The application database role should also receive only SELECT/INSERT on these tables (plus sequence usage), not UPDATE/DELETE/TRUNCATE; role grants are deployment-specific and are not guessed in these migrations. Account erasure/retention must use a separately approved privileged workflow. Goal lifecycle rows and onboarding progress remain mutable under service rules.

Consent and target snapshots use restrictive deletion behavior to avoid silent loss of audit/history records; dependent onboarding sections and owned child rows cascade where appropriate. Account deletion therefore needs an explicit retention/deletion policy and service workflow in a later phase. No sensitive health values or consent payloads should be written to logs.

## Backfill and rollout behavior

The migration makes only these legacy inferences:

1. For a profile with a supported existing goal and no active primary assignment, it creates a primary `user_goals` row effective at migration time. Provenance identifies a legacy profile cutover. This does not claim when the user originally chose that goal.
2. For each current profile, it creates a target snapshot from the values currently stored in that profile, effective at migration time. `calculator_id` is `unknown_legacy`, `calculator_version` is null, and `legacy_unverified` is true. This snapshot must not be presented as a verified target for a prior date.
3. For users with profiles, it marks the old required setup as `legacy_complete`; it does not create optional section answers or consent events.

It does **not** backfill measurements, food preferences, lifestyle preferences, recommendation contexts/feedback, or consent. Existing profile values and behavior are not rewritten.

**Rollout gate:** The P0 profile endpoints currently write the legacy profile model and do not dual-write `user_goals` or `nutrition_target_snapshots`. Do not apply migrations in an environment until P2 has shipped compatible writes (or another explicitly coordinated compatibility mechanism). Otherwise profile edits can leave the new records stale. The configured local ledger already records 011; the current corrective work did not apply it. Migration 012's preflight will deliberately stop deployment if any unapproved catalog rows exist. Review those rows manually and obtain taxonomy approval before preparing a separate approved catalog migration; do not delete or silently convert them. Apply the drafted 012 only through a separately planned migration window after reviewing its effect on the target environment. No down migration is provided; use a reviewed forward repair or database restore if rollback is required.

## API conventions

All endpoints below are proposed contracts, not active routes. They require authenticated requests using the existing Fastify JWT `authMiddleware`. The server derives the owner from the authenticated principal; clients never send `user_id` or another owner identifier. Responses omit internal ownership fields. Runtime parsers in `apps/api/src/personalizationContracts.ts` reject unknown fields, invalid enums, invalid timestamps, malformed identifiers, and client-supplied target values. Authorization and ownership checks remain server responsibilities for P2.

Use JSON request/response bodies. Writes that may be retried accept an `Idempotency-Key` UUID header. Validation errors should return a stable 400 response with field issues; unauthorized access is 401/403, missing resources are 404, and conflicts such as a second primary goal or idempotency-key payload mismatch are 409. Never accept target calories/macros from a client as authoritative inputs.

Responses use the matching exported `*Response` shapes in the contract module (or arrays/purpose maps of those shapes): measurement responses include server `id`, `source_code`, `provenance`, and `created_at`; goal responses include `id`, status, effective dates, provenance, and timestamps; target responses include the full immutable input/calculator/output/effective/supersession record and `legacy_unverified`; preference responses include server id/timestamps; feedback responses include event and supersession ids; consent status includes `not_recorded` or the latest event; onboarding responses include server id and start/completion/update timestamps. Responses never include `user_id`. List endpoints return `{ items: [...] }`; current-target returns `{ target: NutritionTargetSnapshotResponse | null }`; consent status returns `{ purposes: ConsentPurposeStatusResponse[] }`; onboarding returns `{ progress: OnboardingProgressResponse | null }`.

### Measurements

- `GET /api/profile/measurements` — list the authenticated user’s dated observations, optionally filtered by `measurement_type` and date range.
- `POST /api/profile/measurements` — append `{ measurement_type, value, unit, observed_at }`.
- `POST /api/profile/measurements/:id/corrections` — append a corrected observation with the new value/unit/date; the server records `corrects_measurement_id` and provenance. It does not edit the original observation.

Types are `age`, `height`, and `weight`; accepted units are type-specific (`years`, `cm`/`in`, and `kg`/`lb`). The request does not accept `user_id`, source/provenance authority, or nutrition targets.

### Goals and targets

- `GET /api/profile/goals` — list current and historical goal assignments.
- `POST /api/profile/goals` — add `{ goal_code, goal_category, assignment_type }`. Only the three supported nutrition goals can be `primary`. Secondary assignments are rejected until an approved secondary-goal vocabulary exists in the catalog.
- `PATCH /api/profile/goals/:id/status` — request a lifecycle transition (`active`, `paused`, `completed`, `archived`); transition rules and effective timestamps are server-owned.
- `POST /api/profile/goals/:id/make-primary` — replace the active primary as one transaction and create a new target snapshot when P2 recalculation is valid.
- `GET /api/profile/targets/current` — return the current server-calculated snapshot, including its legacy verification marker.
- `GET /api/profile/targets/history?from=YYYY-MM-DD&to=YYYY-MM-DD` — return verified snapshots for the requested period and clearly mark unavailable/unverified history.

There is no client target-write endpoint. Secondary goals do not enter calculator inputs. Historical summaries must not reconstruct a value where no reliable snapshot exists.

### Food and lifestyle preferences

- `GET /api/profile/preferences`; `POST /api/profile/preferences`; `DELETE /api/profile/preferences/:id` — manage `dietary_choice`, `food_like`, and `food_dislike` records. Dietary choices use a stable preference code; likes/dislikes reference a catalog food or a validated display value.
- `GET /api/profile/lifestyle`; `PUT /api/profile/lifestyle` — read/replace versioned preference objects whose codes are present in the server-owned lifestyle catalog. P2 should seed only fields with a documented product purpose.

Allergy/intolerance codes are rejected as unsupported by this contract.

### Recommendation feedback

- Recommendation responses in a future phase may include an opaque server-issued `context_id`; clients cannot create or edit recommendation contexts.
- `POST /api/recommendation-feedback` — `{ context_id, feedback_code }` with an idempotency header.
- `POST /api/recommendation-feedback/:id/withdraw` — append a withdrawal event referencing the prior feedback. Do not mutate the original event.

The endpoint accepts only the six approved codes listed above. A `set` is a root event. A withdrawal references a current `set` row for the same authenticated user and context; the database trigger locks that row and rejects invalid/repeated withdrawals. Append-only triggers preserve the event record. The unique `(user_id, idempotency_key)` constraint makes keys one-use per user: a retry with the same key and identical set payload returns the original response, while reuse with a different payload returns 409. This replay comparison/response behavior is a required P2 transactional service rule, not implemented by the parser or database constraint alone. Context ownership must be verified against the authenticated user.

### Consent and onboarding

- `GET /api/profile/consents` — return current purpose-specific status and latest event, including `not_recorded` where no decision exists.
- `POST /api/profile/consents/events` — append `{ purpose_code, policy_version, event_type, source_code }`, where `event_type` is `granted` or `withdrawn`; use an idempotency header. AI processing has its own purpose and explicit opt-in.
- `GET /api/profile/onboarding` and `PUT /api/profile/onboarding` — read/upsert flow version, stage/status, and section states. A completed request must contain at least one section and no `not_answered` states. The parser cannot know the server-defined required-section catalog; before committing completion, P2 must transactionally verify that every required section is represented and resolved, and must ensure `answered` corresponds to persisted answer data. Optional sections may be `skipped`; `skipped` is not `explicit_none`. The request cannot encode consent; consent remains a separate event stream.

Do not infer opt-in from onboarding completion, use, or profile completeness. Later export/deletion work must include this data under an explicit policy.

## Contract implementation

`apps/api/src/personalizationContracts.ts` exports request/response and database record types separately, plus pure validators for measurements, goal assignments/lifecycle, target history filters, food/lifestyle preferences, feedback, idempotency keys, consent events, and onboarding progress. Lifestyle versions must fit PostgreSQL `SMALLINT` (1–32767). It has no database dependency, service behavior, or route registration. `apps/api/src/personalizationContracts.test.ts` covers parser behavior, including owner/target injection, unavailable secondary goals, invalid preference types, idempotency replay matching, invalid feedback, dates, and onboarding completion rules. `apps/api/src/personalizationSchema.test.ts` contains static migration-source assertions only. `apps/api/src/personalizationPostgres.test.ts` runs migration 012 against minimal fixtures in a separately named, loopback-only disposable database; it tests PostgreSQL constraints/triggers plus both the valid-catalog and incompatible-catalog preflight paths, but does not execute migration 011 or the migration runner. This is not full-schema migration verification.

P2 should call these parsers at route boundaries, then add authentication/ownership enforcement, transactional persistence, onboarding required-section validation, exact idempotency replay handling, and typed error mapping. Use a non-owner application DB role that lacks historical UPDATE/DELETE/TRUNCATE privileges. PostgreSQL trigger tests ran against a disposable isolated fixture; full-schema migration tests and transactional service tests remain deferred. Schema migration, route activation, and dual-write rollout should be coordinated as one deployment plan.

## Explicitly deferred

- P2 domain services, API route registration, migration integration tests, and dual-write compatibility.
- P3 onboarding/profile UI, consent UX, export, and deletion flows.
- P4 ranking/personalization logic, feedback learning, and recommendation context issuance.
- Allergy/intolerance data and safety filtering.
- Nutrition formula changes, inferred measurements, fabricated historical targets, and historical summaries without reliable snapshots.
