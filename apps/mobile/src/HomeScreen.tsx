import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {fontFamilies,  colors, radii, sizes, spacing, typography } from "./theme";
import { AppIcon, NutritionMetric, PrimaryButton, ProgressBar, SectionHeader, StatePanel, Surface } from "./components";
import { getTodayDateString } from "./MealScreens";
import { DailyNutritionSummary, mealClient } from "./mealClient";
import { MealPlan, MealPlanCategory, mealPlanClient } from "./mealPlanClient";
import { Recommendation, recommendationClient } from "./recommendationClient";
import { RecommendationAddItem } from "./mealPlanAddItem";
import { formatNutritionNumber } from "./formatNutritionNumber";
import { formatFoodQuantity } from "./servingQuantity";
import { resolveDailyTargetPresentation } from "./dailyTargetPresentation";
import { getCalorieBalancePresentation } from "./calorieBalancePresentation";
import { formatRecommendationBudgetRationale, formatPlannedFoodNames } from "./homePresentation";
import { ApiRequestError } from "./authenticatedRequest";

type Loadable<T> = { value: T | null; error: string | null; code?: string };
type MealGroup = { key: MealPlanCategory; label: string };

const mealGroups: MealGroup[] = [
  { key: "breakfast", label: "Breakfast" },
  { key: "lunch", label: "Lunch" },
  { key: "dinner", label: "Dinner" },
  { key: "snack", label: "Snacks" },
];

const getGreeting = (hour: number): string => {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
};

export const HomeScreen: React.FC<{
  active: boolean;
  refreshKey?: number;
  onOpenProfile: () => void;
  onOpenMeals: () => void;
  onOpenPlan: () => void;
  onOpenGroceries: () => void;
  onOpenRecommendations: () => void;
  onAddRecommendationToPlan: (item: RecommendationAddItem) => void;
}> = ({ active, refreshKey, onOpenProfile, onOpenMeals, onOpenPlan, onOpenGroceries, onOpenRecommendations, onAddRecommendationToPlan }) => {
  const [summary, setSummary] = useState<Loadable<DailyNutritionSummary>>({ value: null, error: null });
  const [plan, setPlan] = useState<Loadable<MealPlan>>({ value: null, error: null });
  const [recommendations, setRecommendations] = useState<Loadable<Recommendation[]>>({ value: null, error: null });
  const [recommendationRemainingCalories, setRecommendationRemainingCalories] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const requestId = useRef(0);
  const today = getTodayDateString();
  const formattedDate = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());

  const loadDashboard = useCallback(async (refresh = false) => {
    const id = ++requestId.current;
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);

    const [summaryResult, planResult, recommendationsResult] = await Promise.allSettled([
      mealClient.getDailyNutritionSummary(today),
      mealPlanClient.getMealPlan(today),
      recommendationClient.getRecommendations(today),
    ]);
    if (id !== requestId.current) return;

    setSummary(summaryResult.status === "fulfilled"
      ? { value: summaryResult.value, error: null }
      : { value: null, error: summaryResult.reason instanceof Error ? summaryResult.reason.message : "Could not load today's nutrition." });
    setPlan(planResult.status === "fulfilled"
      ? { value: planResult.value, error: null }
      : { value: null, error: planResult.reason instanceof Error ? planResult.reason.message : "Could not load today's plan." });
    setRecommendations(recommendationsResult.status === "fulfilled"
      ? { value: recommendationsResult.value.data.recommendations, error: null, code: undefined }
      : { value: null, error: recommendationsResult.reason instanceof Error ? recommendationsResult.reason.message : "Could not load recommendations.", code: recommendationsResult.reason instanceof ApiRequestError ? recommendationsResult.reason.code : undefined });
    setRecommendationRemainingCalories(recommendationsResult.status === "fulfilled"
      ? recommendationsResult.value.data.remaining.calories
      : null);
    setIsLoading(false);
    setIsRefreshing(false);
  }, [today]);

  useEffect(() => {
    if (active) void loadDashboard();
  }, [active, loadDashboard, refreshKey]);

  useEffect(() => () => { requestId.current += 1; }, []);

  const dateTargets = resolveDailyTargetPresentation(summary.value, today);
  const calorieTarget = dateTargets.targets?.calories;
  const calorieConsumed = summary.value?.consumed.calories;
  const calorieRemaining = summary.value?.remaining?.calories;
  const calorieBalance = getCalorieBalancePresentation(calorieRemaining, dateTargets.targets !== null);
  const macroTargets = dateTargets.targets;
  const topRecommendation = recommendations.value?.[0];

  const addRecommendation = (item: Recommendation) => {
    onAddRecommendationToPlan({
      foodId: item.food.id,
      foodName: item.food.name,
      servings: item.suggested_servings,
      date: today,
      foodServingSize: item.food.serving_size,
      foodServingUnit: item.food.serving_unit,
    });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void loadDashboard(true)} tintColor={colors.accent} colors={[colors.accent]} />}
    >
      <View style={styles.greeting}>
        <Text style={typography.pageTitle} accessibilityRole="header">{getGreeting(new Date().getHours())}</Text>
        <Text style={styles.date}>{formattedDate}</Text>
      </View>

      <View style={styles.section}>
        <SectionHeader title="Today's nutrition" actionLabel="Details" onAction={onOpenMeals} />
        {isLoading && !summary.value ? (
          <Surface style={styles.loadingCard}>
            <ActivityIndicator color={colors.accent} />
            <Text style={typography.secondary}>Loading your daily summary…</Text>
          </Surface>
        ) : summary.error ? (
          <StatePanel
            kind="error"
            title="Nutrition summary unavailable"
            message={summary.error}
            action={<PrimaryButton label="Try again" onPress={() => void loadDashboard(true)} />}
          />
        ) : summary.value ? (
          <Surface style={styles.calorieCard}>
            <View style={styles.calorieNumbers}>
              <View style={styles.calorieBlock}>
                <Text style={styles.metricLabel}>Consumed</Text>
                <Text style={styles.calorieValue}>{formatNutritionNumber(calorieConsumed, { maximumFractionDigits: 0 })}</Text>
                <Text style={styles.metricUnit}>kcal</Text>
              </View>
              <View style={[styles.calorieBlock, styles.remainingBlock]}>
                <Text style={styles.metricLabel}>{calorieBalance.label}</Text>
                <Text style={styles.remainingValue} numberOfLines={1} adjustsFontSizeToFit>
                  {calorieBalance.amount === null ? "—" : formatNutritionNumber(calorieBalance.amount, { maximumFractionDigits: 0 })}
                </Text>
                {calorieBalance.unit ? <Text style={styles.metricUnit}>{calorieBalance.unit}</Text> : null}
              </View>
            </View>
            <ProgressBar
              value={calorieConsumed}
              target={calorieTarget}
              accessibilityLabel="Calories consumed against daily target"
            />
            <Text style={styles.targetCaption}>
              {dateTargets.status === "unverified_legacy"
                ? `Unverified legacy target ${calorieTarget == null ? "unavailable" : `${formatNutritionNumber(calorieTarget, { maximumFractionDigits: 0 })} kcal`}`
                : dateTargets.status === "unavailable" || calorieTarget == null
                  ? "Daily target unavailable for this date"
                  : `Daily target ${formatNutritionNumber(calorieTarget, { maximumFractionDigits: 0 })} kcal`}
            </Text>
            {dateTargets.status !== "verified" ? (
              <TouchableOpacity onPress={onOpenProfile} accessibilityRole="button" style={styles.profileTargetAction}>
                <Text style={styles.profileTargetActionText}>Review nutrition setup in Profile</Text>
              </TouchableOpacity>
            ) : null}
            <View style={styles.macroRow}>
              <NutritionMetric
                label="Protein"
                value={formatNutritionNumber(summary.value.consumed.protein_g)}
                target={macroTargets?.protein_g}
                unit=" g"
                progressValue={summary.value.consumed.protein_g}
                progressTarget={macroTargets?.protein_g}
              />
              <NutritionMetric
                label="Carbs"
                value={formatNutritionNumber(summary.value.consumed.carbohydrates_g)}
                target={macroTargets?.carbohydrates_g}
                unit=" g"
                progressValue={summary.value.consumed.carbohydrates_g}
                progressTarget={macroTargets?.carbohydrates_g}
              />
              <NutritionMetric
                label="Fat"
                value={formatNutritionNumber(summary.value.consumed.fat_g)}
                target={macroTargets?.fat_g}
                unit=" g"
                progressValue={summary.value.consumed.fat_g}
                progressTarget={macroTargets?.fat_g}
              />
            </View>
          </Surface>
        ) : null}
      </View>

      <View style={styles.section}>
        <SectionHeader title="Next steps" />
        <View style={styles.quickActions}>
          <TouchableOpacity style={styles.quickAction} onPress={onOpenMeals} accessibilityRole="button">
            <View style={styles.quickIcon}><AppIcon name="meals" color={colors.accent} size={24} /></View>
            <Text style={styles.quickActionLabel}>Log food</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickAction} onPress={onOpenPlan} accessibilityRole="button">
            <View style={styles.quickIcon}><AppIcon name="plan" color={colors.accent} size={24} /></View>
            <Text style={styles.quickActionLabel}>View plan</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickAction} onPress={onOpenGroceries} accessibilityRole="button">
            <View style={styles.quickIcon}><AppIcon name="groceries" color={colors.accent} size={24} /></View>
            <Text style={styles.quickActionLabel}>Groceries</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.section}>
        <SectionHeader title="Today's plan" actionLabel="View plan" onAction={onOpenPlan} />
        {isLoading && !plan.value ? (
          <Surface style={styles.loadingCard}>
            <ActivityIndicator color={colors.accent} />
            <Text style={typography.secondary}>Loading today's plan…</Text>
          </Surface>
        ) : plan.error ? (
          <StatePanel kind="error" title="Today's plan unavailable" message={plan.error} action={<PrimaryButton label="Try again" onPress={() => void loadDashboard(true)} />} />
        ) : plan.value && plan.value.items.length > 0 ? (
          <Surface padded={false} style={styles.planCard}>
            <View style={styles.planSummary}>
              <Text style={styles.planCount}>{plan.value.items.length}</Text>
              <View style={styles.planSummaryText}>
                <Text style={styles.planSummaryTitle}>foods planned</Text>
                <Text style={styles.planSummarySubtext}>Planned nutrition · not yet logged</Text>
              </View>
              <AppIcon name="plan" color={colors.accent} size={26} />
            </View>
            {mealGroups.map((group) => {
              const items = plan.value!.items.filter((item) => item.meal_type === group.key);
              if (!items.length) return null;
              return (
                <View key={group.key} style={styles.planMealRow}>
                  <Text style={styles.planMealName}>{group.label}</Text>
                  <Text style={styles.planMealFoods} numberOfLines={2}>
                    {formatPlannedFoodNames(items.map((item) => item.food_name))}
                  </Text>
                </View>
              );
            })}
            <View style={styles.projectedRow}>
              <Text style={styles.projectedLabel}>Projected for plan</Text>
              <Text style={styles.projectedValue}>{formatNutritionNumber(plan.value.totals.calories, { maximumFractionDigits: 0 })} kcal</Text>
            </View>
          </Surface>
        ) : (
          <Surface style={styles.emptyPlan}>
            <Text style={styles.emptyTitle}>Nothing planned for today</Text>
            <Text style={styles.emptyCopy}>Add meals to your plan when you’re ready.</Text>
            <TouchableOpacity onPress={onOpenPlan} style={styles.inlineAction} accessibilityRole="button">
              <Text style={styles.inlineActionText}>Plan today's meals</Text>
            </TouchableOpacity>
          </Surface>
        )}
      </View>

      <View style={styles.section}>
        <SectionHeader title="For you" actionLabel="See all" onAction={onOpenRecommendations} />
        {isLoading && !recommendations.value ? (
          <Surface style={styles.loadingCard}>
            <ActivityIndicator color={colors.accent} />
            <Text style={typography.secondary}>Finding recommendations…</Text>
          </Surface>
        ) : recommendations.error ? (
          <StatePanel
            kind={recommendations.code === "nutrition_setup_required" || recommendations.code === "nutrition_target_unverified" ? "empty" : "error"}
            title={recommendations.code === "nutrition_setup_required" ? "Nutrition setup required" : recommendations.code === "nutrition_target_unverified" ? "Target needs review" : "Recommendations unavailable"}
            message={recommendations.error}
            action={<PrimaryButton label={recommendations.code === "nutrition_setup_required" || recommendations.code === "nutrition_target_unverified" ? "Open Profile" : "Try again"} onPress={() => recommendations.code === "nutrition_setup_required" || recommendations.code === "nutrition_target_unverified" ? onOpenProfile() : void loadDashboard(true)} />}
          />
        ) : topRecommendation ? (
          <Surface style={styles.recommendationCard}>
            <View style={styles.recommendationHeader}>
              <View style={styles.recommendationText}>
                <Text style={styles.recommendationEyebrow}>Recommended food</Text>
                <Text style={styles.recommendationName}>{topRecommendation.food.name}</Text>
              </View>
              {topRecommendation.in_inventory ? <Text style={styles.inventoryBadge}>In inventory</Text> : null}
            </View>
            <Text style={styles.recommendationQuantity}>
              {formatFoodQuantity(topRecommendation.suggested_quantity)} {topRecommendation.quantity_unit}
              {` · ${formatNutritionNumber(topRecommendation.nutrition.calories, { maximumFractionDigits: 0 })} kcal`}
            </Text>
            <Text style={styles.recommendationRationale}>
              {formatRecommendationBudgetRationale(topRecommendation.rationale, topRecommendation.nutrition.calories, recommendationRemainingCalories)}
            </Text>
            <View style={styles.recommendationActions}>
              <PrimaryButton label="Add to Plan" onPress={() => addRecommendation(topRecommendation)} style={styles.recommendationButton} />
              <TouchableOpacity onPress={onOpenRecommendations} style={styles.moreRecommendations} accessibilityRole="button">
                <Text style={styles.inlineActionText}>More</Text>
              </TouchableOpacity>
            </View>
          </Surface>
        ) : recommendations.value ? (
          <StatePanel kind="empty" title="No recommendations right now" message="Check again after your nutrition summary updates." />
        ) : null}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.screen, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.lg },
  greeting: { gap: spacing.xxs },
  date: { ...typography.secondary },
  section: { gap: spacing.sm },
  calorieCard: { gap: spacing.md },
  calorieNumbers: { flexDirection: "row", alignItems: "flex-end" },
  calorieBlock: { flex: 1, minWidth: 0, gap: spacing.xxs },
  remainingBlock: { alignItems: "flex-end" },
  metricLabel: { ...typography.secondary, fontWeight: "600" },
  calorieValue: { fontFamily: fontFamilies.bold, fontSize: 34, lineHeight: 40, fontWeight: "800", color: colors.textPrimary, fontVariant: ["tabular-nums"] },
  remainingValue: { fontFamily: fontFamilies.bold, fontSize: 28, lineHeight: 36, fontWeight: "800", color: colors.accent, fontVariant: ["tabular-nums"], maxWidth: "100%" },
  metricUnit: { ...typography.caption },
  targetCaption: { ...typography.caption, textAlign: "center", marginTop: -spacing.xs },
  profileTargetAction: { minHeight: 40, alignItems: "center", justifyContent: "center" },
  profileTargetActionText: { ...typography.caption, color: colors.accent, fontWeight: "700" },
  macroRow: { flexDirection: "row", gap: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  planCard: { overflow: "hidden" },
  planSummary: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, backgroundColor: colors.accentTint },
  planCount: { fontFamily: fontFamilies.bold, fontSize: 30, lineHeight: 36, fontWeight: "800", color: colors.accent, fontVariant: ["tabular-nums"] },
  planSummaryText: { flex: 1, gap: 2 },
  planSummaryTitle: { ...typography.cardTitle },
  planSummarySubtext: { ...typography.caption },
  planMealRow: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  planMealName: { width: 82, flexShrink: 0, ...typography.secondary, fontWeight: "700", color: colors.textPrimary },
  planMealFoods: { flex: 1, minWidth: 0, ...typography.secondary },
  projectedRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  projectedLabel: { ...typography.caption },
  projectedValue: { ...typography.secondary, color: colors.textPrimary, fontWeight: "700", fontVariant: ["tabular-nums"] },
  emptyPlan: { gap: spacing.xs },
  emptyTitle: { ...typography.cardTitle },
  emptyCopy: { ...typography.secondary },
  inlineAction: { minHeight: sizes.touchTarget, justifyContent: "center", alignSelf: "flex-start", paddingHorizontal: spacing.xs },
  inlineActionText: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, fontWeight: "700" },
  quickActions: { flexDirection: "row", gap: spacing.sm },
  quickAction: { flex: 1, minWidth: 0, minHeight: 92, borderWidth: 1, borderColor: colors.border, borderRadius: radii.card, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", gap: spacing.xs, padding: spacing.sm },
  quickIcon: { width: 40, height: 40, borderRadius: radii.pill, backgroundColor: colors.accentTint, alignItems: "center", justifyContent: "center" },
  quickActionLabel: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, color: colors.textPrimary, fontWeight: "700", textAlign: "center" },
  recommendationCard: { gap: spacing.sm },
  recommendationHeader: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  recommendationText: { flex: 1, gap: spacing.xxs },
  recommendationEyebrow: { ...typography.caption, color: colors.accent, fontWeight: "700" },
  recommendationName: { ...typography.cardTitle },
  inventoryBadge: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, color: colors.success, fontWeight: "700", backgroundColor: colors.successTint, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs },
  recommendationQuantity: { ...typography.secondary, color: colors.textPrimary, fontWeight: "700" },
  recommendationRationale: { ...typography.secondary },
  recommendationActions: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.xs },
  recommendationButton: { flex: 1 },
  moreRecommendations: { minHeight: sizes.touchTarget, minWidth: 54, alignItems: "center", justifyContent: "center" },
  loadingCard: { minHeight: 96, alignItems: "center", justifyContent: "center", gap: spacing.sm },
});
