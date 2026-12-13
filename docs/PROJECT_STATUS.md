# SmartMeal project status

**14 December 2026 · main · MVP feature and UI freeze**

Stages 0–8 are implemented. Stage 9 verification is in progress. Stage 10 release and demonstration preparation is pending. The MVP is suitable for a supervised local academic demonstration. Production approval remains open.

[Setup and demo](../README.md) · [Technical guide](TECHNICAL_GUIDE.md)

## Current scope

| Workflow | What the user can do |
| --- | --- |
| Account | Register, log in, resume a session and log out |
| Profile | Set age, gender, height, weight and activity level. Select weight loss, maintenance or muscle gain. Review current and historical nutrition targets. |
| Daily intake | Search catalog foods, log meals and compare consumed nutrition with daily calorie and macronutrient targets on Home |
| Planning | Select a date, review deterministic recommendations and adjust planned foods and portions. Planned totals are projections. Logging records consumption. |
| Pantry and shopping | Track inventory, link items to foods, compare a day's plan against stock, generate a list and record quantities received to update stock |

The project chose deterministic recommendations using remaining nutrition, catalog data and linked stock. No generative model or trained ranking model is used. A demo can follow the R5 sequence below, showing how planning, logging and receiving purchases affect different records.

## Discontinued features

R4 retired Body Measurements tracking and Food Preferences management, including their screens and routes. Height and weight remain editable profile inputs for nutrition calculations. They are independent of the retired measurement history. Legacy tables and migrations 011–012 remain intact. No destructive cleanup was performed. See [storage safeguards](TECHNICAL_GUIDE.md#7-database-and-migrations).

## Implementation stages

| Stage | Delivered scope or next gate | State |
| --- | --- | --- |
| 0 | npm workspaces, Expo, Fastify, PostgreSQL, health checks | Implemented |
| 1 | Accounts, JWT access, refresh sessions and secure mobile storage | Implemented |
| 2 | Profiles, BMR, TDEE and macro calculations | Implemented |
| 3 | Food catalog, search and detail | Implemented |
| 4 | Meal logging and daily nutrition dashboard | Implemented |
| 5 | Pantry and manual shopping list | Implemented |
| 6 | Deterministic food ranking and portions | Implemented |
| 7 | Single-day planning by date, serving precision and projections | Implemented |
| 8 | Smart shopping snapshots, receipts and inventory synchronization | Implemented |
| 9 | Integration, security, runtime and documentation verification | In progress |
| 10 | Release, deployment and final demonstration | Pending |

Implementation describes delivered functionality. Automated checks, device observations and formal release approval are recorded separately.

## Milestones and Git checkpoints

| Round | Evidence |
| --- | --- |
| R1 | Project recovery and restoration of the development baseline |
| R2 | Automated verification of API units, mobile tests and TypeScript |
| R3 | Local runtime smoke testing, recorded separately. No item count is established here. |
| R4 | Scope and UI stabilization, profile simplification and physical acceptance |
| R5 | End-to-end Android acceptance across the complete MVP flow |
| R6 | Documentation work in progress. R6A aligned the MVP record. R6A.1 consolidates documentation and removes incidental outputs. No release sign-off. |

Git preserves Stage 4 at `4f9b0da`, Stage 5 at `afdefe3`, Stage 8 at `b072633` and core nutrition and grocery stabilization at `f4e85a9`. R4 commit `905cdbb6db40620891ea09a5a95d7b440d5b6d1f` matched local and remote main at R6A.1 preflight. Retrieve tracked historical reports with `git show 905cdbb:docs/<filename>` after substituting the historical filename.

Earlier personalization work introduced optional setup, profile editing, primary goals and historical targets. P2 added test database guards and primary-goal locking. P3 Android goal acceptance preceded R4 scope reduction. The older plan and profile reports describe previous builds. Their retired workflows and earlier test counts are excluded from the current baseline.

## Automated verification

| Recorded check | Result |
| --- | --- |
| API unit tests | 114/114 PASS |
| Mobile tests | 175/175 PASS |
| **Automated total** | **289/289 PASS** |
| API TypeScript | PASS |
| Mobile TypeScript | PASS |

R6A.1 reran both suites and both TypeScript checks on 14 December 2026 and reproduced the prior baseline with zero failed, skipped or cancelled tests. Type checks are separate from test counts. PostgreSQL integration remains pending. See [verification commands](TECHNICAL_GUIDE.md#21-testing-architecture-and-commands).

## Physical Android acceptance

The developer confirmed **60/60** cumulative R4 checks and **16/16** R5 checks. The combined **76/76** counts manual checklist entries that may overlap. It excludes R3 smoke testing and earlier stage walkthroughs. These checks were not independently rerun during documentation cleanup.

### R5 developer-confirmed walkthrough

| # | Check | Result |
| --- | --- | --- |
| 1 | Account registration | PASS |
| 2 | Initial profile setup | PASS |
| 3 | Nutrition goal | PASS |
| 4 | Home dashboard | PASS |
| 5 | Inventory setup | PASS |
| 6 | Meal recommendations | PASS |
| 7 | Daily meal plan | PASS |
| 8 | Smart shopping list | PASS |
| 9 | Purchase workflow | PASS |
| 10 | Meal logging | PASS |
| 11 | Dashboard synchronization | PASS |
| 12 | Goal update | PASS |
| 13 | Session persistence | PASS |
| 14 | Account isolation | PASS |
| 15 | Removed features | PASS |
| 16 | Logout and login | PASS |

Check 14 covers the observed account-switching workflow only. Comprehensive authorization and database isolation remain unverified.

## Open issues and prioritized roadmap

### Stage 9 verification

1. **PostgreSQL integration.** Follow the [disposable server procedure](TECHNICAL_GUIDE.md#postgresql-integration-runbook). Verify clean and upgrade migrations, constraints, append-only histories, goal locking, same-day snapshot ordering, cross-user queries, concurrent purchases and Stage 0–8 regressions. Earlier audits observed fixture-like accounts and recorded migration 012 in one local environment. Current ledger and fixture state are unknown. Review provenance before any cleanup.
2. **Security and privacy.** Review authorization for every protected resource, session rotation and logout ownership, secrets, error leakage, input validation and transport. Decide recommendation-context retention before deployment. Test failure recovery and API performance.
3. **Navigation and data quality.** The standalone Food Search state has no clear forward entry from normal tabs. Use Plan's add-food path for demonstrations. Verify small-screen keyboard access, large text and form controls. Review seed nutrient values against reliable sources and assess the shared female/other calculation branch. Shopping requires linked foods and compatible units.
4. **Release evidence.** Verify a standalone Android build outside Expo Go, revisit the device flow and reconcile results with the technical guide. Keep changes outside the freeze subject to separate authorization.

### Stage 10 release requirements

After Stage 9 review, prepare versioned artifacts, deployment settings, migration and rollback plans, a release checklist and a rehearsed demo covering the R5 flow. Document limitations and obtain final release approval.

## Future ideas outside current scope

Consider weekly analytics, pantry expiry reminders with opt-in, copying plans between dates, catalog expansion and ranking variety. Additional goal types, lifestyle options, account export and deletion require product and privacy decisions. Any future explanation provider would require separate approval and could not change nutrition calculations.

## Maintaining this record

Update this file at each checkpoint with date, commit, scope changes, test commands, pass/fail/skip counts and evidence source. Keep database, automated and physical results separate. Close findings only with evidence and retain earlier records through Git. Update the [README](../README.md) for onboarding changes and the [technical guide](TECHNICAL_GUIDE.md) for schema, API or calculation changes.
