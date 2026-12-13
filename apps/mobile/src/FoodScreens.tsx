import React, { useState, useEffect } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  TextInput,
  FlatList,
  Alert,
} from "react-native";
import { foodClient, Food, FoodCategory } from "./foodClient";
import { MealPlanCategory } from "./mealPlanClient";
import { isValidServings } from "./mealPlanAddItem";
import {
  parsePositiveQuantity,
  formatFoodQuantity,
  quantityToServings,
  servingsToFoodQuantity,
  supportsFoodUnitQuantity,
} from "./servingQuantity";
import {fontFamilies,  colors, radii, sizes, spacing, typography } from "./theme";
import { formatNutritionNumber } from "./formatNutritionNumber";

interface FoodSearchScreenProps {
  onFoodSelected: (food: Food) => void;
  onCancel: () => void;
  title?: string;
}

export const FoodSearchScreen: React.FC<FoodSearchScreenProps> = ({
  onFoodSelected,
  onCancel,
  title = "Search Foods",
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<number | undefined>(undefined);
  const [categories, setCategories] = useState<FoodCategory[]>([]);
  const [foods, setFoods] = useState<Food[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingCategories, setIsLoadingCategories] = useState(true);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadCategories();
  }, []);

  useEffect(() => {
    setOffset(0);
    setFoods([]);
    if (searchQuery.length > 0 || selectedCategory !== undefined) {
      searchFoods(0);
    }
  }, [searchQuery, selectedCategory]);

  const loadCategories = async () => {
    try {
      setIsLoadingCategories(true);
      setError(null);
      const cats = await foodClient.getCategories();
      setCategories(cats);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load categories";
      setError(message);
      Alert.alert("Error", message);
    } finally {
      setIsLoadingCategories(false);
    }
  };

  const searchFoods = async (newOffset: number) => {
    try {
      setError(null);
      setIsLoading(true);
      const result = await foodClient.searchFoods(searchQuery, selectedCategory, 50, newOffset);
      if (newOffset === 0) {
        setFoods(result.foods);
      } else {
        setFoods([...foods, ...result.foods]);
      }
      setOffset(newOffset);
      setHasMore(result.pagination.hasMore);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Search failed";
      setError(message);
      Alert.alert("Error", message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadMore = () => {
    if (!isLoading && hasMore) {
      searchFoods(offset + 50);
    }
  };

  const renderFoodItem = ({ item }: { item: Food }) => (
    <TouchableOpacity
      style={styles.foodItem}
      onPress={() => onFoodSelected(item)}
    >
      <View style={styles.foodItemContent}>
        <Text style={styles.foodName}>{item.name}</Text>
        <Text style={styles.foodServing}>
          {item.serving_size} {item.serving_unit}
        </Text>
        <Text style={styles.foodCalories}>{formatNutritionNumber(item.calories_per_serving, { maximumFractionDigits: 0 })} kcal</Text>
      </View>
      <Text style={styles.arrow}>›</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <TouchableOpacity onPress={onCancel}>
          <Text style={styles.cancelButton}>Cancel</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.searchBox}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search food by name..."
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholderTextColor="#999"
        />
      </View>

      {isLoadingCategories ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : (
        <>
          <ScrollView style={styles.categoriesScroll} horizontal showsHorizontalScrollIndicator={false}>
            <TouchableOpacity
              style={[styles.categoryButton, selectedCategory === undefined && styles.categoryButtonActive]}
              onPress={() => setSelectedCategory(undefined)}
            >
              <Text
                style={[styles.categoryButtonText, selectedCategory === undefined && styles.categoryButtonTextActive]}
              >
                All
              </Text>
            </TouchableOpacity>
            {categories.map((cat) => (
              <TouchableOpacity
                key={cat.id}
                style={[styles.categoryButton, selectedCategory === cat.id && styles.categoryButtonActive]}
                onPress={() => setSelectedCategory(cat.id)}
              >
                <Text
                  style={[
                    styles.categoryButtonText,
                    selectedCategory === cat.id && styles.categoryButtonTextActive,
                  ]}
                >
                  {cat.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {error && (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          {foods.length === 0 && !isLoading && !error && (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                {searchQuery || selectedCategory ? "No foods found" : "Search or select a category"}
              </Text>
            </View>
          )}

          <FlatList
            data={foods}
            renderItem={renderFoodItem}
            keyExtractor={(item) => item.id.toString()}
            style={styles.foodList}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.5}
            ListFooterComponent={
              isLoading && foods.length > 0 ? <ActivityIndicator size="small" color={colors.accent} style={styles.footerLoader} /> : null
            }
          />
        </>
      )}
    </View>
  );
};

interface FoodDetailScreenProps {
  food: Food;
  onBack: () => void;
  onAddToMealPlan: (food: Food, servings: number, mealType: MealPlanCategory) => void;
}

export const FoodDetailScreen: React.FC<FoodDetailScreenProps> = ({ food, onBack, onAddToMealPlan }) => {
  const formatNumber = (num: number, maximumFractionDigits: 0 | 2 = 0) =>
    formatNutritionNumber(num, { maximumFractionDigits });
  const [servings, setServings] = useState("1");
  const [quantityMode, setQuantityMode] = useState<"servings" | "food-unit">("servings");
  const [foodQuantity, setFoodQuantity] = useState(String(food.serving_size));
  const [mealType, setMealType] = useState<MealPlanCategory>("breakfast");
  const canUseFoodUnit = supportsFoodUnitQuantity(food);
  const selectedServings = quantityMode === "servings"
    ? Number(servings)
    : (() => {
        const amount = parsePositiveQuantity(foodQuantity);
        return amount === null ? null : quantityToServings(amount, food.serving_size);
      })();
  const changeQuantityMode = (mode: "servings" | "food-unit") => {
    if (mode === "food-unit") {
      const currentServings = Number(servings);
      if (!isValidServings(currentServings)) return;
      const amount = servingsToFoodQuantity(currentServings, food.serving_size);
      if (amount === null) return;
      setFoodQuantity(String(amount));
    } else {
      const amount = parsePositiveQuantity(foodQuantity);
      const amountInServings = amount === null ? null : quantityToServings(amount, food.serving_size);
      if (amountInServings === null || !isValidServings(amountInServings)) return;
      setServings(String(amountInServings));
    }
    setQuantityMode(mode);
  };
  const categories: Array<{ value: MealPlanCategory; label: string }> = [
    { value: "breakfast", label: "Breakfast" },
    { value: "lunch", label: "Lunch" },
    { value: "dinner", label: "Dinner" },
    { value: "snack", label: "Snack" },
  ];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
      <View style={styles.detailHeader}>
        <TouchableOpacity onPress={onBack}>
          <Text style={styles.backButton}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle}>{food.name}</Text>
      </View>

      <View style={styles.detailCard}>
        <Text style={styles.cardTitle}>Serving Information</Text>
        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Serving Size:</Text>
          <Text style={styles.detailValue}>
            {formatFoodQuantity(food.serving_size)} {food.serving_unit}
          </Text>
        </View>
        <Text style={styles.detailLabel}>One serving is {formatFoodQuantity(food.serving_size)} {food.serving_unit}.</Text>
      </View>

      <View style={styles.detailCard}>
        <Text style={styles.cardTitle}>Nutrition per Serving</Text>
        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Calories:</Text>
          <Text style={styles.detailValueHighlight}>{formatNutritionNumber(food.calories_per_serving, { maximumFractionDigits: 0 })} kcal</Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Protein:</Text>
          <Text style={styles.detailValue}>{formatNumber(food.protein_g)} g</Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Carbohydrates:</Text>
          <Text style={styles.detailValue}>{formatNumber(food.carbohydrates_g)} g</Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Fat:</Text>
          <Text style={styles.detailValue}>{formatNumber(food.fat_g)} g</Text>
        </View>
        {food.fiber_g !== null && (
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Fiber:</Text>
            <Text style={styles.detailValue}>{formatNumber(food.fiber_g)} g</Text>
          </View>
        )}
      </View>

      <View style={styles.macroGridDetail}>
        <View style={styles.macroBoxDetail}>
          <Text style={styles.macroValueDetail}>{formatNumber(food.protein_g)}g</Text>
          <Text style={styles.macroLabelDetail}>Protein</Text>
          <Text style={styles.macroCalorieDetail}>4 kcal/g</Text>
        </View>
        <View style={styles.macroBoxDetail}>
          <Text style={styles.macroValueDetail}>{formatNumber(food.carbohydrates_g)}g</Text>
          <Text style={styles.macroLabelDetail}>Carbs</Text>
          <Text style={styles.macroCalorieDetail}>4 kcal/g</Text>
        </View>
        <View style={styles.macroBoxDetail}>
          <Text style={styles.macroValueDetail}>{formatNumber(food.fat_g)}g</Text>
          <Text style={styles.macroLabelDetail}>Fat</Text>
          <Text style={styles.macroCalorieDetail}>9 kcal/g</Text>
        </View>
      </View>

      <View style={styles.detailCard}>
        <Text style={styles.cardTitle}>Add to Meal Plan</Text>
        {canUseFoodUnit && (
          <View style={styles.detailMealChoices}>
            <TouchableOpacity style={[styles.detailMealChoice, quantityMode === "servings" && styles.detailMealChoiceSelected]} onPress={() => changeQuantityMode("servings")}>
              <Text style={[styles.detailMealChoiceText, quantityMode === "servings" && styles.detailMealChoiceTextSelected]}>Servings</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.detailMealChoice, quantityMode === "food-unit" && styles.detailMealChoiceSelected]} onPress={() => changeQuantityMode("food-unit")}>
              <Text style={[styles.detailMealChoiceText, quantityMode === "food-unit" && styles.detailMealChoiceTextSelected]}>{food.serving_unit}</Text>
            </TouchableOpacity>
          </View>
        )}
        <Text style={styles.detailLabel}>{quantityMode === "servings" ? "Servings" : `Quantity (${food.serving_unit})`}</Text>
        <TextInput
          style={styles.detailAddInput}
          value={quantityMode === "servings" ? servings : foodQuantity}
          onChangeText={quantityMode === "servings" ? setServings : setFoodQuantity}
          keyboardType="decimal-pad"
          accessibilityLabel={quantityMode === "servings" ? "Servings" : `Quantity in ${food.serving_unit}`}
        />
        {quantityMode === "food-unit" && selectedServings !== null && (
          <Text style={styles.detailLabel}>Equivalent to {formatNumber(selectedServings, 2)} servings</Text>
        )}
        {selectedServings !== null && Number.isFinite(selectedServings) && selectedServings > 0 && (
          <Text style={styles.detailLabel}>
            Estimated for this quantity: {formatNumber(food.calories_per_serving * selectedServings, 0)} kcal ·
            {formatNumber(food.protein_g * selectedServings)}g protein ·
            {formatNumber(food.carbohydrates_g * selectedServings)}g carbs ·
            {formatNumber(food.fat_g * selectedServings)}g fat
            {food.fiber_g === null ? "" : ` · ${formatNumber(food.fiber_g * selectedServings)}g fiber`}
          </Text>
        )}
        <Text style={styles.detailLabel}>Meal</Text>
        <View style={styles.detailMealChoices}>
          {categories.map((category) => (
            <TouchableOpacity
              key={category.value}
              onPress={() => setMealType(category.value)}
              style={[styles.detailMealChoice, mealType === category.value && styles.detailMealChoiceSelected]}
            >
              <Text style={[styles.detailMealChoiceText, mealType === category.value && styles.detailMealChoiceTextSelected]}>
                {category.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity
          style={styles.detailAddButton}
          onPress={() => {
            if (selectedServings !== null && Number.isFinite(selectedServings) && selectedServings > 0) {
              onAddToMealPlan(food, selectedServings, mealType);
            } else Alert.alert("Invalid quantity", "Enter a positive quantity supported by this food's serving size.");
          }}
        >
          <Text style={styles.detailAddButtonText}>Continue to Add</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.spacer} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, paddingHorizontal: spacing.screen, paddingVertical: spacing.sm },
  title: { ...typography.pageTitle, flex: 1 },
  cancelButton: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, fontWeight: "700" },
  searchBox: { paddingHorizontal: spacing.screen, paddingVertical: spacing.sm },
  searchInput: { minHeight: sizes.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, paddingHorizontal: spacing.md, backgroundColor: colors.surface, fontFamily: fontFamilies.bold, fontSize: sizes.body, color: colors.textPrimary },
  categoriesScroll: { maxHeight: 58, paddingHorizontal: spacing.screen, paddingVertical: spacing.xs, flexGrow: 0 },
  categoryButton: { minHeight: 40, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginRight: spacing.xs },
  categoryButtonActive: { backgroundColor: colors.accentTint, borderColor: colors.accent },
  categoryButtonText: { fontFamily: fontFamilies.medium, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, color: colors.textSecondary, fontWeight: "500" },
  categoryButtonTextActive: { color: colors.accent, fontWeight: "700" },
  loadingContainer: { flex: 1, justifyContent: "center", alignItems: "center", gap: spacing.sm },
  emptyContainer: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: spacing.xl },
  emptyText: { ...typography.secondary, textAlign: "center" },
  errorContainer: { backgroundColor: colors.errorTint, padding: spacing.md, marginHorizontal: spacing.screen, marginVertical: spacing.xs, borderRadius: radii.control, borderWidth: 1, borderColor: colors.error },
  errorText: { color: colors.error, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine },
  foodList: { flex: 1, paddingHorizontal: spacing.screen, paddingTop: spacing.xs },
  foodItem: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 80, paddingVertical: spacing.md, paddingHorizontal: spacing.md, marginVertical: spacing.xs, backgroundColor: colors.surface, borderRadius: radii.control, borderWidth: 1, borderColor: colors.border },
  foodItemContent: { flex: 1, gap: spacing.xxs },
  foodName: { ...typography.cardTitle, fontFamily: fontFamilies.bold, fontSize: 16, lineHeight: 22 },
  foodServing: { ...typography.caption },
  foodCalories: { fontFamily: fontFamilies.bold, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "700", color: colors.accent, fontVariant: ["tabular-nums"] },
  arrow: { fontFamily: fontFamilies.bold, fontSize: 26, lineHeight: 30, color: colors.textSecondary, marginLeft: spacing.sm },
  footerLoader: { marginVertical: spacing.md },
  detailContent: { paddingHorizontal: spacing.screen, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  detailHeader: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  backButton: { fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, color: colors.accent, fontWeight: "700", paddingVertical: spacing.sm },
  detailTitle: { flex: 1, ...typography.pageTitle, fontFamily: fontFamilies.bold, fontSize: 26, lineHeight: 32 },
  detailCard: { backgroundColor: colors.surface, borderRadius: radii.card, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  cardTitle: { ...typography.cardTitle },
  detailRow: { minHeight: 42, flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  detailLabel: { ...typography.secondary },
  detailAddInput: { minHeight: sizes.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, backgroundColor: colors.surface, paddingHorizontal: spacing.md, fontFamily: fontFamilies.bold, fontSize: sizes.body, color: colors.textPrimary },
  detailMealChoices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.xs },
  detailMealChoice: { minHeight: 44, justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, paddingHorizontal: spacing.md, backgroundColor: colors.surface },
  detailMealChoiceSelected: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  detailMealChoiceText: { color: colors.textSecondary, fontFamily: fontFamilies.medium, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "600" },
  detailMealChoiceTextSelected: { color: colors.accent, fontWeight: "700" },
  detailAddButton: { minHeight: sizes.buttonHeight, backgroundColor: colors.textPrimary, borderRadius: radii.control, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  detailAddButtonText: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, fontWeight: "700" },
  detailValue: { ...typography.body, fontWeight: "600" },
  detailValueHighlight: { ...typography.macroValue, color: colors.accent },
  macroGridDetail: { flexDirection: "row", justifyContent: "space-between", gap: spacing.xs },
  macroBoxDetail: { flex: 1, minHeight: 90, backgroundColor: colors.surface, borderRadius: radii.control, padding: spacing.sm, alignItems: "center", justifyContent: "center", gap: spacing.xxs, borderWidth: 1, borderColor: colors.border },
  macroValueDetail: { ...typography.macroValue, color: colors.accent },
  macroLabelDetail: { ...typography.caption, color: colors.textPrimary, fontWeight: "700" },
  macroCalorieDetail: { fontFamily: fontFamilies.regular, fontSize: 11, lineHeight: 14, color: colors.textSecondary },
  spacer: { height: spacing.md },
});
