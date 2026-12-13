import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NutritionProfile, ProfileData } from "./profileClient";
import { profileStatus, createProfileFormValues, dropdownAccessibilityProps, profileFieldAccessibilityProps, profileSubmitAccessibilityProps, ProfileFormValidationError, saveProfileForm, toNutritionProfile, validateProfileForm, type ProfileSaveClient } from "./profileFormModel";

const existing: ProfileData = {
  age: 41,
  gender: "other",
  height_cm: 168.5,
  weight_kg: 72.25,
  activity_level: "lightly_active",
  goal: "weight_loss",
  bmr: 1400,
  maintenance_calories: 1925,
  target_calories: 1625,
  target_protein_g: 115.6,
  target_carbohydrates_g: 182.2,
  target_fat_g: 45.1,
};

describe("profile form model", () => {
  it("prefills every editable value from an existing profile", () => {
    assert.deepEqual(createProfileFormValues(existing), {
      age: "41",
      gender: "other",
      height_cm: "168.5",
      weight_kg: "72.25",
      activity_level: "lightly_active",
      goal: "weight_loss",
    });
  });

  it("uses the existing create defaults when no profile exists", () => {
    assert.deepEqual(createProfileFormValues(null), {
      age: "",
      gender: "male",
      height_cm: "",
      weight_kg: "",
      activity_level: "moderately_active",
      goal: "maintenance",
    });
  });

  it("creates a profile in create mode and returns the saved profile", async () => {
    const calls: string[] = [];
    const saved = { ...existing };
    const client: ProfileSaveClient = {
      createProfile: async (_profile: NutritionProfile) => { calls.push("create"); return saved; },
      updateProfile: async (_profile) => { calls.push("update"); return saved; },
    };
    let propagated: ProfileData | undefined;

    const result = await saveProfileForm({ ...createProfileFormValues(null), age: "41", height_cm: "168.5", weight_kg: "72.25" }, null, client, (profile) => { propagated = profile; });

    assert.deepEqual(calls, ["create"]);
    assert.equal(result, saved);
    assert.equal(propagated, saved);
  });

  it("updates an existing profile and propagates refreshed targets only after success", async () => {
    const calls: string[] = [];
    const refreshed = { ...existing, weight_kg: 70, target_calories: 1600 };
    const client: ProfileSaveClient = {
      createProfile: async (_profile) => { calls.push("create"); return existing; },
      updateProfile: async (profile) => {
        calls.push("update");
        assert.equal(profile.weight_kg, 70);
        return refreshed;
      },
    };
    let propagated: ProfileData | undefined;
    const values = { ...createProfileFormValues(existing), weight_kg: "70" };

    await saveProfileForm(values, existing, client, (profile) => { propagated = profile; });

    assert.deepEqual(calls, ["update"]);
    assert.equal(propagated, refreshed);
    assert.equal(propagated?.target_calories, 1600);
  });

  it("preserves unsaved values and does not report success when saving fails", async () => {
    const values = { ...createProfileFormValues(existing), weight_kg: "71.5" };
    const before = { ...values };
    let propagated = false;
    const client: ProfileSaveClient = {
      createProfile: async () => existing,
      updateProfile: async () => { throw new Error("Network unavailable"); },
    };

    await assert.rejects(saveProfileForm(values, existing, client, () => { propagated = true; }), /Network unavailable/);

    assert.deepEqual(values, before);
    assert.equal(propagated, false);
  });

  it("accepts valid backend-bounded profile inputs and converts them without truncation", () => {
    const values = { ...createProfileFormValues(existing), age: "41", height_cm: "168.5", weight_kg: "72.25" };

    assert.deepEqual(validateProfileForm(values), {});
    assert.deepEqual(toNutritionProfile(values), {
      age: 41,
      gender: "other",
      height_cm: 168.5,
      weight_kg: 72.25,
      activity_level: "lightly_active",
      goal: "weight_loss",
    });
  });

  it("requires whole-number age and rejects decimal age", () => {
    const values = { ...createProfileFormValues(existing), age: "30.5" };

    assert.match(validateProfileForm(values).age ?? "", /whole number/);
    assert.throws(() => toNutritionProfile(values), ProfileFormValidationError);
  });

  it("rejects partial numeric strings and non-finite numeric values", () => {
    const height = { ...createProfileFormValues(existing), height_cm: "175abc" };
    const infinite = { ...createProfileFormValues(existing), weight_kg: "9".repeat(400) };

    assert.match(validateProfileForm(height).height_cm ?? "", /valid height/);
    assert.match(validateProfileForm(infinite).weight_kg ?? "", /valid weight/);
  });

  it("reports field-specific errors for empty and out-of-backend-range values", () => {
    const empty = createProfileFormValues(null);
    const outsideBounds = { ...createProfileFormValues(existing), age: "150", height_cm: "300", weight_kg: "600" };

    assert.equal(validateProfileForm(empty).age, "Enter your age in whole years.");
    assert.equal(validateProfileForm(empty).height_cm, "Enter your height in centimeters.");
    assert.equal(validateProfileForm(empty).weight_kg, "Enter your weight in kilograms.");
    assert.match(validateProfileForm(outsideBounds).age ?? "", /1 and 149/);
    assert.match(validateProfileForm(outsideBounds).height_cm ?? "", /less than 300/);
    assert.match(validateProfileForm(outsideBounds).weight_kg ?? "", /less than 600/);
  });

  it("does not call the profile API and preserves entered values when validation fails", async () => {
    let calls = 0;
    const values = { ...createProfileFormValues(existing), age: "30.5", height_cm: "175abc" };
    const before = { ...values };
    const client: ProfileSaveClient = {
      createProfile: async () => { calls += 1; return existing; },
      updateProfile: async () => { calls += 1; return existing; },
    };

    await assert.rejects(saveProfileForm(values, existing, client, () => undefined), (error: unknown) => {
      assert.ok(error instanceof ProfileFormValidationError);
      assert.ok(error.fieldErrors.age);
      assert.ok(error.fieldErrors.height_cm);
      return true;
    });

    assert.equal(calls, 0);
    assert.deepEqual(values, before);
  });

  it("exposes understandable dropdown accessibility labels and selected/disabled state", () => {
    assert.deepEqual(dropdownAccessibilityProps("Gender", "Female", true, false), {
      accessibilityRole: "button",
      accessibilityLabel: "Gender: Female",
      accessibilityHint: "Double tap to close gender.",
      accessibilityState: { disabled: false, expanded: true },
    });
    assert.deepEqual(dropdownAccessibilityProps("Activity level", "Moderately active", false, true).accessibilityState, {
      disabled: true,
      expanded: false,
    });
    assert.deepEqual(profileFieldAccessibilityProps("Age", "Age must be a whole number.", true), {
      accessibilityLabel: "Age",
      accessibilityHint: "Age must be a whole number.",
      accessibilityState: { disabled: true },
    });
    assert.deepEqual(profileSubmitAccessibilityProps(true, false), {
      accessibilityRole: "button",
      accessibilityLabel: "Saving profile",
      accessibilityHint: "Saves your profile and nutrition setup.",
      accessibilityState: { disabled: true, busy: true },
    });
    assert.deepEqual(profileSubmitAccessibilityProps(false, true).accessibilityState, { disabled: false, busy: false });
  });
});

it("only a completed successful empty profile request permits setup", () => {
  assert.equal(profileStatus(false, null, existing), "loaded");
  assert.equal(profileStatus(true, null, null), "loading");
  assert.equal(profileStatus(false, "Unavailable", null), "failed");
  assert.equal(profileStatus(false, null, null), "missing");
});

it("discarding an edited draft leaves the saved profile and reopened form unchanged", () => {
  const draft = createProfileFormValues(existing);
  draft.height_cm = "0";
  draft.weight_kg = "95";
  assert.ok(validateProfileForm(draft).height_cm);
  const reopened = createProfileFormValues(existing);
  assert.equal(reopened.height_cm, "168.5");
  assert.equal(reopened.weight_kg, "72.25");
});
