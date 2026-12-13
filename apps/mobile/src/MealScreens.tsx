import React, { useState, useEffect, useRef } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
} from "react-native";
import { mealClient, MealType, MealEntryWithDetails, DailyNutritionSummary } from "./mealClient";
import { foodClient, Food } from "./foodClient";
import { AppIcon, LoadingState, NutritionMetric, PageHeader, PrimaryButton, ProgressBar, SectionHeader, StatePanel, Surface } from "./components";
import {fontFamilies,  colors, radii, sizes, spacing, typography } from "./theme";
import { formatNutritionNumber } from "./formatNutritionNumber";
import { DEBOUNCED_SEARCH_DELAY_MS, LatestRequestGate, runLatestRequest, scheduleDebouncedTask } from "./latestRequest";
import { getMealDatePresentation } from "./mealDatePresentation";
import { formatFiberAmount, getCalorieBalancePresentation } from "./calorieBalancePresentation";
import { getMealSectionCalories, MEAL_SECTION_NAMES } from "./mealSectionPresentation";
import { resolveDailyTargetPresentation } from "./dailyTargetPresentation";
import { MealPlanQuantityInput } from "./MealPlanQuantityInput";
import { mealQuantityHint, startMealQuantity, resolveMealQuantity, switchMealQuantity, typeMealQuantity } from "./mealQuantity";


export const getTodayDateString = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const addDays = (dateStr: string, days: number): string => {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const dayStr = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${dayStr}`;
};

export const isNextDateDisabled = (selectedDate: string, todayDate?: string): boolean => {
  const today = todayDate || getTodayDateString();
  return selectedDate >= today;
};

export const getNextNavDate = (selectedDate: string, todayDate?: string): string | null => {
  const today = todayDate || getTodayDateString();
  if (selectedDate >= today) return null;
  const nextDate = addDays(selectedDate, 1);
  return nextDate <= today ? nextDate : null;
};

interface MealTrackingScreenProps {
  onBack: () => void;
  refreshKey?: number;
}

export const MealTrackingScreen: React.FC<MealTrackingScreenProps> = ({ onBack, refreshKey }) => {
  const [selectedDate, setSelectedDate] = useState(getTodayDateString());
  const [meals, setMeals] = useState<MealEntryWithDetails[]>([]);
  const [summary, setSummary] = useState<DailyNutritionSummary | null>(null);
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<number | null>(null);
  const [addMealTypeName, setAddMealTypeName] = useState<string | undefined>(undefined);
  const requestGate = useRef(new LatestRequestGate());
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;

  useEffect(() => {
    void loadData(selectedDate);
    return () => requestGate.current.invalidate();
  }, [selectedDate, refreshKey]);

  const loadData = async (date = selectedDate) => {
    const request = requestGate.current.begin();
    try {
      setError(null);
      setIsRefreshing(true);

      const [mealsData, summaryData] = await Promise.all([
        mealClient.getMealsForDate(date),
        mealClient.getDailyNutritionSummary(date),
      ]);

      if (!requestGate.current.isCurrent(request)) return;
      if (summaryData.date !== date) {
        throw new Error("The nutrition summary did not match the selected date. Please retry.");
      }
      setMeals(mealsData);
      setSummary(summaryData);
      setLoadedDate(date);
    } catch (err) {
      if (!requestGate.current.isCurrent(request)) return;
      const message = err instanceof Error ? err.message : "Failed to load meals";
      setError(message);
    } finally {
      if (requestGate.current.isCurrent(request)) setIsRefreshing(false);
    }
  };

  const handlePreviousDay = () => {
    setSelectedDate(addDays(selectedDate, -1));
  };

  const handleNextDay = () => {
    const nextDate = getNextNavDate(selectedDate);
    if (nextDate) {
      setSelectedDate(nextDate);
    }
  };

  const handleDeleteMeal = async (entryId: number) => {
    Alert.alert("Delete Meal", "Are you sure you want to delete this meal?", [
      { text: "Cancel", onPress: () => {} },
      {
        text: "Delete",
        onPress: async () => {
          try {
            await mealClient.deleteMealEntry(entryId);
            await loadData(selectedDateRef.current);
          } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to delete meal";
            setError(message);
          }
        },
      },
    ]);
  };

  const handleEditMeal = (entryId: number) => {
    setEditingEntryId(entryId);
    setShowAddForm(true);
  };

  const handleAddComplete = async () => {
    setShowAddForm(false);
    setEditingEntryId(null);
    setAddMealTypeName(undefined);
    await loadData();
  };

  const hasCurrentData = loadedDate === selectedDate;
  const todayDate = getTodayDateString();
  const isNextDisabled = isNextDateDisabled(selectedDate, todayDate);
  const selectedDatePresentation = getMealDatePresentation(selectedDate, todayDate);
  if (showAddForm) {
    return (
      <AddMealForm
        selectedDate={selectedDate}
        editingEntryId={editingEntryId}
        initialMealTypeName={addMealTypeName}
        onComplete={handleAddComplete}
        onCancel={() => {
          setShowAddForm(false);
          setEditingEntryId(null);
          setAddMealTypeName(undefined);
        }}
      />
    );
  }

  const mealsByType: { [key: string]: MealEntryWithDetails[] } = {};
  meals.forEach((meal) => {
    if (!mealsByType[meal.meal_type_name]) {
      mealsByType[meal.meal_type_name] = [];
    }
    mealsByType[meal.meal_type_name].push(meal);
  });

  const remainingCalories = summary?.remaining?.calories;
  const dateTargets = resolveDailyTargetPresentation(summary, selectedDate);
  const calorieBalance = getCalorieBalancePresentation(remainingCalories, dateTargets.targets !== null);
  const calorieBalanceTone = calorieBalance.state === "over"
    ? styles.calorieBalanceOver
    : calorieBalance.state === "reached"
      ? styles.calorieBalanceReached
      : styles.calorieBalanceNormal;
  const getMealEntries = (mealType: string) => mealsByType[mealType] || [];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.diaryContent} showsVerticalScrollIndicator={false}>
      <PageHeader title="Meals" subtitle="Your food diary" />

      <View style={styles.dateNav}>
        <TouchableOpacity onPress={handlePreviousDay} style={styles.dateNavButton} activeOpacity={0.68} accessibilityRole="button" accessibilityLabel="Previous day">
          <AppIcon name="back" color={colors.accent} size={20} />
        </TouchableOpacity>
        <View style={styles.dateCenter}>
          {selectedDatePresentation.relativeLabel ? (
            <Text style={styles.dateCaption}>{selectedDatePresentation.relativeLabel}</Text>
          ) : null}
          <Text style={styles.dateText} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85}>
            {selectedDatePresentation.dateText}
          </Text>
        </View>
        <TouchableOpacity onPress={handleNextDay} disabled={isNextDisabled} style={[styles.dateNavButton, isNextDisabled && styles.dateNavButtonDisabled]} activeOpacity={0.68} accessibilityRole="button" accessibilityLabel="Next day" accessibilityState={{ disabled: isNextDisabled }}>
          <View style={styles.nextArrow}><AppIcon name="back" color={isNextDisabled ? colors.textMuted : colors.accent} size={20} /></View>
        </TouchableOpacity>
      </View>

      {error ? (
        <StatePanel
          kind="error"
          title="Couldn’t load meals"
          message={error}
          action={<PrimaryButton label="Try again" onPress={() => void loadData()} />}
        />
      ) : null}

      {isRefreshing && hasCurrentData ? <LoadingState label="Updating diary…" style={styles.refreshState} /> : null}
      {!hasCurrentData && !error ? <LoadingState label="Loading your diary…" style={styles.refreshState} /> : null}

      {hasCurrentData && summary ? (
        <View style={styles.summarySection}>
          <SectionHeader title="Nutrition summary" />
          <Surface style={styles.summaryCard}>
            <View style={styles.calorieSummary}>
              <View style={styles.calorieSummaryMain}>
                <Text style={styles.summaryLabel}>Consumed</Text>
                <View style={styles.calorieConsumedValue}>
                  <Text style={styles.calorieValue}>{formatNutritionNumber(summary.consumed.calories, { maximumFractionDigits: 0 })}</Text>
                  <Text style={styles.calorieUnit}>kcal</Text>
                </View>
              </View>
              <View style={styles.calorieSummarySide}>
                <Text style={[styles.summaryLabel, calorieBalanceTone]}>{calorieBalance.label}</Text>
                <View style={styles.calorieBalanceValue}>
                  <Text style={[styles.remainingValue, calorieBalanceTone]}>
                    {calorieBalance.amount === null
                      ? "—"
                      : formatNutritionNumber(calorieBalance.amount, { maximumFractionDigits: 0 })}
                  </Text>
                  {calorieBalance.unit ? <Text style={styles.calorieUnit}>{calorieBalance.unit}</Text> : null}
                </View>
              </View>
            </View>
            {dateTargets.targets ? (
              <>
                <ProgressBar
                  value={summary.consumed.calories}
                  target={dateTargets.targets.calories}
                  color={calorieBalance.state === "over" ? colors.warning : colors.accent}
                  accessibilityLabel={calorieBalance.state === "over"
                    ? `Calories consumed: ${formatNutritionNumber(summary.consumed.calories, { maximumFractionDigits: 0 })} kcal; ${formatNutritionNumber(calorieBalance.amount, { maximumFractionDigits: 0 })} kcal over target`
                    : "Calories consumed against target"}
                />
                <Text style={styles.targetLine}>{dateTargets.status === "unverified_legacy" ? "Unverified legacy target " : "Daily target "}{formatNutritionNumber(dateTargets.targets.calories, { maximumFractionDigits: 0 })} kcal</Text>
              </>
            ) : <Text style={styles.targetLine}>Daily target unavailable for this date</Text>}
            {dateTargets.status === "unverified_legacy" ? (
              <Text style={styles.targetStatusNotice}>This historical target is unverified legacy data.</Text>
            ) : dateTargets.status === "unavailable" ? (
              <Text style={styles.targetStatusNotice}>No target snapshot applies to this date.</Text>
            ) : null}
            <View style={styles.macroSummary}>
              <NutritionMetric label="Protein" value={formatNutritionNumber(summary.consumed.protein_g)} target={dateTargets.targets?.protein_g} unit=" g" progressValue={summary.consumed.protein_g} progressTarget={dateTargets.targets?.protein_g} />
              <NutritionMetric label="Carbs" value={formatNutritionNumber(summary.consumed.carbohydrates_g)} target={dateTargets.targets?.carbohydrates_g} unit=" g" progressValue={summary.consumed.carbohydrates_g} progressTarget={dateTargets.targets?.carbohydrates_g} />
              <NutritionMetric label="Fat" value={formatNutritionNumber(summary.consumed.fat_g)} target={dateTargets.targets?.fat_g} unit=" g" progressValue={summary.consumed.fat_g} progressTarget={dateTargets.targets?.fat_g} />
            </View>
            <View style={styles.fiberLine}>
              <Text style={styles.fiberLabel}>Fiber</Text>
              <Text style={styles.fiberValue}>{formatFiberAmount(summary.consumed.fiber_g)}</Text>
            </View>
          </Surface>
        </View>
      ) : null}

      {hasCurrentData ? <View style={styles.mealSections}>
        <SectionHeader title="Logged meals" />
        {MEAL_SECTION_NAMES.map((mealType) => {
          const mealEntries = getMealEntries(mealType);
          const mealCalories = getMealSectionCalories(mealEntries);
          return (
            <Surface key={mealType} padded={false} style={styles.mealSection}>
              <View style={styles.mealSectionHeader}>
                <View style={styles.mealSectionTitleWrap}>
                  <Text style={styles.mealTypeTitle} accessibilityRole="header">{mealType}</Text>
                  {mealEntries.length ? (
                    <Text style={styles.mealTotal}>{formatNutritionNumber(mealCalories, { maximumFractionDigits: 0 })} kcal</Text>
                  ) : null}
                </View>
                <TouchableOpacity
                    style={styles.addMealAction}
                    onPress={() => {
                      setAddMealTypeName(mealType);
                      setShowAddForm(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Add food to ${mealType.toLowerCase()}`}
                    activeOpacity={0.72}
                  >
                    <AppIcon name="plus" color={colors.accent} size={20} />
                    <Text style={styles.addMealText}>Add food</Text>
                  </TouchableOpacity>
              </View>
              {mealEntries.length === 0 ? (
                <View style={styles.emptyMeal}>
                  <Text style={styles.emptyMealText}>No food logged yet</Text>
                </View>
              ) : mealEntries.map((entry, index) => (
                <View key={entry.id} style={[styles.mealEntry, index > 0 && styles.mealEntryDivider]}>
                  <View style={styles.mealEntryContent}>
                    <Text style={styles.mealFoodName}>{entry.food_name}</Text>
                    <Text style={styles.mealQuantity}>
                      {formatNutritionNumber(entry.quantity_value, { maximumFractionDigits: 2 })} {entry.quantity_unit}
                    </Text>
                    <View style={styles.mealNutrition}>
                      <Text style={styles.mealCalories}>{formatNutritionNumber(entry.calories, { maximumFractionDigits: 0 })} kcal</Text>
                      <Text style={styles.mealNutritionItem}>P {formatNutritionNumber(entry.protein_g)} g</Text>
                      <Text style={styles.mealNutritionItem}>C {formatNutritionNumber(entry.carbohydrates_g)} g</Text>
                      <Text style={styles.mealNutritionItem}>F {formatNutritionNumber(entry.fat_g)} g</Text>
                    </View>
                  </View>
                  <View style={styles.mealActions}>
                    <TouchableOpacity style={styles.rowAction} onPress={() => handleEditMeal(entry.id)} activeOpacity={0.72} accessibilityRole="button" accessibilityLabel={`Edit ${entry.food_name}`}>
                      <Text style={styles.rowActionText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.rowAction, styles.rowActionDeleteSurface]} onPress={() => handleDeleteMeal(entry.id)} activeOpacity={0.72} accessibilityRole="button" accessibilityLabel={`Delete ${entry.food_name}`}>
                      <Text style={styles.rowActionDeleteText}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </Surface>
          );
        })}
      </View> : null}
    </ScrollView>
  );
};

interface AddMealFormProps {
  selectedDate: string;
  editingEntryId: number | null;
  initialMealTypeName?: string;
  onComplete: () => void;
  onCancel: () => void;
}

const AddMealForm: React.FC<AddMealFormProps> = ({
  selectedDate,
  editingEntryId,
  initialMealTypeName,
  onComplete,
  onCancel,
}) => {
  const [mealTypes, setMealTypes] = useState<MealType[]>([]);
  const [selectedMealType, setSelectedMealType] = useState<MealType | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [foods, setFoods] = useState<Food[]>([]);
  const [selectedFood, setSelectedFood] = useState<Food | null>(null);
  const [quantity, setQuantity] = useState<ReturnType<typeof startMealQuantity>>(null);
  const resolved = quantity ? resolveMealQuantity(quantity) : null;
  const changeQuantity = (value: string) => {
    setSaveError(null);
    if (quantity) setQuantity(typeMealQuantity(quantity, value));
  };
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const searchGate = useRef(new LatestRequestGate());
  const selectedDatePresentation = getMealDatePresentation(selectedDate, getTodayDateString());

  useEffect(() => {
    loadInitialData();
  }, []);

  const loadInitialData = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const types = await mealClient.getMealTypes();
      setMealTypes(types);
      const normalizeMealName = (name: string) => name.toLowerCase().replace(/s$/, "");
      const preferredMealType = initialMealTypeName
        ? types.find((type) => normalizeMealName(type.name) === normalizeMealName(initialMealTypeName))
        : undefined;
      setSelectedMealType(preferredMealType || types[0] || null);

      if (editingEntryId) {
        const entry = await mealClient.getMealEntryById(editingEntryId);
        const mealType = types.find((t) => t.id === entry.meal_type_id);
        setSelectedMealType(mealType || types[0]);
        setQuantity(startMealQuantity({
          serving_size: entry.food_serving_size,
          serving_unit: entry.food_serving_unit,
        }, entry));
        setSearchQuery(entry.food_name);
        setSelectedFood({
          id: entry.food_id,
          category_id: 0,
          name: entry.food_name,
          description: null,
          serving_size: entry.food_serving_size,
          serving_unit: entry.food_serving_unit,
          calories_per_serving: 0,
          protein_g: 0,
          carbohydrates_g: 0,
          fat_g: 0,
          fiber_g: null,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load data";
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const query = searchQuery.trim();
    const request = searchGate.current.begin();
    setSearchError(null);

    if (!query || (selectedFood && selectedFood.name === searchQuery)) {
      setFoods([]);
      setSearchLoading(false);
      return () => searchGate.current.invalidate();
    }

    setFoods([]);
    setSearchLoading(true);
    const cancelDebounce = scheduleDebouncedTask(() => {
      void runLatestRequest(
        request,
        searchGate.current,
        () => foodClient.searchFoods(query, undefined, 30),
        (result) => setFoods(result.foods),
        (err) => setSearchError(err instanceof Error ? err.message : "Food search failed. Please try again."),
        () => setSearchLoading(false),
      );
    }, DEBOUNCED_SEARCH_DELAY_MS);

    return () => {
      cancelDebounce();
      searchGate.current.invalidate();
    };
  }, [searchQuery, selectedFood, searchAttempt]);

  const handleSave = async () => {
    if (!selectedMealType || !selectedFood) {
      Alert.alert("Error", "Please fill in all fields");
      return;
    }

    if (!quantity || !resolved || "error" in resolved) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      if (editingEntryId) {
        await mealClient.updateMealEntry(
          editingEntryId,
          selectedFood.id,
          selectedMealType.id,
          resolved.amount,
          quantity.unit,
          selectedDate
        );
      } else {
        await mealClient.createMealEntry(
          selectedFood.id,
          selectedMealType.id,
          resolved.amount,
          quantity.unit,
          selectedDate
        );
      }
      onComplete();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save meal";
      setSaveError(message);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <View style={styles.loadingContainer}><LoadingState label="Preparing food entry…" /></View>;
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : "height"}>
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.formContent}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.formHeader}>
        <TouchableOpacity onPress={onCancel} style={styles.cancelAction} accessibilityRole="button">
          <Text style={styles.cancelButton}>Cancel</Text>
        </TouchableOpacity>
        <PageHeader
          title={editingEntryId ? "Edit food" : "Add food"}
          subtitle={selectedDatePresentation.relativeLabel
            ? `${selectedDatePresentation.relativeLabel} · ${selectedDatePresentation.dateText}`
            : selectedDatePresentation.dateText}
          style={styles.formPageHeader}
        />
      </View>

      {error ? <StatePanel kind="error" title="Couldn’t load meal details" message={error} /> : null}
      {error ? <PrimaryButton label="Retry" onPress={() => void loadInitialData()} /> : null}

      <View style={styles.formSection}>
        <Text style={styles.label}>Meal Type</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {mealTypes.map((type) => (
            <TouchableOpacity
              key={type.id}
              style={[
                styles.mealTypeButton,
                selectedMealType?.id === type.id && styles.mealTypeButtonActive,
              ]}
              onPress={() => setSelectedMealType(type)}
              accessibilityRole="radio"
              accessibilityLabel={type.name}
              accessibilityState={{ selected: selectedMealType?.id === type.id }}
            >
              <Text
                style={[
                  styles.mealTypeButtonText,
                  selectedMealType?.id === type.id && styles.mealTypeButtonTextActive,
                ]}
              >
                {type.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={styles.formSection}>
        <Text style={styles.label}>Food</Text>
        <TextInput
          style={styles.searchInput}
          placeholder="Search food..."
          value={searchQuery}
          onChangeText={(text) => {
            setSelectedFood(null);
            setQuantity(null);
            setSaveError(null);
            setSearchQuery(text);
          }}
        />

        {searchLoading ? (
          <View style={styles.searchStatus} accessibilityRole="progressbar" accessibilityLabel="Searching foods">
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={typography.caption}>Searching foods…</Text>
          </View>
        ) : null}
        {searchError ? (
          <StatePanel
            kind="error"
            title="Food search failed"
            message={searchError}
            action={<PrimaryButton label="Retry search" onPress={() => setSearchAttempt((attempt) => attempt + 1)} />}
          />
        ) : null}

        {selectedFood && (
          <View style={styles.selectedFoodBox}>
            <Text style={styles.selectedFoodName}>{selectedFood.name}</Text>
            <Text style={styles.selectedFoodServing}>
              Serving: {selectedFood.serving_size} {selectedFood.serving_unit}
            </Text>
          </View>
        )}

        {foods.length > 0 ? (
          <View style={styles.foodList}>
            {foods.map((food) => (
              <TouchableOpacity
                key={food.id}
                style={styles.foodSearchResult}
                onPress={() => {
                  setSelectedFood(food);
                  setQuantity(startMealQuantity(food));
                  setSaveError(null);
                  setSearchQuery(food.name);
                  setFoods([]);
                }}
                accessibilityRole="button"
                accessibilityLabel={`${food.name}, ${food.serving_size} ${food.serving_unit}`}
              >
                <Text style={styles.foodName}>{food.name}</Text>
                <Text style={styles.foodServing}>
                  {food.serving_size} {food.serving_unit}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        {!searchLoading && !searchError && searchQuery.trim().length > 0 && !selectedFood && foods.length === 0 ? (
          <Text style={styles.searchEmpty}>No foods found. Try another search.</Text>
        ) : null}
      </View>

      {selectedFood && (quantity && resolved ? (
        <View style={styles.formSection}>
          <MealPlanQuantityInput
            servingSize={quantity.size}
            servingUnit={quantity.unit}
            mode={quantity.mode}
            servingsValue={quantity.mode === "servings" ? quantity.value : ""}
            foodQuantityValue={quantity.mode === "food-unit" ? quantity.value : ""}
            onModeChange={(mode) => setQuantity(switchMealQuantity(quantity, mode))}
            onServingsChange={changeQuantity}
            onFoodQuantityChange={changeQuantity}
            hint={mealQuantityHint(quantity)}
          />
          {"error" in resolved && <Text accessibilityRole="alert" style={styles.quantityError}>{resolved.error}</Text>}
        </View>
      ) : (
        <StatePanel kind="error" title="Quantity unavailable" message="The serving size or saved quantity is missing or incompatible. Select a food with valid serving details." />
      ))}

      <PrimaryButton
        style={styles.saveButton}
        onPress={handleSave}
        disabled={!resolved || "error" in resolved}
        loading={isSaving}
        label={editingEntryId ? "Update meal" : "Add meal"}
      />
      {saveError ? <StatePanel kind="error" title="Couldn’t save food" message={saveError} /> : null}
    </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  loadingContainer: { flex: 1, backgroundColor: colors.background, alignItems: "center", justifyContent: "center", padding: spacing.xl },
  diaryContent: { paddingHorizontal: spacing.screen, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  dateNav: { minHeight: 72, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.card },
  dateNavButton: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: "center", justifyContent: "center", borderRadius: radii.pill, backgroundColor: colors.accentTint },
  dateNavButtonDisabled: { backgroundColor: colors.disabledSurface },
  nextArrow: { transform: [{ rotate: "180deg" }] },
  dateCenter: { flex: 1, minWidth: 0, alignItems: "center", gap: spacing.xxs, paddingHorizontal: spacing.xs },
  dateCaption: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, color: colors.accent, fontWeight: "700", letterSpacing: 0.4 },
  dateText: { fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, color: colors.textPrimary, fontWeight: "700", textAlign: "center", flexShrink: 1 },
  summarySection: { gap: spacing.sm },
  summaryCard: { gap: spacing.md },
  calorieSummary: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  calorieSummaryMain: { flex: 1, minWidth: 0, gap: spacing.xxs },
  calorieSummarySide: { maxWidth: "48%", alignItems: "flex-end", gap: spacing.xxs },
  calorieConsumedValue: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: spacing.xs },
  calorieBalanceValue: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", justifyContent: "flex-end", columnGap: spacing.xxs },
  summaryLabel: { ...typography.secondary, fontWeight: "600" },
  calorieValue: { fontFamily: fontFamilies.extraBold, fontSize: sizes.nutritionValue, lineHeight: sizes.nutritionValueLine, fontWeight: "800", color: colors.textPrimary, fontVariant: ["tabular-nums"] },
  remainingValue: { fontFamily: fontFamilies.bold, fontSize: sizes.macroValue, lineHeight: sizes.macroValueLine, fontWeight: "700", color: colors.accent, fontVariant: ["tabular-nums"] },
  calorieBalanceNormal: { color: colors.accent },
  calorieBalanceReached: { color: colors.success },
  calorieBalanceOver: { color: colors.warning },
  calorieUnit: { ...typography.caption },
  targetLine: { ...typography.caption, textAlign: "right" },
  targetStatusNotice: { ...typography.caption, color: colors.warning },
  macroSummary: { flexDirection: "row", gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.md },
  fiberLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm },
  fiberLabel: { ...typography.caption },
  fiberValue: { ...typography.caption, color: colors.textPrimary, fontFamily: fontFamilies.bold, fontWeight: "700" },
  mealSections: { gap: spacing.md },
  mealSection: { overflow: "hidden" },
  mealSectionHeader: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  mealSectionTitleWrap: { flex: 1, minWidth: 0, gap: spacing.xxs },
  mealTypeTitle: { ...typography.cardTitle },
  mealTotal: { alignSelf: "flex-start", color: colors.accent, backgroundColor: colors.accentTint, fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, fontWeight: "700", fontVariant: ["tabular-nums"], paddingHorizontal: spacing.xs, paddingVertical: 2, borderRadius: radii.pill },
  addMealAction: { minHeight: sizes.touchTarget, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xxs, paddingHorizontal: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.accentTint },
  addMealText: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "700" },
  emptyMeal: { minHeight: 40, justifyContent: "center", marginHorizontal: spacing.sm, marginVertical: spacing.xs, paddingHorizontal: spacing.md, borderRadius: radii.control, backgroundColor: colors.background },
  emptyMealText: { ...typography.caption },
  mealEntry: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  mealEntryDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  mealEntryContent: { flex: 1, minWidth: 0, gap: spacing.xxs },
  mealFoodName: { ...typography.cardTitle, fontFamily: fontFamilies.bold, fontSize: 16, lineHeight: 22, flexShrink: 1 },
  mealQuantity: { ...typography.caption },
  mealNutrition: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.xxs },
  mealCalories: { color: colors.accent, backgroundColor: colors.accentTint, borderRadius: radii.pill, paddingHorizontal: spacing.xs, paddingVertical: 2, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "700", fontVariant: ["tabular-nums"] },
  mealNutritionItem: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, color: colors.textSecondary },
  mealActions: { flexDirection: "row", alignItems: "center", gap: spacing.xxs },
  rowAction: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, justifyContent: "center", alignItems: "center", paddingHorizontal: spacing.xs, borderRadius: radii.control, backgroundColor: colors.accentTint },
  rowActionDeleteSurface: { backgroundColor: colors.errorTint },
  rowActionText: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, fontWeight: "700" },
  rowActionDeleteText: { color: colors.error, fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, fontWeight: "700" },
  formContent: { paddingHorizontal: spacing.screen, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.lg },
  formHeader: { gap: spacing.xs },
  cancelAction: { alignSelf: "flex-start", minHeight: sizes.touchTarget, justifyContent: "center", paddingHorizontal: spacing.xs },
  cancelButton: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, fontWeight: "700" },
  formPageHeader: { minHeight: 0 },
  formSection: { gap: spacing.sm },
  label: { ...typography.secondary, color: colors.textPrimary, fontWeight: "700" },
  mealTypeButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginRight: spacing.xs },
  mealTypeButtonActive: { backgroundColor: colors.accentTint, borderColor: colors.accent },
  mealTypeButtonText: { fontFamily: fontFamilies.medium, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, color: colors.textSecondary, fontWeight: "600" },
  mealTypeButtonTextActive: { color: colors.accent, fontWeight: "700" },
  searchInput: { minHeight: sizes.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, backgroundColor: colors.surface, paddingHorizontal: spacing.md, fontFamily: fontFamilies.regular, fontSize: sizes.body, color: colors.textPrimary },
  refreshState: { paddingVertical: spacing.xs },
  searchStatus: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.xs },
  searchEmpty: { ...typography.secondary, paddingHorizontal: spacing.xs, paddingVertical: spacing.sm },
  selectedFoodBox: { padding: spacing.md, marginTop: spacing.xs, borderRadius: radii.control, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentTint, gap: spacing.xxs },
  selectedFoodName: { ...typography.cardTitle, color: colors.accent },
  selectedFoodServing: { ...typography.secondary },
  foodList: { marginTop: spacing.xs },
  foodSearchResult: { minHeight: 60, justifyContent: "center", paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.divider },
  foodName: { ...typography.body, fontWeight: "600" },
  foodServing: { ...typography.caption, marginTop: 2 },
  quantityError: { ...typography.secondary, color: colors.error },
  saveButton: { marginTop: spacing.sm },
});
