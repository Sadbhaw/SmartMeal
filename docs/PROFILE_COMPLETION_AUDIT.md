# SmartMeal Profile Page Completion Audit

> Historical record. [Current R4 scope](R4_PROFILE_SCOPE.md) supersedes tracking workflows, routes and file references here.

**Scope:** Static, read-only review of the Profile screen and its directly connected clients, shared components, app navigation/authentication, and existing P3 acceptance reports. No tests or runtime/device checks were run for this audit.

## Executive summary

The Profile page brings together the four expected first-release responsibilities: profile information and nutrition setup, primary goal and target history, body-measurement history, and food likes/dislikes. The sections are independently loaded and generally provide empty, error/retry, mutation, and success feedback. Source inspection also shows that Profile remains part of the existing five-tab navigation, can be opened without a profile, and uses the shared authenticated API client.

**Assessment: functionally broad and close to first-release complete, with a small number of release-readiness items.** The clearest correctness gap is the legacy profile form's permissive numeric conversion: values such as `30.5` for age are truncated and strings with trailing non-numeric characters may be partially accepted before the server sees them. The legacy profile form controls also lack programmatic accessibility names/roles and explicit keyboard-focused behavior. These deserve a focused P1 correction. The body-measurement date filter's two minimum-width inputs may not fit on a narrow device and should be checked at the supported smallest width.

The supplied task context says physical Android verification passed for P3.1, P3.2, and P3.3A. The repository reports do not consistently substantiate that statement: the P3.3A report records a user-confirmed pass, while P3.1 and P3.2 reports still say device acceptance was not run or remains unverified. This audit does not independently claim runtime or device verification. Reconcile those acceptance records before treating the aggregate Profile as device-accepted.

No P0 issue was identified from source inspection. No claim is made that every visual or interaction behavior works at runtime.

## Existing Profile sections and responsibilities

The Profile tab is composed in [`ProfileScreens.tsx`](../apps/mobile/src/ProfileScreens.tsx):

1. **Personal Info / nutrition setup** — displays age, gender, height, weight, and activity; opens create/edit form. The form also retains the legacy primary-goal field, although the dedicated Goal Targets section is the current approved-goal interaction.
2. **Goal Targets** — [`GoalTargetsSection.tsx`](../apps/mobile/src/GoalTargetsSection.tsx) presents the approved primary goal choices, current target, target provenance/status, setup action, and up to 12 history snapshots.
3. **Body Measurements** — [`BodyMeasurementsSection.tsx`](../apps/mobile/src/BodyMeasurementsSection.tsx) shows latest observations, type/date filters, history, add and correction flows.
4. **Food Preferences** — [`FoodPreferencesSection.tsx`](../apps/mobile/src/FoodPreferencesSection.tsx) shows saved catalog-food likes/dislikes and supports catalog search, add, and confirmed removal.
5. **Edit/setup and sign out** — remains at the end of the Profile scroll content.

`ProfileDisplayScreen` wraps these in a single vertical `ScrollView`; it does not replace or add navigation destinations.

## Verified functionality from source

“Verified” in this section means directly present in inspected source, not runtime-tested.

### Profile information, editing, validation, and save

- `ProfileScreens.tsx:96–215` contains create/edit form UI. It prevents submission when age, height, or weight are empty; shows server/save errors inline and in an alert; and disables controls while saving.
- `profileFormModel.ts:12–28, 35–52` initializes fields, selects create versus update, and calls the profile client. Its numeric conversion uses `parseInt`/`parseFloat`; those parse prefixes rather than requiring the complete string to be valid. The form itself does not enforce finite values, integer age, or numeric ranges before conversion.
- `ProfileScreens.tsx:251–274` displays the profile fields when a profile exists. It does not display calculated targets in this card; those are in Goal Targets.
- `profileClientCore.ts` sends create/update bodies built from `NutritionProfile` and maps a profile `404` to `null`. Request shape is source-reviewed; ownership and server-side validation are not runtime-verified here.

### Goal Targets

- `GoalTargetsSection.tsx:11–14` defines the UI choices as weight loss, maintenance, and muscle gain.
- `GoalTargetsSection.tsx:23–44, 63–74` loads goal assignments, current target and history; errors are surfaced and loading is cleared.
- `GoalTargetsSection.tsx:79–127` provides selectable radio controls, current-goal state, current target/setup/legacy states, a setup action, retry, success/error feedback, and empty history. The section labels legacy target values unverified and limits visible history to 12 items.
- `GoalTargetsSection.tsx:48–61` submits the selected goal and reloads profile plus goal/current-target/history data after success. The UI does not locally calculate target values.

### Body Measurements

- `BodyMeasurementsSection.tsx:23–58` loads complete history (used for relationships/latest/chain state) and separately loads the filtered list, with loading and error state.
- `BodyMeasurementsSection.tsx:143–164` shows latest age/height/weight observations, correction relationships, type and UTC date filters, history, empty state, retry, and correction affordances only for detected chain leaves.
- `BodyMeasurementsSection.tsx:88–140, 167–184` validates and submits add/correction input, preserves correction history, handles conflict/uncertain outcomes, refreshes history before offering a retry, and supports cancel. The actual database and transactional guarantees are outside this UI audit.
- Date/time are manually entered as text (`BodyMeasurementsSection.tsx:176–177`); no native date/time picker is present.

### Food Preferences

- `FoodPreferencesSection.tsx:14–108` loads preferences, resolves catalog names, searches, prevents duplicate concurrent mutations, adds likes/dislikes, removes only after confirmation, and refreshes after mutation.
- `FoodPreferencesSection.tsx:121–153` renders loading, empty, error/retry, success/error, search/no-results, and add/remove states. This UI is specifically catalog-linked likes/dislikes; it does not present dietary-choice options.
- P3.3A's implementation report says preferences are not currently consumed by recommendation logic; they do not change nutrition calculations (`docs/P3_3A_FOOD_PREFERENCES_IMPLEMENTATION_REPORT.md:13–17`). That is consistent with the documented P3.3A scope, not a Profile-screen defect.

### Loading, failures, authentication, and navigation

- `GoalTargetsSection.tsx`, `BodyMeasurementsSection.tsx`, and `FoodPreferencesSection.tsx` each manage their own load/mutation states and expose retry paths for load failures. Profile details have a retry panel at `ProfileScreens.tsx:251`.
- `App.tsx:66–100` loads profile data, distinguishes `null` from an error through the profile client's 404 mapping, and increments a refresh revision when a profile changes. A no-profile response therefore does not itself force the user into profile setup.
- `App.tsx:53–64, 284–390` retains the Home, Meals, Plan, Groceries, and Profile tab order and tab swipe behavior. Source shows Profile is mounted as the final tab without removing existing tab routes.
- `profileClient.ts` supplies `authClient` to the profile client. `authClient.ts` and `authenticatedRequest.ts:64–131` implement a shared refresh promise, retry the rejected request once, and clear tokens/notify listeners on refresh failure. `AuthContext.tsx` is the session owner. This is source evidence only; this audit did not exercise expiry or concurrent requests.
- Profile mutations and personalization endpoints use authenticated clients; the inspected UI does not send a client ownership ID in profile create/update calls. This review did not re-audit backend authorization.

### Accessibility, visual consistency, and small-screen source observations

- Shared components in `components.tsx:23–116` provide reusable scroll, section headers, surfaces, and buttons; common button components use button roles, labels, disabled/busy state. `theme.ts` defines the common colors, spacing, typography, and a 48 dp touch-target token.
- Goal radios expose radio roles and checked state; body type filters expose button roles/selected state; food search and removal have labels, and preference choices expose selected state (`GoalTargetsSection.tsx:83–91`, `BodyMeasurementsSection.tsx:152–153`, `FoodPreferencesSection.tsx:114, 137–142`).
- The profile form's four numeric fields have visible adjacent text labels but no `accessibilityLabel`/`accessibilityHint`; its custom dropdowns and submit button do not declare button/selected/disabled semantics (`ProfileScreens.tsx:52–91, 139–214`). Body measurement type/unit chips and “Correct” also do not expose selected/role state in the current source (`BodyMeasurementsSection.tsx:162, 170–175`). This creates inconsistent assistive-technology support across Profile.
- Profile uses older local styles and a 28 px page title (`ProfileScreens.tsx:300–323`); the new sections use `SectionHeader`, `Surface`, and shared theme typography. They share theme colors, surfaces, borders and spacing, but the mixed implementation produces modest typography/control inconsistency. No visual snapshot was taken.
- The two date filter inputs each set `flex: 1` and `minWidth: 135` in a horizontal row (`BodyMeasurementsSection.tsx:153, 194`). At narrow content widths, both minimums plus the gap may exceed the available width. This is a static layout risk, not a confirmed device defect. The Profile itself is one long scroll page, so reaching the lower sections requires scrolling.
- Text inputs are in scroll views, but inspected Profile form code does not set `keyboardShouldPersistTaps` or use a `KeyboardAvoidingView`. Keyboard overlap/tap behavior therefore remains a device-acceptance check; this audit did not reproduce a failure.

## Issues and priorities

Priority meanings: **P0** blocks basic use or risks user data; **P1** should be addressed for first-release correctness/accessibility; **P2** is polish or needs validation before deciding whether to change.

### P0

- **None identified from the inspected source.** This is not a runtime assurance.

### P1

1. **Strict profile numeric validation is incomplete.** `profileFormModel.ts:21–28` parses numeric prefixes, while `ProfileScreens.tsx:104–110` checks only whether the strings are empty. Validate complete finite numeric strings, whole-year age, and approved API bounds before sending; show actionable field-specific errors and preserve entered values. Confirm backend bounds rather than inventing new ones.
2. **Profile form controls lack programmatic labels and semantics.** Add accessibility labels/roles/state to age, gender, height, weight, activity, goal, and save controls. Keep visible labels. Consider error association and keyboard submission/dismissal behavior. This is a first-release accessibility gap rather than evidence of a blocked visual flow.

### P2

1. **Narrow-width filter layout needs validation.** Confirm date filters fit at the smallest supported Android width and with font scaling; if not, stack them responsively. Also verify long history labels and buttons at larger text sizes.
2. **Measurement entry uses free-text UTC date/time.** The inputs are labeled and their format is explained, but a picker or stronger input affordance could reduce entry errors. The audit does not recommend adding one without confirming the product's desired input behavior.
3. **Control accessibility is inconsistent in measurement filters/form.** Add selected state and button roles to measurement type/unit chips and a role/label to “Correct”; review grouping and focus order. Food and goal controls already expose more of this state.
4. **Acceptance documentation is stale/inconsistent.** P3.1 says physical Android checklist not run and acceptance pending (`docs/P3_1_GOALS_AND_NUTRITION_TARGETS_REPORT.md:58, 69, 86–90`). P3.2 says physical acceptance remains unverified (`docs/P3_2_BODY_MEASUREMENTS_IMPLEMENTATION_REPORT.md:3–5, 42, 59`). P3.3A records a user-confirmed Android pass (`docs/P3_3A_FOOD_PREFERENCES_IMPLEMENTATION_REPORT.md:3–9, 35–45`). Given the task context's pass confirmation, reconcile P3.1/P3.2 evidence in the relevant acceptance records; no such documentation was modified in this read-only audit.

## First-release blockers and optional polish

**Recommended before first release:** strict profile input validation and accessible labels/semantics for the profile form. Confirm actual Android keyboard behavior and the narrowest supported layout. Reconcile P3.1/P3.2 device acceptance records so the release evidence agrees with the supplied pass context.

**Optional polish:** responsive filter stacking if small-width validation shows clipping; structured date/time entry if usability testing supports it; align the legacy profile heading/form styling more closely with shared components; complete accessibility-state coverage on measurement chips and actions.

No additional Profile feature is indicated by this audit. Existing responsibilities are present; recommendations are limited to correctness, accessibility, responsive behavior, and acceptance evidence.

## Minimal follow-up

1. Strictly validate profile number input against existing server rules before conversion/submission and report field-level errors.
2. Add accessible names and selection/disabled semantics to Profile form controls and the remaining measurement controls.
3. Test keyboard visibility, focus, scroll-to-focused-field, and filter wrapping on the smallest supported Android screen and with larger system text.
4. If physical passes occurred as stated in the current task context, update P3.1/P3.2 acceptance records through their respective report-update work so evidence is consistent. This audit does not certify those tests.

## Git and preservation record

- **Initial status:** captured before inspection using `git status --short`: **36 modified tracked paths and 122 untracked paths**. The requested audit report did not exist at that point.
- **Final status:** **36 modified tracked paths and 125 untracked paths**. The increase is this report plus two additional untracked paths, `apps/mobile/src/groceryListState.ts` and `apps/mobile/src/groceryListState.test.ts`, which were not in the initial status snapshot. They were left untouched. Existing work remains present; no pre-existing tracked or untracked path was intentionally edited or removed.
- No source, test, migration, configuration, or existing documentation file was changed. No test was run. No database was connected to, queried, or modified. No migration was run. No destructive Git operation or commit was performed.

The audit is based on static source and existing reports; the user's stated physical Android passes are treated as context, not as tests independently observed during this task.
