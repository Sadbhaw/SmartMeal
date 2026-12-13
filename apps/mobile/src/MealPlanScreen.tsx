import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  Modal,
} from "react-native";
import {
  mealPlanClient,
  MealPlan,
  MealPlanItem,
  MealPlanCategory,
  MealPlanMealNutrition,
} from "./mealPlanClient";
import { getMealPlanSections } from "./mealPlanResponse";
import {
  getTodayDateString,
} from "./MealScreens";
import { addPlanDays, formatPlanDate, getPlanMonth, getPlanWeek } from "./mealPlanDateUtils";
import { Food } from "./foodClient";
import { formatNutritionNumber as formatNumber } from "./formatNutritionNumber";
import {
  formatFoodQuantity,
  convertQuantityMode,
  resolveQuantityServings,
  supportsFoodUnitQuantity,
} from "./servingQuantity";
import {
  isValidFoodId,
  isValidServings,
  buildAddItemPayload,
  resolveInitialSelectedDate,
} from "./mealPlanAddItem";
import { AppIcon, LoadingState, PrimaryButton, ProgressBar, StatePanel } from "./components";
import {fontFamilies,  colors, radii, sizes, spacing, typography } from "./theme";
import { MealPlanQuantityInput } from "./MealPlanQuantityInput";

interface MealPlanScreenProps {
  onBack: () => void;
  embedded?: boolean;
  onAddFood: (date: string, mealType: MealPlanCategory) => void;
  onAddComplete?: () => void;
  onAddCancelled?: () => void;
  initialDate?: string;
  nutritionTargets?: {
    calories: number;
    protein_g: number;
    carbohydrates_g: number;
    fat_g: number;
  } | null;
  initialAddItem?: {
    foodId: number;
    foodName: string;
    servings: number;
    date: string;
    mealType: MealPlanCategory;
    foodServingSize?: number;
    foodServingUnit?: string;
  } | null;
}

const MEAL_SECTIONS: Array<{ category: MealPlanCategory; label: string }> = [
  { category: "breakfast", label: "Breakfast" },
  { category: "lunch", label: "Lunch" },
  { category: "dinner", label: "Dinner" },
  { category: "snack", label: "Snacks" },
];

const PlanQuantityForm: React.FC<React.PropsWithChildren> = ({ children }) => (
  <KeyboardAvoidingView
    style={styles.quantityAvoider}
    behavior={Platform.OS === "ios" ? "padding" : "height"}
  >
    <View style={styles.modalOverlay}>
      <View style={styles.modalCard}>
        <ScrollView
          style={styles.quantityScroll}
          contentContainerStyle={styles.quantityContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {children}
        </ScrollView>
      </View>
    </View>
  </KeyboardAvoidingView>
);

const MealSection: React.FC<{
  label: string;
  items: MealPlanItem[];
  totals?: MealPlanMealNutrition;
  onAddFood: () => void;
  onEditItem: (item: MealPlanItem) => void;
  onMoreActions: (item: MealPlanItem) => void;
}> = ({ label, items, totals, onAddFood, onEditItem, onMoreActions }) => (
  <View style={styles.section}>
    <View style={styles.sectionHeader}>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>{label}</Text>
        {items.length > 0 ? <Text style={styles.itemCount}>{items.length} {items.length === 1 ? "item" : "items"}</Text> : null}
      </View>
      <TouchableOpacity style={styles.addButton} onPress={onAddFood}>
        <Text style={styles.addButtonText}>+ Add Food</Text>
      </TouchableOpacity>
    </View>
    {items.length === 0 ? null : (
      <>
        {items.map((item) => (
          <View key={item.id} style={styles.itemRow}>
            <TouchableOpacity style={styles.itemRowContent} onPress={() => onEditItem(item)} accessibilityRole="button" accessibilityLabel={`Edit ${item.food_name}`}>
              <Text style={styles.itemName}>{item.food_name}</Text>
              <Text style={styles.itemServings}>
                {item.food_serving_size > 0 ? `${formatFoodQuantity(item.servings * item.food_serving_size)}${item.food_serving_unit ? ` ${item.food_serving_unit}` : ""} · ` : ""}{formatNumber(item.servings, { maximumFractionDigits: 2 })} {item.servings === 1 ? "serving" : "servings"}
              </Text>
            </TouchableOpacity>
            <Text style={styles.itemCalories}>{formatNumber(item.calories_per_serving * item.servings, { maximumFractionDigits: 0 })} kcal</Text>
            <TouchableOpacity style={styles.moreButton} onPress={() => onMoreActions(item)} accessibilityRole="button" accessibilityLabel={`More actions for ${item.food_name}`}><Text style={styles.moreButtonText}>•••</Text></TouchableOpacity>
          </View>
        ))}
        <View style={styles.mealNutrition}>
          <Text style={styles.mealNutritionTitle}>Meal nutrition</Text>
          {totals ? <View style={styles.mealNutritionMetrics}>
            <Text style={styles.mealNutritionMetric}>{formatNumber(totals.calories, { maximumFractionDigits: 0 })} kcal</Text>
            <Text style={styles.mealNutritionMetric}>P {formatNumber(totals.protein_g)}g</Text>
            <Text style={styles.mealNutritionMetric}>C {formatNumber(totals.carbohydrates_g)}g</Text>
            <Text style={styles.mealNutritionMetric}>F {formatNumber(totals.fat_g)}g</Text>
          </View> : <Text style={styles.mealNutritionMetric}>Summary unavailable</Text>}
        </View>
      </>
    )}
  </View>
);

export const MealPlanScreen: React.FC<MealPlanScreenProps> = ({
  onBack,
  embedded = false,
  onAddFood,
  onAddComplete,
  onAddCancelled,
  initialDate,
  nutritionTargets,
  initialAddItem,
}) => {
  const [selectedDate, setSelectedDate] = useState(
    resolveInitialSelectedDate(initialAddItem?.date ?? initialDate, getTodayDateString())
  );
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(selectedDate.slice(0, 7));
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingFood, setPendingFood] = useState<Food | null>(null);
  const [pendingMealType, setPendingMealType] = useState<MealPlanCategory | null>(null);
  const [servingsInput, setServingsInput] = useState("1");
  const [addQuantityMode, setAddQuantityMode] = useState<"servings" | "food-unit">("servings");
  const [foodQuantityInput, setFoodQuantityInput] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<MealPlanItem | null>(null);
  const [editServingsInput, setEditServingsInput] = useState("1");
  const [editQuantityMode, setEditQuantityMode] = useState<"servings" | "food-unit">("servings");
  const [editFoodQuantityInput, setEditFoodQuantityInput] = useState("");
  const [editMealType, setEditMealType] = useState<MealPlanCategory | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const [removingItem, setRemovingItem] = useState<MealPlanItem | null>(null);
  const [actionItem, setActionItem] = useState<MealPlanItem | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const addInFlightRef = useRef(false);

  const loadPlan = useCallback(async (date: string) => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const result = await mealPlanClient.getMealPlan(date);
      if (requestId !== requestIdRef.current) return;
      setPlan(result);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      const message = err instanceof Error ? err.message : "Failed to load meal plan";
      setError(message);
      setPlan(null);
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadPlan(selectedDate);
  }, [selectedDate, loadPlan]);

  useEffect(() => {
    if (!initialAddItem) return;
    const date = resolveInitialSelectedDate(initialAddItem.date, getTodayDateString());
    setSelectedDate(date);
    setPendingFood({
      id: initialAddItem.foodId,
      name: initialAddItem.foodName,
      serving_size: initialAddItem.foodServingSize ?? 0,
      serving_unit: initialAddItem.foodServingUnit ?? "",
    } as Food);
    setPendingMealType(initialAddItem.mealType);
    setServingsInput(String(initialAddItem.servings));
    setAddQuantityMode("servings");
    setFoodQuantityInput("");
    setAddError(null);
  }, [initialAddItem]);

  const handlePrevDate = () => setSelectedDate(addPlanDays(selectedDate, -1));
  const handleNextDate = () => setSelectedDate(addPlanDays(selectedDate, 1));
  const shiftCalendarMonth = (amount: number) => {
    const [year, month] = calendarMonth.split("-").map(Number);
    const date = new Date(year, month - 1 + amount, 1, 12);
    setCalendarMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  };
  const selectCalendarDate = (date: string) => {
    setSelectedDate(date);
    setCalendarOpen(false);
  };

  const handleAddFoodPressed = (category: MealPlanCategory) => {
    setAddError(null);
    onAddFood(selectedDate, category);
  };

  const handleCancelAdd = () => {
    setPendingFood(null);
    setPendingMealType(null);
    setServingsInput("1");
    setAddQuantityMode("servings");
    setFoodQuantityInput("");
    setAddError(null);
    onAddCancelled?.();
  };

  const changeAddQuantityMode = (mode: "servings" | "food-unit") => {
    if (!pendingFood || !supportsFoodUnitQuantity(pendingFood)) return;
    const values = convertQuantityMode(addQuantityMode, mode, servingsInput, foodQuantityInput, pendingFood.serving_size);
    if (!values) return;
    setServingsInput(values.servingsValue);
    setFoodQuantityInput(values.foodQuantityValue);
    setAddQuantityMode(mode);
  };

  const handleConfirmAdd = async () => {
    if (!pendingFood || !pendingMealType || addInFlightRef.current) return;
    const servings = resolveQuantityServings(addQuantityMode, servingsInput, foodQuantityInput, pendingFood.serving_size);
    if (servings === null || !isValidServings(servings)) {
      setAddError("Enter a positive quantity with no more than four serving decimals");
      return;
    }
    if (!isValidFoodId(pendingFood.id)) {
      setAddError("Invalid food selection. Please choose a food again.");
      return;
    }
    setIsAdding(true);
    addInFlightRef.current = true;
    setAddError(null);
    const payload = buildAddItemPayload(pendingFood.id, pendingMealType, servings);
    try {
      // The mutation response contains the updated plan and backend totals.
      const updatedPlan = await mealPlanClient.addPlannedItem(selectedDate, payload);
      setPlan(updatedPlan);
      setError(null);
      setPendingFood(null);
      setPendingMealType(null);
      setServingsInput("1");
      setAddQuantityMode("servings");
      setFoodQuantityInput("");
      onAddComplete?.();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Failed to add food");
    } finally {
      setIsAdding(false);
      addInFlightRef.current = false;
    }
  };

  const handleEditItemPressed = (item: MealPlanItem) => {
    setActionItem(null);
    setEditingItem(item);
    setEditServingsInput(String(item.servings));
    setEditQuantityMode("servings");
    setEditFoodQuantityInput("");
    setEditMealType(item.meal_type);
    setUpdateError(null);
  };

  const handleCancelEdit = () => {
    setEditingItem(null);
    setEditServingsInput("1");
    setEditQuantityMode("servings");
    setEditFoodQuantityInput("");
    setEditMealType(null);
    setUpdateError(null);
  };

  const changeEditQuantityMode = (mode: "servings" | "food-unit") => {
    if (!editingItem || !supportsFoodUnitQuantity({ serving_unit: editingItem.food_serving_unit })) return;
    const values = convertQuantityMode(editQuantityMode, mode, editServingsInput, editFoodQuantityInput, editingItem.food_serving_size);
    if (!values) return;
    setEditServingsInput(values.servingsValue);
    setEditFoodQuantityInput(values.foodQuantityValue);
    setEditQuantityMode(mode);
  };

  const handleConfirmEdit = async () => {
    if (!editingItem || !editMealType) return;
    const servings = resolveQuantityServings(editQuantityMode, editServingsInput, editFoodQuantityInput, editingItem.food_serving_size);
    if (servings === null || !isValidServings(servings)) {
      setUpdateError("Enter a positive quantity with no more than four serving decimals");
      return;
    }
    setIsUpdating(true);
    setUpdateError(null);
    try {
      const updatedPlan = await mealPlanClient.updatePlannedItem(selectedDate, editingItem.id, {
        meal_type: editMealType,
        servings,
      });
      setPlan(updatedPlan);
      setError(null);
      setEditingItem(null);
      setEditServingsInput("1");
      setEditQuantityMode("servings");
      setEditFoodQuantityInput("");
      setEditMealType(null);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : "Failed to update meal");
    } finally {
      setIsUpdating(false);
    }
  };

  const handleRemoveItemPressed = (item: MealPlanItem) => {
    setActionItem(null);
    setRemovingItem(item);
    setRemoveError(null);
  };

  const handleCancelRemove = () => {
    setRemovingItem(null);
    setRemoveError(null);
  };

  const handleConfirmRemove = async () => {
    if (!removingItem) return;
    setIsRemoving(true);
    setRemoveError(null);
    try {
      const updatedPlan = await mealPlanClient.removePlannedItem(selectedDate, removingItem.id);
      setPlan(updatedPlan);
      setError(null);
      setRemovingItem(null);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : "Failed to remove meal");
    } finally {
      setIsRemoving(false);
    }
  };

  const totals = plan?.totals;

  const pendingMealTypeLabel = pendingMealType
    ? MEAL_SECTIONS.find((s) => s.category === pendingMealType)?.label ??
      pendingMealType
    : "";
  const mealPlanSections = plan ? getMealPlanSections(plan) : [];

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        {!embedded ? (
          <TouchableOpacity style={styles.backButton} onPress={onBack} accessibilityRole="button">
            <AppIcon name="back" color={colors.accent} size={22} />
          </TouchableOpacity>
        ) : null}
        <View style={styles.headerText}>
          <Text style={typography.pageTitle} accessibilityRole="header">Plan</Text>
          <Text style={styles.headerSubtitle}>Meals you intend to eat</Text>
        </View>
      </View>

      <View style={styles.dateNav}>
        <TouchableOpacity style={styles.dateNavButton} onPress={handlePrevDate} accessibilityRole="button" accessibilityLabel="Previous day">
          <AppIcon name="back" color={colors.accent} size={20} />
        </TouchableOpacity>
        <View style={styles.dateCenter}>
          <Text style={styles.dateCaption}>{selectedDate === getTodayDateString() ? "TODAY" : "SELECTED DAY"}</Text>
          <Text style={styles.dateLabel}>{formatPlanDate(selectedDate, { weekday: "long", month: "long", day: "numeric" })}</Text>
        </View>
        <TouchableOpacity
          style={styles.dateNavButton}
          onPress={handleNextDate}
          accessibilityRole="button"
          accessibilityLabel="Next day"
        >
          <View style={styles.nextArrow}><AppIcon name="back" color={colors.accent} size={20} /></View>
        </TouchableOpacity>
      </View>

      <View style={styles.weekCard}>
        <View style={styles.weekHeader}>
          <Text style={styles.weekCaption}>{formatPlanDate(getPlanWeek(selectedDate)[0], { month: "short", day: "numeric" })} – {formatPlanDate(getPlanWeek(selectedDate)[6], { month: "short", day: "numeric" })}</Text>
          <View style={styles.weekActions}>
            <TouchableOpacity style={styles.weekArrow} onPress={() => setSelectedDate(addPlanDays(selectedDate, -7))} accessibilityRole="button" accessibilityLabel="Previous week"><AppIcon name="back" color={colors.accent} size={18} /></TouchableOpacity>
            <TouchableOpacity style={styles.weekArrow} onPress={() => setSelectedDate(addPlanDays(selectedDate, 7))} accessibilityRole="button" accessibilityLabel="Next week"><View style={styles.nextArrow}><AppIcon name="back" color={colors.accent} size={18} /></View></TouchableOpacity>
            <TouchableOpacity style={styles.weekArrow} onPress={() => { setCalendarMonth(selectedDate.slice(0, 7)); setCalendarOpen(true); }} accessibilityRole="button" accessibilityLabel="Open calendar"><AppIcon name="plan" color={colors.accent} size={18} /></TouchableOpacity>
          </View>
        </View>
        <View style={styles.weekDays}>
          {getPlanWeek(selectedDate).map((date) => {
            const selected = date === selectedDate;
            const today = date === getTodayDateString();
            return <TouchableOpacity key={date} style={[styles.weekDay, selected && styles.weekDaySelected, today && !selected && styles.weekDayToday]} onPress={() => setSelectedDate(date)} accessibilityRole="button" accessibilityLabel={formatPlanDate(date, { weekday: "long", month: "long", day: "numeric" })} accessibilityState={{ selected }}><Text style={[styles.weekDayName, selected && styles.weekDayNameSelected]}>{formatPlanDate(date, { weekday: "narrow" })}</Text><Text style={[styles.weekDayNumber, selected && styles.weekDayNumberSelected]}>{Number(date.slice(-2))}</Text></TouchableOpacity>;
          })}
        </View>
      </View>

      {isLoading ? (
        <LoadingState label="Loading your plan…" style={styles.centered} />
      ) : error ? (
        <StatePanel kind="error" title="Couldn’t load this plan" message={error} action={<PrimaryButton label="Try again" onPress={() => loadPlan(selectedDate)} />} style={styles.errorState} />
      ) : plan ? (
        <ScrollView style={styles.scrollView} contentContainerStyle={styles.planContent} showsVerticalScrollIndicator={false}>
          {plan.items.length === 0 && (
            <StatePanel kind="empty" title="Your plan is clear" message="Add food to Breakfast, Lunch, Dinner, or Snacks below." />
          )}
          {MEAL_SECTIONS.map((section) => {
            const sectionPlan = mealPlanSections.find((entry) => entry.category === section.category);
            return <MealSection
              key={section.category}
              label={section.label}
              items={sectionPlan?.items ?? []}
              totals={sectionPlan?.nutrition}
              onAddFood={() => handleAddFoodPressed(section.category)}
              onEditItem={handleEditItemPressed}
              onMoreActions={setActionItem}
            />;
          })}

          {totals && (
            <View style={styles.totalsCard}>
              <Text style={styles.totalsTitle}>Projected nutrition</Text>
              <Text style={styles.totalsSubtext}>Planned food only · not logged consumption</Text>
              {nutritionTargets ? (
                <>
                  <ProgressBar value={totals.calories} target={nutritionTargets.calories} accessibilityLabel="Planned calories against daily target" />
                  <Text style={styles.targetCaption}>Calories {formatNumber(totals.calories, { maximumFractionDigits: 0 })} of {formatNumber(nutritionTargets.calories, { maximumFractionDigits: 0 })} kcal</Text>
                  <View style={styles.macroProgress}>
                    <View style={styles.macroProgressItem}><ProgressBar value={totals.protein_g} target={nutritionTargets.protein_g} accessibilityLabel="Planned protein against target" /><Text style={styles.macroProgressLabel}>Protein · {formatNumber(totals.protein_g)} / {formatNumber(nutritionTargets.protein_g)}g</Text></View>
                    <View style={styles.macroProgressItem}><ProgressBar value={totals.carbohydrates_g} target={nutritionTargets.carbohydrates_g} accessibilityLabel="Planned carbohydrates against target" /><Text style={styles.macroProgressLabel}>Carbs · {formatNumber(totals.carbohydrates_g)} / {formatNumber(nutritionTargets.carbohydrates_g)}g</Text></View>
                    <View style={styles.macroProgressItem}><ProgressBar value={totals.fat_g} target={nutritionTargets.fat_g} accessibilityLabel="Planned fat against target" /><Text style={styles.macroProgressLabel}>Fat · {formatNumber(totals.fat_g)} / {formatNumber(nutritionTargets.fat_g)}g</Text></View>
                  </View>
                </>
              ) : null}
              <View style={styles.totalsGrid}>
                <View style={styles.totalsItem}>
                  <Text style={styles.totalsValue}>{formatNumber(totals.calories, { maximumFractionDigits: 0 })}</Text>
                  <Text style={styles.totalsLabel}>Calories{nutritionTargets ? ` / ${formatNumber(nutritionTargets.calories, { maximumFractionDigits: 0 })} target` : ""}</Text>
                </View>
                <View style={styles.totalsItem}>
                  <Text style={styles.totalsValue}>{formatNumber(totals.protein_g)}g</Text>
                  <Text style={styles.totalsLabel}>Protein{nutritionTargets ? ` / ${formatNumber(nutritionTargets.protein_g)}g target` : ""}</Text>
                </View>
                <View style={styles.totalsItem}>
                  <Text style={styles.totalsValue}>{formatNumber(totals.carbohydrates_g)}g</Text>
                  <Text style={styles.totalsLabel}>Carbs{nutritionTargets ? ` / ${formatNumber(nutritionTargets.carbohydrates_g)}g target` : ""}</Text>
                </View>
                <View style={styles.totalsItem}>
                  <Text style={styles.totalsValue}>{formatNumber(totals.fat_g)}g</Text>
                  <Text style={styles.totalsLabel}>Fat{nutritionTargets ? ` / ${formatNumber(nutritionTargets.fat_g)}g target` : ""}</Text>
                </View>
                <View style={styles.totalsItem}>
                  <Text style={styles.totalsValue}>{formatNumber(totals.fiber_g)}g</Text>
                  <Text style={styles.totalsLabel}>Fiber</Text>
                </View>
              </View>
            </View>
          )}
        </ScrollView>
      ) : null}

      <Modal
        visible={pendingFood !== null}
        transparent
        animationType="fade"
        onRequestClose={handleCancelAdd}
      >
        <PlanQuantityForm>
          <Text style={styles.modalTitle}>Add to {pendingMealTypeLabel}</Text>
          {pendingFood && (
            <Text style={styles.modalFoodName}>{pendingFood.name}</Text>
          )}
          {pendingFood ? <MealPlanQuantityInput servingUnit={pendingFood.serving_unit} servingSize={pendingFood.serving_size} mode={addQuantityMode} servingsValue={servingsInput} foodQuantityValue={foodQuantityInput} onModeChange={changeAddQuantityMode} onServingsChange={setServingsInput} onFoodQuantityChange={setFoodQuantityInput} /> : null}
          <Text style={styles.modalLabel}>Meal</Text>
          <View style={styles.modalMealChoices}>
            {MEAL_SECTIONS.map((section) => (
              <TouchableOpacity
                key={section.category}
                onPress={() => setPendingMealType(section.category)}
                style={[styles.modalMealChoice, pendingMealType === section.category && styles.modalMealChoiceSelected]}
              >
                <Text style={[styles.modalMealChoiceText, pendingMealType === section.category && styles.modalMealChoiceTextSelected]}>
                  {section.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {addError && <Text style={styles.modalError}>{addError}</Text>}
          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.modalCancelButton} onPress={handleCancelAdd}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalConfirmButton, isAdding && styles.modalButtonDisabled]}
              onPress={handleConfirmAdd}
              disabled={isAdding}
            >
              <Text style={styles.modalConfirmText}>
                {isAdding ? "Adding…" : "Add"}
              </Text>
            </TouchableOpacity>
          </View>
        </PlanQuantityForm>
      </Modal>

      <Modal visible={actionItem !== null} transparent animationType="fade" onRequestClose={() => setActionItem(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{actionItem?.food_name}</Text>
            <TouchableOpacity style={styles.actionMenuButton} onPress={() => actionItem && handleEditItemPressed(actionItem)} accessibilityRole="button" accessibilityLabel={`Edit ${actionItem?.food_name}`}><Text style={styles.actionMenuText}>Edit</Text></TouchableOpacity>
            <TouchableOpacity style={styles.actionMenuDanger} onPress={() => actionItem && handleRemoveItemPressed(actionItem)} accessibilityRole="button" accessibilityLabel={`Remove ${actionItem?.food_name}`}><Text style={styles.actionMenuDangerText}>Remove</Text></TouchableOpacity>
            <TouchableOpacity style={styles.modalCancelButton} onPress={() => setActionItem(null)} accessibilityRole="button"><Text style={styles.modalCancelText}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={editingItem !== null}
        transparent
        animationType="fade"
        onRequestClose={handleCancelEdit}
      >
        <PlanQuantityForm>
          <Text style={styles.modalTitle}>Edit Meal</Text>
          {editingItem && (
            <Text style={styles.modalFoodName}>{editingItem.food_name}</Text>
          )}
          {editingItem ? <MealPlanQuantityInput servingUnit={editingItem.food_serving_unit} servingSize={editingItem.food_serving_size} mode={editQuantityMode} servingsValue={editServingsInput} foodQuantityValue={editFoodQuantityInput} onModeChange={changeEditQuantityMode} onServingsChange={setEditServingsInput} onFoodQuantityChange={setEditFoodQuantityInput} /> : null}
          <Text style={styles.modalLabel}>Meal</Text>
          <View style={styles.mealTypeRow}>
            {MEAL_SECTIONS.map((section) => {
              const selected = editMealType === section.category;
              return (
                <TouchableOpacity
                  key={section.category}
                  style={[
                    styles.mealTypeChip,
                    selected && styles.mealTypeChipSelected,
                  ]}
                  onPress={() => setEditMealType(section.category)}
                >
                  <Text
                    style={[
                      styles.mealTypeChipText,
                      selected && styles.mealTypeChipTextSelected,
                    ]}
                  >
                    {section.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {updateError && <Text style={styles.modalError}>{updateError}</Text>}
          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.modalCancelButton} onPress={handleCancelEdit}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.modalConfirmButton,
                isUpdating && styles.modalButtonDisabled,
              ]}
              onPress={handleConfirmEdit}
              disabled={isUpdating}
            >
              <Text style={styles.modalConfirmText}>
                {isUpdating ? "Saving…" : "Save"}
              </Text>
            </TouchableOpacity>
          </View>
        </PlanQuantityForm>
      </Modal>

      <Modal
        visible={removingItem !== null}
        transparent
        animationType="fade"
        onRequestClose={handleCancelRemove}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Remove Meal</Text>
            {removingItem && (
              <Text style={styles.modalFoodName}>
                {removingItem.food_name} — are you sure you want to remove it from
                this day's plan?
              </Text>
            )}
            {removeError && <Text style={styles.modalError}>{removeError}</Text>}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={handleCancelRemove}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalConfirmButton,
                  styles.modalDangerButton,
                  isRemoving && styles.modalButtonDisabled,
                ]}
                onPress={handleConfirmRemove}
                disabled={isRemoving}
              >
                <Text style={styles.modalConfirmText}>
                  {isRemoving ? "Removing…" : "Remove"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={calendarOpen} transparent animationType="fade" onRequestClose={() => setCalendarOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.calendarCard}>
            <View style={styles.calendarHeader}>
              <TouchableOpacity style={styles.weekArrow} onPress={() => shiftCalendarMonth(-1)} accessibilityRole="button" accessibilityLabel="Previous month"><AppIcon name="back" color={colors.accent} size={18} /></TouchableOpacity>
              <Text style={styles.calendarTitle}>{formatPlanDate(`${calendarMonth}-01`, { month: "long", year: "numeric" })}</Text>
              <TouchableOpacity style={styles.weekArrow} onPress={() => shiftCalendarMonth(1)} accessibilityRole="button" accessibilityLabel="Next month"><View style={styles.nextArrow}><AppIcon name="back" color={colors.accent} size={18} /></View></TouchableOpacity>
            </View>
            <View style={styles.calendarGrid}>
              {["M", "T", "W", "T", "F", "S", "S"].map((day, index) => <Text key={`${day}-${index}`} style={styles.calendarWeekday}>{day}</Text>)}
              {getPlanMonth(`${calendarMonth}-01`).map((date) => {
                const selected = date === selectedDate;
                const today = date === getTodayDateString();
                const inMonth = date.slice(0, 7) === calendarMonth;
                return <TouchableOpacity key={date} style={[styles.calendarDay, selected && styles.weekDaySelected, today && !selected && styles.weekDayToday]} onPress={() => selectCalendarDate(date)} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={formatPlanDate(date, { weekday: "long", month: "long", day: "numeric" })}><Text style={[styles.calendarDayText, !inMonth && styles.calendarDayOutside, selected && styles.weekDayNumberSelected]}>{Number(date.slice(-2))}</Text></TouchableOpacity>;
              })}
            </View>
            <TouchableOpacity style={styles.calendarTodayButton} onPress={() => selectCalendarDate(getTodayDateString())} accessibilityRole="button"><Text style={styles.calendarTodayText}>Go to today</Text></TouchableOpacity>
            <TouchableOpacity style={styles.calendarCancel} onPress={() => setCalendarOpen(false)} accessibilityRole="button"><Text style={styles.modalCancelText}>Close</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.screen, paddingTop: spacing.md },
  headerText: { flex: 1, gap: spacing.xxs },
  headerSubtitle: { ...typography.secondary },
  backButton: { width: sizes.touchTarget, height: sizes.touchTarget, borderRadius: radii.pill, alignItems: "center", justifyContent: "center", backgroundColor: colors.accentTint },
  backButtonText: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: "700" },
  title: { ...typography.pageTitle },
  dateNav: { minHeight: 68, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginHorizontal: spacing.screen, marginTop: spacing.sm, marginBottom: spacing.sm, paddingHorizontal: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.card },
  dateCenter: { alignItems: "center", gap: 2 },
  dateCaption: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, color: colors.accent, fontWeight: "700", letterSpacing: 0.7 },
  dateNavButton: { width: sizes.touchTarget, height: sizes.touchTarget, borderRadius: radii.pill, backgroundColor: colors.accentTint, justifyContent: "center", alignItems: "center" },
  nextArrow: { transform: [{ rotate: "180deg" }] },
  dateNavButtonDisabled: { opacity: 0.55 },
  dateNavButtonText: { fontFamily: fontFamilies.bold, fontSize: 22, color: colors.accent },
  dateLabel: { ...typography.secondary, color: colors.textPrimary, fontWeight: "700", textAlign: "center" },
  weekCard: { marginHorizontal: spacing.screen, marginBottom: spacing.sm, padding: spacing.sm, borderRadius: radii.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: spacing.xs },
  weekHeader: { minHeight: 36, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  weekCaption: { ...typography.caption, color: colors.textSecondary, fontWeight: "700" },
  weekActions: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  weekArrow: { width: 38, height: 38, borderRadius: radii.pill, backgroundColor: colors.accentTint, alignItems: "center", justifyContent: "center" },
  weekDays: { flexDirection: "row", justifyContent: "space-between", gap: 2 },
  weekDay: { flex: 1, minHeight: 58, alignItems: "center", justifyContent: "center", borderRadius: radii.control, gap: 3 },
  weekDaySelected: { backgroundColor: colors.accent },
  weekDayToday: { borderWidth: 1, borderColor: colors.accent },
  weekDayName: { ...typography.caption, color: colors.textSecondary },
  weekDayNameSelected: { color: colors.inverseText },
  weekDayNumber: { ...typography.secondary, color: colors.textPrimary, fontWeight: "700" },
  weekDayNumberSelected: { color: colors.inverseText },
  calendarCard: { width: "100%", maxWidth: 400, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.card, padding: spacing.md, gap: spacing.sm },
  calendarHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  calendarTitle: { ...typography.cardTitle, color: colors.textPrimary },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  calendarWeekday: { width: "14.2857%", textAlign: "center", ...typography.caption, color: colors.textSecondary, paddingVertical: spacing.xs },
  calendarDay: { width: "14.2857%", height: 42, alignItems: "center", justifyContent: "center", borderRadius: radii.pill },
  calendarDayText: { ...typography.secondary, color: colors.textPrimary },
  calendarDayOutside: { color: colors.textMuted },
  calendarTodayButton: { alignSelf: "center", padding: spacing.sm },
  calendarTodayText: { ...typography.secondary, color: colors.accent, fontWeight: "700" },
  calendarCancel: { alignSelf: "flex-end", paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  scrollView: { flex: 1 },
  planContent: { paddingHorizontal: spacing.screen, paddingTop: spacing.xs, paddingBottom: spacing.xl, gap: spacing.md },
  centered: { flex: 1, justifyContent: "center", alignItems: "center", padding: spacing.xl },
  errorState: { marginHorizontal: spacing.screen, marginTop: spacing.md },
  emptyPlanNotice: { alignItems: "center", paddingHorizontal: spacing.lg, paddingVertical: spacing.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.card },
  loadingText: { ...typography.secondary, marginTop: spacing.sm },
  errorText: { ...typography.secondary, color: colors.error, textAlign: "center", marginBottom: spacing.md },
  retryButton: { backgroundColor: colors.accent, minHeight: sizes.secondaryButtonHeight, paddingHorizontal: spacing.lg, borderRadius: radii.control, justifyContent: "center" },
  retryButtonText: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: "700" },
  emptyText: { ...typography.cardTitle, textAlign: "center", marginBottom: spacing.xs },
  emptySubtext: { ...typography.secondary, textAlign: "center" },
  section: { backgroundColor: colors.surface, borderRadius: radii.card, padding: spacing.md, marginBottom: spacing.xs, borderWidth: 1, borderColor: colors.border },
  sectionTitle: { ...typography.cardTitle },
  sectionHeader: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, marginBottom: spacing.xs },
  sectionHeading: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
  itemCount: { ...typography.caption, color: colors.textSecondary },
  addButton: { minHeight: sizes.touchTarget, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.accentTint, borderWidth: 1, borderColor: colors.accent },
  addButtonText: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "700" },
  itemRow: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider },
  itemRowContent: { flex: 1, paddingRight: spacing.xs, gap: spacing.xxs },
  itemName: { ...typography.body, fontWeight: "700" },
  itemServings: { ...typography.caption, color: colors.textSecondary },
  itemCalories: { ...typography.secondary, color: colors.accent, fontFamily: fontFamilies.bold, fontWeight: "700", fontVariant: ["tabular-nums"] },
  moreButton: { width: sizes.touchTarget, height: sizes.touchTarget, justifyContent: "center", alignItems: "center", borderRadius: radii.pill, backgroundColor: colors.disabledSurface },
  moreButtonText: { color: colors.textSecondary, fontFamily: fontFamilies.bold, fontSize: 16, letterSpacing: 1 },
  mealNutrition: { borderTopWidth: 1, borderTopColor: colors.divider, marginTop: spacing.xs, paddingTop: spacing.sm, gap: spacing.xs },
  mealNutritionTitle: { ...typography.caption, color: colors.textSecondary, fontWeight: "700" },
  mealNutritionMetrics: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  mealNutritionMetric: { ...typography.caption, color: colors.textPrimary, fontWeight: "600", fontVariant: ["tabular-nums"] },
  macroProgress: { gap: spacing.xs },
  macroProgressItem: { gap: 2 },
  macroProgressLabel: { ...typography.caption, color: colors.textSecondary },
  totalsCard: { backgroundColor: colors.surface, borderRadius: radii.card, padding: spacing.md, borderWidth: 1, borderColor: colors.accent, gap: spacing.sm },
  totalsTitle: { ...typography.cardTitle },
  totalsSubtext: { ...typography.caption },
  targetCaption: { ...typography.caption, textAlign: "center" },
  totalsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.md },
  totalsItem: { alignItems: "flex-start", minWidth: "28%", flexGrow: 1, gap: 2 },
  totalsValue: { ...typography.macroValue, color: colors.accent },
  totalsLabel: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, color: colors.textSecondary },
  modalOverlay: { flex: 1, backgroundColor: "rgba(23,25,26,0.48)", justifyContent: "center", alignItems: "center", padding: spacing.lg },
  modalCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.card, padding: spacing.lg, width: "100%", maxWidth: 400, maxHeight: "92%", gap: spacing.sm },
  quantityAvoider: { flex: 1 },
  quantityScroll: { flexGrow: 0, flexShrink: 1 },
  quantityContent: { gap: spacing.sm },
  modalTitle: { ...typography.sectionTitle, marginBottom: spacing.xxs },
  modalFoodName: { ...typography.body, color: colors.textSecondary, marginBottom: spacing.xs },
  modalLabel: { ...typography.secondary, color: colors.textPrimary, fontWeight: "700", marginBottom: spacing.xxs },
  modalInput: { minHeight: sizes.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, paddingHorizontal: spacing.md, fontFamily: fontFamilies.bold, fontSize: sizes.body, color: colors.textPrimary, marginBottom: spacing.xs, backgroundColor: colors.surface },
  modalMealChoices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginBottom: spacing.xs },
  modalMealChoice: { minHeight: sizes.touchTarget, justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, paddingHorizontal: spacing.md, backgroundColor: colors.surface },
  modalMealChoiceSelected: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  modalMealChoiceText: { color: colors.textSecondary, fontFamily: fontFamilies.medium, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "600" },
  modalMealChoiceTextSelected: { color: colors.accent, fontWeight: "700" },
  modalError: { color: colors.error, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, marginBottom: spacing.sm },
  mealTypeRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginBottom: spacing.xs },
  mealTypeChip: { minHeight: sizes.touchTarget, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  mealTypeChipSelected: { backgroundColor: colors.accentTint, borderColor: colors.accent },
  mealTypeChipText: { fontFamily: fontFamilies.medium, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, color: colors.textSecondary, fontWeight: "600" },
  mealTypeChipTextSelected: { color: colors.accent, fontWeight: "700" },
  modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm, marginTop: spacing.xs },
  actionMenuButton: { minHeight: sizes.touchTarget, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radii.control, backgroundColor: colors.accentTint },
  actionMenuText: { ...typography.body, color: colors.accent, fontWeight: "700" },
  actionMenuDanger: { minHeight: sizes.touchTarget, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radii.control, backgroundColor: colors.errorTint },
  actionMenuDangerText: { ...typography.body, color: colors.error, fontWeight: "700" },
  modalCancelButton: { minHeight: sizes.secondaryButtonHeight, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radii.control, backgroundColor: colors.disabledSurface },
  modalCancelText: { color: colors.textPrimary, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "700" },
  modalConfirmButton: { minHeight: sizes.secondaryButtonHeight, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: radii.control, backgroundColor: colors.textPrimary },
  modalDangerButton: { backgroundColor: colors.error },
  modalConfirmText: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "700" },
  modalButtonDisabled: { opacity: 0.65 },
});
