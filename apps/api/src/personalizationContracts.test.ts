import assert from "node:assert/strict";
import test from "node:test";
import {
  ContractValidationError,
  parseConsentEventRequest,
  feedbackIdempotencyReplayMatches,
  parseGoalAssignmentRequest,
  parseIdempotencyKey,
  parseLifestylePreferenceRequest,
  parseOnboardingProgressRequest,
  parseRecommendationFeedbackRequest,
  parseTargetHistoryQuery,
} from "./personalizationContracts.js";

const rejects = (run: () => unknown) => assert.throws(run, ContractValidationError);

test("goal contract enforces supported primary goal domain", () => {
  assert.equal(parseGoalAssignmentRequest({ goal_code: "maintenance", goal_category: "nutrition", assignment_type: "primary" }).goal_code, "maintenance");
  rejects(() => parseGoalAssignmentRequest({ goal_code: "meal_prep", goal_category: "practical", assignment_type: "secondary" }));
  rejects(() => parseGoalAssignmentRequest({ goal_code: "meal_prep", goal_category: "practical", assignment_type: "primary" }));
  rejects(() => parseGoalAssignmentRequest({ goal_code: "weight_loss", goal_category: "nutrition", assignment_type: "secondary" }));
});

test("target history accepts calendar dates only", () => {
  assert.deepEqual(parseTargetHistoryQuery({ from: "2026-11-01", to: "2026-11-06" }), { from: "2026-11-01", to: "2026-11-06" });
  rejects(() => parseTargetHistoryQuery({ from: "2026-02-30" }));
  rejects(() => parseTargetHistoryQuery({ user_id: 4 }));
});

test("lifestyle contract requires a versioned object value", () => {
  assert.equal(parseLifestylePreferenceRequest({ preference_code: "cooking_time", schema_version: 32767, preference_value: { minutes: 20 } }).schema_version, 32767);
  rejects(() => parseLifestylePreferenceRequest({ preference_code: "cooking_time", schema_version: 1, preference_value: [20] }));
  rejects(() => parseLifestylePreferenceRequest({ preference_code: "cooking_time", schema_version: 32768, preference_value: {} }));
  rejects(() => parseLifestylePreferenceRequest({ preference_code: "cooking_time", schema_version: 1.5, preference_value: {} }));
});

test("feedback contract only accepts the approved feedback codes", () => {
  const request = parseRecommendationFeedbackRequest({ context_id: "1f1d5c1f-85bb-4a7f-b10d-57f835b5122d", feedback_code: "too_expensive" });
  assert.equal(request.feedback_code, "too_expensive");
  rejects(() => parseRecommendationFeedbackRequest({ context_id: "1f1d5c1f-85bb-4a7f-b10d-57f835b5122d", feedback_code: "allergic" }));
  assert.equal(feedbackIdempotencyReplayMatches({ context_id: request.context_id, event_type: "set", feedback_code: request.feedback_code }, request), true);
  assert.equal(feedbackIdempotencyReplayMatches({ context_id: request.context_id, event_type: "set", feedback_code: "like" }, request), false);
  assert.equal(feedbackIdempotencyReplayMatches({ context_id: request.context_id, event_type: "withdraw", feedback_code: null }, request), false);
  assert.equal(feedbackIdempotencyReplayMatches({ context_id: "7d1d5c1f-85bb-4a7f-b10d-57f835b5122d", event_type: "set", feedback_code: request.feedback_code }, request), false);
});

test("consent contract records purpose-specific event and idempotency key", () => {
  assert.equal(parseConsentEventRequest({ purpose_code: "personalization", policy_version: "v1", event_type: "granted", source_code: "settings" }).event_type, "granted");
  rejects(() => parseConsentEventRequest({ purpose_code: "all", policy_version: "v1", event_type: "granted", source_code: "settings", user_id: 4 }));
  assert.equal(parseIdempotencyKey("11f1d7fd-5b18-445d-a0fc-a6c4671d7ac7"), "11f1d7fd-5b18-445d-a0fc-a6c4671d7ac7");
  rejects(() => parseIdempotencyKey("not-a-uuid"));
});

test("onboarding distinguishes unanswered, explicit none, and skipped without consent states", () => {
  const parsed = parseOnboardingProgressRequest({ flow_code: "nutrition", flow_version: "1", current_stage: "preferences", status: "in_progress", sections: [{ section_code: "food", answer_state: "explicit_none" }, { section_code: "lifestyle", answer_state: "not_answered" }] });
  assert.equal(parsed.sections[0]?.answer_state, "explicit_none");
  rejects(() => parseOnboardingProgressRequest({ flow_code: "nutrition", flow_version: "1", current_stage: "consent", status: "in_progress", sections: [{ section_code: "ai", answer_state: "granted" }] }));
  assert.equal(parseOnboardingProgressRequest({ flow_code: "nutrition", flow_version: "1", current_stage: "done", status: "completed", sections: [] }).status, "completed");
  assert.equal(parseOnboardingProgressRequest({ flow_code: "nutrition", flow_version: "1", current_stage: "done", status: "completed", sections: [{ section_code: "food", answer_state: "not_answered" }] }).sections[0]?.answer_state, "not_answered");
  assert.equal(parseOnboardingProgressRequest({ flow_code: "nutrition", flow_version: "1", current_stage: "done", status: "completed", sections: [{ section_code: "food", answer_state: "skipped" }] }).status, "completed");
});
