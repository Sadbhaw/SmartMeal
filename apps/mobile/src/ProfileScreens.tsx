import React, { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TextInput,
  Alert,
} from "react-native";
import { profileClient, ProfileData } from "./profileClient";
import { profileStatus, createProfileFormValues, dropdownAccessibilityProps, profileFieldAccessibilityProps, profileSubmitAccessibilityProps, saveProfileForm, validateProfileForm, type ProfileFormField, type ProfileFormFieldErrors } from "./profileFormModel";
import { typography, fontFamilies, colors, radii, sizes, spacing } from "./theme";
import { GoalTargetsSection } from "./GoalTargetsSection";
import { PageHeader, Surface, LoadingState, SecondaryButton, PrimaryButton, StatePanel } from "./components";

const ACTIVITY_LEVELS = [
  { label: "Sedentary (little/no exercise)", value: "sedentary" },
  { label: "Lightly Active (1-3 days/week)", value: "lightly_active" },
  { label: "Moderately Active (3-5 days/week)", value: "moderately_active" },
  { label: "Very Active (6-7 days/week)", value: "very_active" },
  { label: "Extra Active (physical job)", value: "extra_active" },
];

const GOALS = [
  { label: "Weight Loss", value: "weight_loss" },
  { label: "Maintenance", value: "maintenance" },
  { label: "Muscle Gain", value: "muscle_gain" },
];

const GENDERS = [
  { label: "Male", value: "male" },
  { label: "Female", value: "female" },
  { label: "Other", value: "other" },
];

const formatMeasurement = (value: number, maximumFractionDigits = 3) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits }).format(value);

interface DropdownProps<T extends string> {
  label: string;
  value: T;
  options: Array<{ label: string; value: T }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}

const Dropdown = <T extends string>({ label, value, options, onChange, disabled }: DropdownProps<T>) => {
  const [isOpen, setIsOpen] = useState(false);
  const selectedLabel = options.find((o) => o.value === value)?.label || label;

  return (
    <View>
      <TouchableOpacity
        style={[styles.dropdownButton, disabled && styles.disabled]}
        {...dropdownAccessibilityProps(label, selectedLabel, isOpen, Boolean(disabled))}
        onPress={() => !disabled && setIsOpen(!isOpen)}
        disabled={disabled}
      >
        <Text style={styles.dropdownButtonText}>{selectedLabel}</Text>
        <Text style={styles.dropdownArrow}>{isOpen ? "▲" : "▼"}</Text>
      </TouchableOpacity>
      {isOpen && (
        <View style={styles.dropdownMenu} accessibilityRole="radiogroup" accessibilityLabel={label}>
          {options.map((option) => (
            <TouchableOpacity
              key={option.value}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityHint={`Select ${option.label} for ${label.toLowerCase()}.`}
              accessibilityState={{ checked: value === option.value, disabled }}
              style={[
                styles.dropdownItem,
                value === option.value && styles.dropdownItemSelected,
              ]}
              onPress={() => {
                onChange(option.value);
                setIsOpen(false);
              }}
            >
              <Text
                style={[
                  styles.dropdownItemText,
                  value === option.value && styles.dropdownItemTextSelected,
                ]}
              >
                {option.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
};

export const ProfileFormScreen: React.FC<{
  initialProfile?: ProfileData | null;
  onCancel: () => void;
  onProfileSaved: (profile: ProfileData) => void;
}> = ({ initialProfile, onCancel, onProfileSaved }) => {
  const submitting = React.useRef(false);
  const [formData, setFormData] = useState(() => createProfileFormValues(initialProfile));
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<ProfileFormFieldErrors>({});

  const updateField = (field: ProfileFormField, value: string) => {
    setErrors([]);
    setFormData((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const renderFieldError = (field: ProfileFormField) => fieldErrors[field]
    ? <Text accessibilityRole="alert" style={styles.fieldError}>{fieldErrors[field]}</Text>
    : null;

  const handleSubmit = async () => {
    if (submitting.current) return;
    setErrors([]);
    const validationErrors = validateProfileForm(formData);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    submitting.current = true;
    setIsLoading(true);
    try {
      await saveProfileForm(formData, initialProfile, profileClient, onProfileSaved);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save your profile.";
      setErrors([message]);
    } finally {
      submitting.current = false;
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <PageHeader title={initialProfile ? "Edit profile" : "Create profile"} />
        <View style={styles.formGroup}>
          <Text style={styles.label}>Age (years)</Text>
          <TextInput
            style={styles.input}
            {...profileFieldAccessibilityProps("Age", fieldErrors.age ?? "Enter your age as a whole number of years, from 1 to 149.", isLoading)}
            placeholder="30"
            keyboardType="numeric"
            value={formData.age}
            onChangeText={(text) => updateField("age", text)}
            editable={!isLoading}
          />
          {renderFieldError("age")}
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Gender</Text>
          <Dropdown
            label="Gender"
            value={formData.gender}
            options={GENDERS}
            onChange={(value: string) => updateField("gender", value)}
            disabled={isLoading}
          />
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Height (cm)</Text>
          <TextInput
            style={styles.input}
            {...profileFieldAccessibilityProps("Height", fieldErrors.height_cm ?? "Enter your height in centimeters, greater than 0 and less than 300.", isLoading)}
            placeholder="180"
            keyboardType="decimal-pad"
            value={formData.height_cm}
            onChangeText={(text) => updateField("height_cm", text)}
            editable={!isLoading}
          />
          {renderFieldError("height_cm")}
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Weight (kg)</Text>
          <TextInput
            style={styles.input}
            {...profileFieldAccessibilityProps("Weight", fieldErrors.weight_kg ?? "Enter your weight in kilograms, greater than 0 and less than 600.", isLoading)}
            placeholder="80"
            keyboardType="decimal-pad"
            value={formData.weight_kg}
            onChangeText={(text) => updateField("weight_kg", text)}
            editable={!isLoading}
          />
          {renderFieldError("weight_kg")}
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Activity Level</Text>
          <Dropdown
            label="Activity level"
            value={formData.activity_level}
            options={ACTIVITY_LEVELS}
            onChange={(value: string) => updateField("activity_level", value)}
            disabled={isLoading}
          />
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Goal</Text>
          <Dropdown
            label="Goal"
            value={formData.goal}
            options={GOALS}
            onChange={(value: string) => updateField("goal", value)}
            disabled={isLoading}
          />
        </View>

        {errors.map(message => <Text key={message} accessibilityRole="alert" style={styles.errorText}>{message}</Text>)}
        <PrimaryButton label={initialProfile ? "Save changes" : "Create profile"} loading={isLoading}
          {...profileSubmitAccessibilityProps(isLoading, Boolean(initialProfile))} onPress={handleSubmit} />
        <SecondaryButton label="Cancel" disabled={isLoading} onPress={onCancel} style={{ marginTop: spacing.sm }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export const ProfileDisplayScreen: React.FC<{
  loading: boolean
  profile: ProfileData | null
  profileError: string | null
  onRetryProfile: () => Promise<void>
  onProfileChanged: () => Promise<void>
  onEdit: () => void
  onLogout: () => void
}> = ({ profile, loading, profileError, onRetryProfile, onProfileChanged, onEdit, onLogout }) => {
  const status = profileStatus(loading, profileError, profile);
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.profileContent}>
      <PageHeader title="Profile" />
      {status === "loading" && <LoadingState label="Loading profile…" />}
      {status === "failed" && (
        <StatePanel kind="error" title="Profile details unavailable" message={profileError ?? "Try again."}
          action={<PrimaryButton label="Retry profile" onPress={onRetryProfile} />} />
      )}
      {status === "loaded" && profile && <Surface>
        <View style={styles.infoHeader}>
          <Text accessibilityRole="header" style={typography.cardTitle}>Personal information</Text>
          <TouchableOpacity accessibilityRole="button" onPress={onEdit} style={styles.editAction}>
            <Text style={styles.editText}>Edit profile</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.infoGrid}>
          <View accessible style={styles.infoCell}>
            <Text style={styles.infoLabel}>Age</Text>
            <Text style={styles.infoValue}>{profile.age} years</Text>
          </View>
          <View accessible style={styles.infoCell}>
            <Text style={styles.infoLabel}>Gender</Text>
            <Text style={styles.infoValue}>{GENDERS.find(item => item.value === profile.gender)?.label ?? profile.gender}</Text>
          </View>
          <View accessible style={styles.infoCell}>
            <Text style={styles.infoLabel}>Height</Text>
            <Text style={styles.infoValue}>{formatMeasurement(profile.height_cm)} cm</Text>
          </View>
          <View accessible style={styles.infoCell}>
            <Text style={styles.infoLabel}>Weight</Text>
            <Text style={styles.infoValue}>{formatMeasurement(profile.weight_kg)} kg</Text>
          </View>
          <View accessible style={styles.activityCell}>
            <Text style={styles.infoLabel}>Activity level</Text>
            <Text style={styles.infoValue}>{ACTIVITY_LEVELS.find(item => item.value === profile.activity_level)?.label.split(" (")[0] ?? profile.activity_level}</Text>
          </View>
        </View>
      </Surface>}
      {status === "missing" && (
        <StatePanel kind="empty" title="Set up your profile"
          message="Add your details for personalized nutrition targets. You can also keep using SmartMeal without them."
          action={<PrimaryButton label="Complete nutrition setup" onPress={onEdit} />} />
      )}
      {(status === "loaded" || status === "missing") && (
        <GoalTargetsSection onProfileChanged={onProfileChanged} />
      )}
      <SecondaryButton label="Log out" onPress={() => Alert.alert("Log out?", "You will need to log in again to use SmartMeal.", [
            { text: "Cancel", style: "cancel" },
            { text: "Log out", style: "destructive", onPress: onLogout },
      ])} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, paddingHorizontal: spacing.screen, paddingTop: spacing.md },
  profileContent: { gap: spacing.md, paddingBottom: spacing.xl },
  formContent: { paddingBottom: spacing.xl },
  errorText: { color: colors.error, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, marginBottom: 4 },
  fieldError: { color: colors.error, fontFamily: fontFamilies.medium, fontSize: sizes.caption, lineHeight: 18, marginTop: spacing.xxs },
  formGroup: { marginBottom: spacing.md },
  label: { fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: sizes.inputHeight, paddingHorizontal: spacing.md, paddingVertical: 12, fontFamily: fontFamilies.bold, fontSize: sizes.body, color: colors.textPrimary, backgroundColor: colors.surface },
  dropdownButton: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: sizes.inputHeight, paddingHorizontal: spacing.md, paddingVertical: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.surface },
  disabled: { backgroundColor: colors.disabledSurface },
  dropdownButtonText: { fontFamily: fontFamilies.extraBold, fontSize: sizes.body, color: colors.textPrimary, flex: 1 },
  dropdownArrow: { fontFamily: fontFamilies.extraBold, fontSize: sizes.caption, color: colors.textSecondary },
  dropdownMenu: { borderWidth: 1, borderColor: colors.border, borderTopWidth: 0, borderBottomLeftRadius: radii.input, borderBottomRightRadius: radii.input, backgroundColor: colors.surface, zIndex: 1000 },
  dropdownItem: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  dropdownItemSelected: { backgroundColor: colors.accentTint },
  dropdownItemText: { fontFamily: fontFamilies.extraBold, fontSize: sizes.secondary, color: colors.textPrimary },
  dropdownItemTextSelected: { color: colors.accent, fontWeight: '700' },
  infoHeader: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", columnGap: spacing.xs },
  editAction: { minHeight: sizes.touchTarget, justifyContent: "center" },
  editText: { ...typography.secondary, fontFamily: fontFamilies.bold, color: colors.accent },
  infoGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing.sm },
  infoCell: { width: "50%", minWidth: 112, flexGrow: 1, paddingRight: spacing.xs },
  activityCell: { width: "100%" },
  infoLabel: { fontFamily: fontFamilies.medium, fontSize: sizes.secondary, color: colors.textSecondary, fontWeight: '500' },
  infoValue: { fontFamily: fontFamilies.bold, color: colors.textPrimary, fontWeight: '700', fontSize: sizes.body },
});
