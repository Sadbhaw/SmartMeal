import React, { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  TextInput,
  Alert,
} from "react-native";
import { profileClient, ProfileData } from "./profileClient";
import { createProfileFormValues, dropdownAccessibilityProps, profileFieldAccessibilityProps, profileSubmitAccessibilityProps, saveProfileForm, validateProfileForm, type ProfileFormField, type ProfileFormFieldErrors } from "./profileFormModel";
import { useAuth } from "./AuthContext";
import {fontFamilies,  colors, radii, sizes, spacing } from "./theme";
import { GoalTargetsSection } from "./GoalTargetsSection";
import { BodyMeasurementsSection } from "./BodyMeasurementsSection";
import { FoodPreferencesSection } from "./FoodPreferencesSection";
import { PrimaryButton, StatePanel } from "./components";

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

const formatMeasurement = (value: number, maximumFractionDigits = 1) =>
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
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityHint={`Select ${option.label} for ${label.toLowerCase()}.`}
              accessibilityState={{ checked: value === option.value }}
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
  onProfileSaved: (profile: ProfileData) => void;
}> = ({ initialProfile, onProfileSaved }) => {
  const [formData, setFormData] = useState(() => createProfileFormValues(initialProfile));
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<ProfileFormFieldErrors>({});

  const updateField = (field: ProfileFormField, value: string) => {
    setFormData((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const renderFieldError = (field: ProfileFormField) => fieldErrors[field]
    ? <Text accessibilityRole="alert" style={styles.fieldError}>{fieldErrors[field]}</Text>
    : null;

  const handleSubmit = async () => {
    setErrors([]);
    const validationErrors = validateProfileForm(formData);
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setIsLoading(true);
    try {
      await saveProfileForm(formData, initialProfile, profileClient, onProfileSaved);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create profile";
      setErrors([message]);
      Alert.alert("Error", message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>{initialProfile ? "Edit Your Profile" : "Create Your Profile"}</Text>
      <Text style={styles.subtitle}>{initialProfile ? "Update your health metrics" : "Enter your health metrics"}</Text>

      {errors.length > 0 && (
        <View style={styles.errorContainer}>
          {errors.map((error, idx) => (
            <Text key={idx} style={styles.errorText}>
              • {error}
            </Text>
          ))}
        </View>
      )}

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
          onChange={(value: string) => setFormData((current) => ({ ...current, gender: value as "male" | "female" | "other" }))}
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
          onChange={(value: string) => setFormData((current) => ({ ...current, activity_level: value as "sedentary" | "lightly_active" | "moderately_active" | "very_active" | "extra_active" }))}
          disabled={isLoading}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>Goal</Text>
        <Dropdown
          label="Goal"
          value={formData.goal}
          options={GOALS}
          onChange={(value: string) => setFormData((current) => ({ ...current, goal: value as "weight_loss" | "maintenance" | "muscle_gain" }))}
          disabled={isLoading}
        />
      </View>

      <TouchableOpacity
        style={styles.button}
        {...profileSubmitAccessibilityProps(isLoading, Boolean(initialProfile))}
        onPress={handleSubmit}
        disabled={isLoading}
      >
        {isLoading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>{initialProfile ? "Save Changes" : "Create Profile"}</Text>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
};

export const ProfileDisplayScreen: React.FC<{ 
  profile: ProfileData | null
  profileError: string | null
  onRetryProfile: () => Promise<void>
  onProfileChanged: () => Promise<void>
  onEdit: () => void
  onLogout: () => void
  onOpenFoodSearch: () => void
  onOpenMealTracking: () => void
  onOpenInventory: () => void
  onOpenShoppingList: () => void
  onOpenRecommendations: () => void
  onOpenMealPlan: () => void
}> = ({
  profile,
  profileError,
  onRetryProfile,
  onProfileChanged,
  onEdit,
  onLogout,
  onOpenFoodSearch,
  onOpenMealTracking,
  onOpenInventory,
  onOpenShoppingList,
  onOpenRecommendations,
  onOpenMealPlan,
}) => {
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.profileContent}>
      <Text style={styles.title}>Your Profile</Text>
      <Text style={styles.subtitle}>{profile ? "Your nutrition setup and primary goal." : "Your nutrition setup is optional. You can use SmartMeal while targets are unavailable."}</Text>

      {profileError ? <StatePanel kind="error" title="Profile details unavailable" message={profileError} action={<PrimaryButton label="Retry profile" onPress={() => void onRetryProfile()} />} /> : null}
      {profile ? <View style={styles.profileCard}>
        <Text style={styles.cardTitle}>Personal Info</Text>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Age:</Text>
          <Text style={styles.infoValue}>{profile.age} years</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Gender:</Text>
          <Text style={styles.infoValue}>{profile.gender}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Height:</Text>
          <Text style={styles.infoValue}>{formatMeasurement(profile.height_cm, 0)} cm</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Weight:</Text>
          <Text style={styles.infoValue}>{formatMeasurement(profile.weight_kg)} kg</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Activity:</Text>
          <Text style={styles.infoValue}>{profile.activity_level.replace(/_/g, " ")}</Text>
        </View>
      </View> : null}

      <GoalTargetsSection hasProfile={profile !== null} canSetup={!profileError} onSetup={onEdit} onProfileChanged={onProfileChanged} />

      <BodyMeasurementsSection />

      <FoodPreferencesSection />

      <View style={styles.buttonGroup}>
        {!profileError ? <TouchableOpacity style={styles.editButton} onPress={onEdit}>
          <Text style={styles.primaryButtonText}>{profile ? "Edit Profile" : "Complete Nutrition Setup"}</Text>
        </TouchableOpacity> : null}
        <TouchableOpacity
          style={styles.logoutButton}
          onPress={() => Alert.alert("Log out?", "You will need to sign in again to use SmartMeal.", [
            { text: "Cancel", style: "cancel" },
            { text: "Log out", style: "destructive", onPress: onLogout },
          ])}
        >
          <Text style={styles.logoutButtonText}>Log out</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background, paddingHorizontal: spacing.screen, paddingTop: spacing.md },
  profileContent: { paddingBottom: spacing.xl },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', fontFamily: fontFamilies.extraBold, marginBottom: spacing.xxs, color: colors.textPrimary },
  subtitle: { fontFamily: fontFamilies.medium, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, color: colors.textSecondary, marginBottom: spacing.md },
  errorContainer: { backgroundColor: colors.errorTint, borderRadius: radii.input, padding: spacing.md, marginBottom: spacing.md },
  errorText: { color: colors.error, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, marginBottom: 4 },
  fieldError: { color: colors.error, fontFamily: fontFamilies.medium, fontSize: sizes.caption, lineHeight: 18, marginTop: spacing.xxs },
  formGroup: { marginBottom: spacing.md },
  label: { fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: 52, paddingHorizontal: spacing.md, paddingVertical: 12, fontFamily: fontFamilies.bold, fontSize: sizes.body, color: colors.textPrimary, backgroundColor: colors.surface },
  dropdownButton: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: 52, paddingHorizontal: spacing.md, paddingVertical: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.surface },
  disabled: { backgroundColor: colors.disabledSurface },
  dropdownButtonText: { fontFamily: fontFamilies.extraBold, fontSize: sizes.body, color: colors.textPrimary, flex: 1 },
  dropdownArrow: { fontFamily: fontFamilies.extraBold, fontSize: sizes.caption, color: colors.textSecondary },
  dropdownMenu: { borderWidth: 1, borderColor: colors.border, borderTopWidth: 0, borderBottomLeftRadius: radii.input, borderBottomRightRadius: radii.input, backgroundColor: colors.surface, zIndex: 1000 },
  dropdownItem: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  dropdownItemSelected: { backgroundColor: colors.accentTint },
  dropdownItemText: { fontFamily: fontFamilies.extraBold, fontSize: sizes.secondary, color: colors.textPrimary },
  dropdownItemTextSelected: { color: colors.accent, fontWeight: '700' },
  button: { backgroundColor: colors.textPrimary, borderRadius: radii.input, minHeight: 52, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg },
  buttonText: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.body, fontWeight: '700' },
  profileCard: { backgroundColor: colors.surface, borderRadius: radii.card, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border },
  cardTitle: { fontSize: sizes.cardTitle, lineHeight: sizes.cardTitleLine, fontWeight: '800', fontFamily: fontFamilies.extraBold, color: colors.textPrimary, marginBottom: spacing.sm, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  infoLabel: { fontFamily: fontFamilies.medium, fontSize: sizes.secondary, color: colors.textSecondary, fontWeight: '500' },
  infoValue: { fontFamily: fontFamilies.bold, fontSize: sizes.secondary, color: colors.textPrimary, fontWeight: '700', textAlign: 'right', flexShrink: 1 },
  targetRow: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  targetRowFinal: { borderBottomWidth: 0, paddingTop: spacing.md, paddingBottom: spacing.xs },
  targetLabel: { fontFamily: fontFamilies.extraBold, fontSize: sizes.secondary, color: colors.textSecondary, marginBottom: 4 },
  targetValue: { fontFamily: fontFamilies.extraBold, fontSize: sizes.cardTitle, fontWeight: '800', color: colors.accent },
  targetValueHighlight: { fontFamily: fontFamilies.extraBold, fontSize: 22, fontWeight: '800', color: colors.success },
  macroRow: { flexDirection: 'row', justifyContent: 'space-between' },
  macroBox: { flex: 1, minWidth: 0, minHeight: 88, backgroundColor: colors.accentTint, borderRadius: radii.input, paddingHorizontal: spacing.xs, paddingVertical: spacing.sm, marginHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  macroValue: { fontFamily: fontFamilies.extraBold, fontSize: 17, lineHeight: 22, fontWeight: '800', color: colors.accent, marginBottom: 4 },
  macroLabel: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, fontWeight: '700', color: colors.textPrimary, marginBottom: 2 },
  macroDetail: { fontFamily: fontFamilies.bold, fontSize: 11, color: colors.textSecondary },
  buttonGroup: { gap: spacing.sm, marginBottom: spacing.xl },
  editButton: { backgroundColor: colors.textPrimary, borderRadius: radii.input, minHeight: 52, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.body, fontWeight: '700' },
  logoutButton: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.input, minHeight: 48, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  logoutButtonText: { color: colors.textPrimary, fontFamily: fontFamilies.bold, fontSize: sizes.body, fontWeight: '700' },
});
