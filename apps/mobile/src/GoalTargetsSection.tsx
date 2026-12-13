import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { GoalAssignment, NutritionTargetSnapshot, PrimaryGoalCode, personalizationClient, getPersonalizationErrorMessage } from "./personalizationClient";
import { assignPrimaryGoalAndRefresh } from "./goalManagement";
import { PrimaryButton, SecondaryButton, Surface } from "./components";
import { colors, fontFamilies, radii, sizes, spacing, typography } from "./theme";
import { formatNutritionNumber } from "./formatNutritionNumber";

const goalOptions: { code: PrimaryGoalCode; label: string; description: string }[] = [
  { code: "weight_loss", label: "Weight loss", description: "A server-calculated nutrition target that supports weight loss." },
  { code: "maintenance", label: "Maintenance", description: "A server-calculated target intended to maintain your current weight." },
  { code: "muscle_gain", label: "Muscle gain", description: "A server-calculated nutrition target that supports muscle gain." },
];

export const GoalTargetsSection: React.FC<{ hasProfile: boolean; canSetup: boolean; onSetup: () => void; onProfileChanged: () => Promise<void> }> = ({ hasProfile, canSetup, onSetup, onProfileChanged }) => {
  const [goals, setGoals] = useState<GoalAssignment[]>([]);
  const [target, setTarget] = useState<{ availability: "available" | "unverified_legacy" | "setup_required"; target: NutritionTargetSnapshot | null } | null>(null);
  const [history, setHistory] = useState<NutritionTargetSnapshot[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [saving, setSaving] = useState<PrimaryGoalCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<boolean> => {
    setError(null);
    setIsLoading(true);
    try {
      const [nextGoals, current, nextHistory] = await Promise.all([
        personalizationClient.getGoals(),
        personalizationClient.getCurrentTarget(),
        personalizationClient.getTargetHistory(),
      ]);
      setGoals(nextGoals);
      setTarget(current);
      setHistory(nextHistory);
      return true;
    } catch (loadError) {
      setError(getPersonalizationErrorMessage(loadError));
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const activeGoal = goals.find((goal) => goal.status === "active" && goal.assignment_type === "primary");
  const selectGoal = async (goal: PrimaryGoalCode) => {
    if (goal === activeGoal?.goal_code || saving) return;
    setSaving(goal);
    setError(null);
    setSuccess(null);
    try {
      await assignPrimaryGoalAndRefresh(goal, personalizationClient, async () => {
        const [profileResult, personalizationResult] = await Promise.allSettled([onProfileChanged(), reload()]);
        if (profileResult.status === "rejected") throw profileResult.reason;
        if (personalizationResult.status === "rejected" || !personalizationResult.value) throw new Error("The goal was saved, but refreshed targets could not be loaded. Retry to see the current server state.");
      });
      setSuccess("Your primary goal and nutrition targets were refreshed from SmartMeal.");
    } catch (saveError) {
      setError(getPersonalizationErrorMessage(saveError));
    } finally {
      setSaving(null);
    }
  };

  const showSnapshot = (snapshot: NutritionTargetSnapshot, legacy = snapshot.legacy_unverified) => (
    <View key={snapshot.id} style={styles.snapshot}>
      <Text style={styles.snapshotTitle}>{legacy ? "Unverified legacy target" : "Verified target"}</Text>
      <Text style={styles.snapshotDate}>Effective {new Date(snapshot.effective_at).toLocaleString()}</Text>
      <Text style={styles.targetLine}>{formatNutritionNumber(snapshot.target_calories, { maximumFractionDigits: 0 })} kcal · Protein {formatNutritionNumber(snapshot.target_protein_g)} g · Carbs {formatNutritionNumber(snapshot.target_carbohydrates_g)} g · Fat {formatNutritionNumber(snapshot.target_fat_g)} g</Text>
      {!legacy ? <Text style={styles.provenance}>Calculator: {snapshot.calculator_id}{snapshot.calculator_version ? ` v${snapshot.calculator_version}` : ""} · {snapshot.source_code}</Text> : null}
    </View>
  );

  return (
    <View style={styles.wrap}>
      <Text style={styles.sectionTitle}>Primary nutrition goal</Text>
      <Surface style={styles.card}>
        {isLoading && goals.length === 0 ? <ActivityIndicator color={colors.accent} /> : null}
        {activeGoal ? <Text style={styles.activeGoal}>Current: {goalOptions.find((item) => item.code === activeGoal.goal_code)?.label ?? activeGoal.goal_code} · Active</Text> : <Text style={styles.copy}>No active primary goal is set.</Text>}
        <Text style={styles.copy}>Choose one approved goal. SmartMeal updates target values on the server when your setup supports it.</Text>
        <View accessibilityRole="radiogroup">
        {goalOptions.map((option) => {
          const selected = activeGoal?.goal_code === option.code;
          return (
            <TouchableOpacity
              key={option.code}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: Boolean(saving) }}
              onPress={() => void selectGoal(option.code)}
              disabled={Boolean(saving)}
              style={[styles.goalOption, selected && styles.goalOptionSelected]}
            >
              <View style={styles.goalHeading}>
                <Text style={styles.goalLabel}>{option.label}</Text>
                {saving === option.code ? <ActivityIndicator color={colors.accent} /> : selected ? <Text style={styles.selectedText}>Current</Text> : null}
              </View>
              <Text style={styles.copy}>{option.description}</Text>
            </TouchableOpacity>
          );
        })}
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {success ? <Text accessibilityRole="text" style={styles.success}>{success}</Text> : null}
        {error ? <SecondaryButton label="Retry loading goals and targets" onPress={() => void reload()} /> : null}
      </Surface>

      <Text style={styles.sectionTitle}>Current nutrition targets</Text>
      <Surface style={styles.card}>
        {isLoading && !target ? <ActivityIndicator color={colors.accent} /> : null}
        {!isLoading && target?.availability === "available" && target.target ? showSnapshot(target.target, false) : null}
        {!isLoading && target?.availability === "unverified_legacy" && target.target ? (
          <>
            <Text style={styles.warning}>These legacy values are unverified and must not be treated as a confirmed target.</Text>
            {showSnapshot(target.target, true)}
          </>
        ) : null}
        {!isLoading && target?.availability === "setup_required" ? <Text style={styles.copy}>Nutrition targets need your profile setup details before SmartMeal can provide them.</Text> : null}
        {canSetup && (!hasProfile || target?.availability === "setup_required" || target?.availability === "unverified_legacy") ? <PrimaryButton label={hasProfile ? "Review nutrition setup" : "Complete nutrition setup"} onPress={onSetup} /> : null}
        {history.length > 0 ? (
          <View style={styles.history}>
            <Text style={styles.historyTitle}>Target history</Text>
            {history.slice(0, 12).map((snapshot) => showSnapshot(snapshot))}
          </View>
        ) : !isLoading ? <Text style={styles.copy}>No target history is available yet.</Text> : null}
      </Surface>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, marginBottom: spacing.md },
  sectionTitle: { ...typography.sectionTitle, marginTop: spacing.xs },
  card: { gap: spacing.sm },
  activeGoal: { ...typography.secondary, color: colors.accent, fontFamily: fontFamilies.bold, fontWeight: "700" },
  copy: { ...typography.secondary },
  goalOption: { padding: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, gap: spacing.xxs, minHeight: sizes.touchTarget },
  goalOptionSelected: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  goalHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  goalLabel: { ...typography.secondary, color: colors.textPrimary, fontFamily: fontFamilies.bold, fontWeight: "700" },
  selectedText: { ...typography.caption, color: colors.accent },
  error: { ...typography.secondary, color: colors.error },
  success: { ...typography.secondary, color: colors.success },
  warning: { ...typography.secondary, color: colors.warning, fontWeight: "700" },
  history: { borderTopWidth: 1, borderColor: colors.divider, paddingTop: spacing.sm, gap: spacing.sm },
  historyTitle: { ...typography.cardTitle },
  snapshot: { paddingVertical: spacing.xs, borderBottomWidth: 1, borderColor: colors.divider, gap: spacing.xxs },
  snapshotTitle: { ...typography.secondary, color: colors.textPrimary, fontFamily: fontFamilies.bold, fontWeight: "700" },
  snapshotDate: { ...typography.caption },
  targetLine: { ...typography.secondary, color: colors.textPrimary },
  provenance: { ...typography.caption },
});
