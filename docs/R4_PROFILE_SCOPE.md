# Profile scope after R4

Profile supports optional nutrition setup, editing age, gender, height, weight, activity and goal, primary goal assignment, current targets and target history. The API calculates nutrition from the basic profile. It does not read a separate observation history.

Body Measurements tracking and Food Preferences management are retired. Older P0–P3 plans, audits and reports describe earlier builds. Their tracking screens, acceptance steps and endpoints no longer apply. The API no longer registers GET or POST under /api/profile/measurements or /api/profile/preferences, POST /api/profile/measurements/:id/corrections or DELETE /api/profile/preferences/:id. Use the updated mobile and API builds together.

Catalog search, recommendation feedback, lifestyle settings, pantry matching, shopping generation and target snapshots are independent of the retired clients and services.

## Preserved database history

Migrations 011 and 012 remain unchanged. The dormant body_measurements and food_preferences tables preserve existing data. There is no active profile, calculation or ranking dependency on either table. Historical schema integrity tests remain relevant. User foreign keys, observation correction links, append-only triggers and the preference reference to foods still apply. Cascades can encounter history protections and referenced catalog entries may be restricted from deletion.

Physical cleanup requires separate authorization, a retention and export decision, dependency and trigger review, a verified backup with a restore rehearsal, and a new forward migration tested on an isolated copy. Never edit applied migrations or clear existing data as part of the app update.
