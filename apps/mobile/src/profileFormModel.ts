import { NutritionProfile, ProfileData } from "./profileClient";

export interface ProfileFormValues {
  age: string;
  gender: NutritionProfile["gender"];
  height_cm: string;
  weight_kg: string;
  activity_level: NutritionProfile["activity_level"];
  goal: NutritionProfile["goal"];
}

export const createProfileFormValues = (profile?: ProfileData | null): ProfileFormValues => ({
  age: profile ? String(profile.age) : "",
  gender: profile?.gender ?? "male",
  height_cm: profile ? String(profile.height_cm) : "",
  weight_kg: profile ? String(profile.weight_kg) : "",
  activity_level: profile?.activity_level ?? "moderately_active",
  goal: profile?.goal ?? "maintenance",
});

export type ProfileFormField = keyof ProfileFormValues;
export type ProfileFormFieldErrors = Partial<Record<ProfileFormField, string>>;

/** Keep these bounds aligned with validateProfile in apps/api/src/nutrition.ts. */
const PROFILE_INPUT_BOUNDS = {
  age: { minExclusive: 0, maxExclusive: 150 },
  height_cm: { minExclusive: 0, maxExclusive: 300 },
  weight_kg: { minExclusive: 0, maxExclusive: 600 },
} as const;

const DECIMAL_INPUT = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
const WHOLE_NUMBER_INPUT = /^\d+$/;

export const validateProfileForm = (values: ProfileFormValues): ProfileFormFieldErrors => {
  const errors: ProfileFormFieldErrors = {};
  const ageText = values.age.trim();
  const heightText = values.height_cm.trim();
  const weightText = values.weight_kg.trim();

  if (!ageText) errors.age = "Enter your age in whole years.";
  else if (!WHOLE_NUMBER_INPUT.test(ageText) || !Number.isFinite(Number(ageText))) errors.age = "Age must be a whole number of years.";
  else if (Number(ageText) < PROFILE_INPUT_BOUNDS.age.minExclusive || Number(ageText) >= PROFILE_INPUT_BOUNDS.age.maxExclusive) errors.age = "Age must be between 1 and 149 years.";

  if (!heightText) errors.height_cm = "Enter your height in centimeters.";
  else if (!DECIMAL_INPUT.test(heightText) || !Number.isFinite(Number(heightText))) errors.height_cm = "Enter a valid height using numbers only.";
  else if (Number(heightText) <= PROFILE_INPUT_BOUNDS.height_cm.minExclusive || Number(heightText) >= PROFILE_INPUT_BOUNDS.height_cm.maxExclusive) errors.height_cm = "Height must be greater than 0 and less than 300 cm.";

  if (!weightText) errors.weight_kg = "Enter your weight in kilograms.";
  else if (!DECIMAL_INPUT.test(weightText) || !Number.isFinite(Number(weightText))) errors.weight_kg = "Enter a valid weight using numbers only.";
  else if (Number(weightText) <= PROFILE_INPUT_BOUNDS.weight_kg.minExclusive || Number(weightText) >= PROFILE_INPUT_BOUNDS.weight_kg.maxExclusive) errors.weight_kg = "Weight must be greater than 0 and less than 600 kg.";

  return errors;
};

export class ProfileFormValidationError extends Error {
  constructor(public readonly fieldErrors: ProfileFormFieldErrors) {
    super("Please correct the highlighted profile fields.");
    this.name = "ProfileFormValidationError";
  }
}

export const toNutritionProfile = (values: ProfileFormValues): NutritionProfile => {
  const fieldErrors = validateProfileForm(values);
  if (Object.keys(fieldErrors).length > 0) throw new ProfileFormValidationError(fieldErrors);

  return {
    age: Number(values.age.trim()),
    gender: values.gender,
    height_cm: Number(values.height_cm.trim()),
    weight_kg: Number(values.weight_kg.trim()),
    activity_level: values.activity_level,
    goal: values.goal,
  };
};

export const dropdownAccessibilityProps = (
  label: string,
  selectedLabel: string,
  expanded: boolean,
  disabled = false,
) => ({
  accessibilityRole: "button" as const,
  accessibilityLabel: `${label}: ${selectedLabel}`,
  accessibilityHint: `Double tap to ${expanded ? "close" : "choose"} ${label.toLowerCase()}.`,
  accessibilityState: { disabled, expanded },
});

export const profileFieldAccessibilityProps = (label: string, hint: string, disabled = false) => ({
  accessibilityLabel: label,
  accessibilityHint: hint,
  accessibilityState: { disabled },
});

export const profileSubmitAccessibilityProps = (isSaving: boolean, isEditing: boolean) => ({
  accessibilityRole: "button" as const,
  accessibilityLabel: isSaving ? "Saving profile" : isEditing ? "Save profile changes" : "Create profile",
  accessibilityHint: "Saves your profile and nutrition setup.",
  accessibilityState: { disabled: isSaving, busy: isSaving },
});

export interface ProfileSaveClient {
  createProfile: (profile: NutritionProfile) => Promise<ProfileData>;
  updateProfile: (profile: Partial<NutritionProfile>) => Promise<ProfileData>;
}

export const saveProfile = (
  profile: NutritionProfile,
  existingProfile: ProfileData | null | undefined,
  client: ProfileSaveClient
): Promise<ProfileData> => existingProfile
  ? client.updateProfile(profile)
  : client.createProfile(profile);

export const saveProfileForm = async (
  values: ProfileFormValues,
  existingProfile: ProfileData | null | undefined,
  client: ProfileSaveClient,
  onSaved: (profile: ProfileData) => void
): Promise<ProfileData> => {
  const fieldErrors = validateProfileForm(values);
  if (Object.keys(fieldErrors).length > 0) throw new ProfileFormValidationError(fieldErrors);
  const saved = await saveProfile(toNutritionProfile(values), existingProfile, client);
  onSaved(saved);
  return saved;
};

export function profileStatus(loading: boolean, error: string | null, profile: ProfileData | null) {
  if (loading) return "loading";
  if (error !== null) return "failed";
  return profile ? "loaded" : "missing";
}
