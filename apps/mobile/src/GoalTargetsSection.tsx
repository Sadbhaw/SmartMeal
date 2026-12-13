import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { GoalAssignment, NutritionTargetSnapshot, PrimaryGoalCode, personalizationClient, getPersonalizationErrorMessage } from "./personalizationClient";
import { historyStatus, targetMetrics, goalPanelState, assignPrimaryGoalAndRefresh } from "./goalManagement";
import { NutritionMetric, SectionHeader, LoadingState, StatePanel, SecondaryButton, Surface } from "./components";
import { colors, fontFamilies, radii, sizes, spacing, typography } from "./theme";

const goalOptions: { code: PrimaryGoalCode; label: string; description: string }[] = [
  { code: "weight_loss", label: "Weight loss", description: "Reduce weight." },
  { code: "maintenance", label: "Maintenance", description: "Keep your current weight." },
  { code: "muscle_gain", label: "Muscle gain", description: "Support muscle gain." },
];

function Disclosure({ label, children }: React.PropsWithChildren<{ label: string }>) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded }}
        onPress={() => setExpanded(open => !open)} style={styles.disclosure}>
        <Text style={styles.disclosureLabel}>{label}</Text>
        <Text style={styles.selectedText}>{expanded ? "▲" : "▼"}</Text>
      </TouchableOpacity>
      {expanded && children}
    </View>
  );
}

function CalculationDetails({ snapshot }: { snapshot: NutritionTargetSnapshot }) {
  const exact = targetMetrics(snapshot);
  return (
    <Disclosure label="Calculation details">
      <Text style={styles.copy}>Daily energy: {exact.calories}</Text>
      <Text style={styles.copy}>Protein: {exact.protein}</Text>
      <Text style={styles.copy}>Carbohydrates: {exact.carbohydrates}</Text>
      <Text style={styles.copy}>Fat: {exact.fat}</Text>
      <Text style={styles.copy}>Calculator: {snapshot.calculator_id}</Text>
      <Text style={styles.copy}>Version: {snapshot.calculator_version ?? "Unavailable"}</Text>
      <Text style={styles.copy}>Source: {snapshot.source_code}</Text>
      <Text style={styles.copy}>Reason: {snapshot.reason_code}</Text>
      <Text style={styles.copy}>Effective: {snapshot.effective_at}</Text>
    </Disclosure>
  );
}

function CurrentTarget({ snapshot }: { snapshot: NutritionTargetSnapshot }) {
  const overview = targetMetrics(snapshot, true);
  return (
    <View style={styles.card}>
      <Text style={styles.snapshotTitle}>{snapshot.legacy_unverified ? "Unverified legacy target" : "Verified target"} · Effective {new Date(snapshot.effective_at).toLocaleDateString()}</Text>
      <Text style={styles.calories}>{overview.calories} daily</Text>
      <View style={styles.macros}>
        <NutritionMetric label="Protein" value={overview.protein} />
        <NutritionMetric label="Carbs" value={overview.carbohydrates} />
        <NutritionMetric label="Fat" value={overview.fat} />
      </View>
      <CalculationDetails snapshot={snapshot} />
    </View>
  );
}

export const GoalTargetsSection: React.FC<{ onProfileChanged: () => Promise<void> }> = ({ onProfileChanged }) => {
  const [goals, setGoals] = useState<GoalAssignment[]>([]);
  const [target, setTarget] = useState<{ availability: "available" | "unverified_legacy" | "setup_required"; target: NutritionTargetSnapshot | null } | null>(null);
  const [history, setHistory] = useState<NutritionTargetSnapshot[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const inFlight = React.useRef(false);
  const [saving, setSaving] = useState<PrimaryGoalCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<boolean> => {
    setError(null);
    setSuccess(null);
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

  const state = goalPanelState(isLoading, error !== null, !!saving);
  const activeGoal = goals.find((goal) => goal.status === "active" && goal.assignment_type === "primary");
  const selectGoal = async (goal: PrimaryGoalCode) => {
    if (goal === activeGoal?.goal_code || state !== "ready" || inFlight.current) return;
    inFlight.current = true;
    setSaving(goal);
    setError(null);
    setSuccess(null);
    try {
      await assignPrimaryGoalAndRefresh(goal, personalizationClient, async () => {
        const [profileResult, personalizationResult] = await Promise.allSettled([onProfileChanged(), reload()]);
        if (profileResult.status === "rejected") throw profileResult.reason;
        if (personalizationResult.status === "rejected" || !personalizationResult.value) throw new Error("The goal was saved, but refreshed targets could not be loaded. Reload to see the latest targets.");
      });
      setSuccess("Your primary goal was saved.");
    } catch (saveError) {
      setError(getPersonalizationErrorMessage(saveError));
    } finally {
      inFlight.current = false;
      setSaving(null);
    }
  };

  if (state === "loading") return <LoadingState label="Loading goals and nutrition targets…" />;
  if (state === "failed") return (
    <StatePanel kind="error" title="Check your goal and targets" message={error ?? "Try again."}
      action={<SecondaryButton label="Reload goals and targets" onPress={reload} />} />
  );

  return (
    <View style={styles.wrap}>
      <SectionHeader title="Primary nutrition goal" />
      <Surface style={styles.card}>
        {!activeGoal && <Text style={styles.copy}>No active primary goal is set.</Text>}
        <Text style={styles.copy}>Selecting a goal saves it immediately.</Text>
        <View accessibilityRole="radiogroup" style={styles.options}>
        {goalOptions.map((option) => {
          const selected = activeGoal?.goal_code === option.code;
          return (
            <TouchableOpacity
              key={option.code}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, busy: saving === option.code, disabled: state !== "ready" }}
              onPress={() => void selectGoal(option.code)}
              disabled={state !== "ready"}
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
        {success ? <Text accessibilityRole="text" style={styles.success}>{success}</Text> : null}
      </Surface>

      <SectionHeader title="Current nutrition targets" />
      <Surface style={styles.card}>
        {target?.availability === "available" && target.target ? <CurrentTarget key={target.target.id} snapshot={target.target} /> : null}
        {target?.availability === "unverified_legacy" && target.target ? (
          <>
            <Text style={styles.warning}>These legacy values are unverified and must not be treated as a confirmed target.</Text>
            <CurrentTarget key={target.target.id} snapshot={target.target} />
          </>
        ) : null}
        {target?.availability === "setup_required" ? <Text style={styles.copy}>Nutrition targets need your profile setup details before SmartMeal can provide them.</Text> : null}
      </Surface>
      <Surface>
        <Disclosure label={`Target history (${history.length})`}>
          {history.length === 0 && <Text style={styles.copy}>No target history is available yet.</Text>}
          {history.map(snapshot => {
            const values = targetMetrics(snapshot, true);
            return (
              <View key={snapshot.id} style={styles.snapshot}>
                <Text style={snapshot.legacy_unverified ? styles.warning : styles.snapshotTitle}>
                  {historyStatus(snapshot.id, target?.target?.id, snapshot.legacy_unverified)}
                </Text>
                <Text style={styles.targetLine}>{new Date(snapshot.effective_at).toLocaleDateString()} · {values.calories}</Text>
                <Text style={styles.copy}>Protein {values.protein} · Carbs {values.carbohydrates} · Fat {values.fat}</Text>
                <CalculationDetails snapshot={snapshot} />
              </View>
            );
          })}
        </Disclosure>
      </Surface>
    </View>
  );
};

const styles = StyleSheet.create({
  disclosure: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.xs, minHeight: sizes.touchTarget },
  disclosureLabel: { ...typography.body, flexShrink: 1, fontFamily: fontFamilies.bold, color: colors.accent },
  macros: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  wrap: { gap: spacing.sm, marginBottom: spacing.md },
  card: { gap: spacing.sm },
  options: { gap: spacing.xs },
  copy: { ...typography.secondary },
  goalOption: { paddingVertical: spacing.xs, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: sizes.touchTarget },
  goalOptionSelected: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  goalHeading: { flexWrap: "wrap", flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  goalLabel: { ...typography.secondary, color: colors.textPrimary, fontFamily: fontFamilies.bold, fontWeight: "700" },
  selectedText: { ...typography.caption, color: colors.accent },
  success: { ...typography.secondary, color: colors.success },
  warning: { ...typography.secondary, color: colors.warning, fontWeight: "700" },
  snapshot: { paddingVertical: spacing.xs, borderBottomWidth: 1, borderColor: colors.divider, gap: spacing.xxs },
  snapshotTitle: { ...typography.secondary, color: colors.textPrimary, fontFamily: fontFamilies.bold, fontWeight: "700" },
  calories: { ...typography.nutritionValue, color: colors.accent },
  targetLine: { ...typography.secondary, color: colors.textPrimary },
});
