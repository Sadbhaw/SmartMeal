import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import {
  recommendationClient,
  RecommendationsResponse,
} from "./recommendationClient";
import { getTodayDateString, addDays, isNextDateDisabled, getNextNavDate } from "./MealScreens";
import { RecommendationAddItem } from "./mealPlanAddItem";
import { formatNutritionNumber as formatNumber } from "./formatNutritionNumber";
import { formatFoodQuantity } from "./servingQuantity";
import { fontFamilies } from "./theme";
import { ApiRequestError } from "./authenticatedRequest";

interface RecommendationScreenProps {
  onBack: () => void;
  onOpenProfile?: () => void;
  onAddToMealPlan?: (item: RecommendationAddItem) => void;
}

export const RecommendationScreen: React.FC<RecommendationScreenProps> = ({
  onBack,
  onOpenProfile,
  onAddToMealPlan,
}) => {
  const [selectedDate, setSelectedDate] = useState(getTodayDateString());
  const [data, setData] = useState<RecommendationsResponse["data"] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const requestIdRef = useRef(0);

  const loadRecommendations = useCallback(
    async (date: string) => {
      const requestId = ++requestIdRef.current;
      setIsLoading(true);
      setError(null);
      setErrorCode(undefined);
      try {
        const result = await recommendationClient.getRecommendations(date);
        if (requestId !== requestIdRef.current) return;
        setData(result.data);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        const message = err instanceof Error ? err.message : "Failed to load recommendations";
        setError(message);
        setErrorCode(err instanceof ApiRequestError ? err.code : undefined);
        setData(null);
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    loadRecommendations(selectedDate);
  }, [selectedDate, loadRecommendations]);

  const handlePrevDate = () => {
    const prev = addDays(selectedDate, -1);
    setSelectedDate(prev);
  };

  const handleNextDate = () => {
    const next = getNextNavDate(selectedDate);
    if (next) setSelectedDate(next);
  };

  const handleRetry = () => {
    loadRecommendations(selectedDate);
  };

  const renderRemainingCard = () => {
    if (!data) return null;
    const { remaining } = data;
    return (
      <View style={styles.remainingCard}>
        <Text style={styles.remainingTitle}>Remaining Nutrition</Text>
        <View style={styles.remainingGrid}>
          <View style={styles.remainingItem}>
            <Text style={styles.remainingValue}>{formatNumber(remaining.calories, { maximumFractionDigits: 0 })}</Text>
            <Text style={styles.remainingLabel}>Calories</Text>
          </View>
          <View style={styles.remainingItem}>
            <Text style={styles.remainingValue}>{formatNumber(remaining.protein_g)}g</Text>
            <Text style={styles.remainingLabel}>Protein</Text>
          </View>
          <View style={styles.remainingItem}>
            <Text style={styles.remainingValue}>{formatNumber(remaining.carbohydrates_g)}g</Text>
            <Text style={styles.remainingLabel}>Carbs</Text>
          </View>
          <View style={styles.remainingItem}>
            <Text style={styles.remainingValue}>{formatNumber(remaining.fat_g)}g</Text>
            <Text style={styles.remainingLabel}>Fat</Text>
          </View>
        </View>
      </View>
    );
  };

  const renderRecommendationCard = (rec: RecommendationsResponse["data"]["recommendations"][number]) => (
    <View key={rec.food.id} style={styles.recCard}>
      <View style={styles.recHeader}>
        <Text style={styles.recName}>{rec.food.name}</Text>
        {rec.in_inventory && (
          <View style={styles.inventoryBadge}>
            <Text style={styles.inventoryBadgeText}>In Inventory</Text>
          </View>
        )}
      </View>
      <Text style={styles.recQuantity}>
        {formatFoodQuantity(rec.suggested_quantity)} {rec.quantity_unit} ({formatNumber(rec.suggested_servings, { maximumFractionDigits: 2 })} serving{rec.suggested_servings !== 1 ? "s" : ""})
      </Text>
      <View style={styles.nutritionRow}>
        <Text style={styles.nutritionItem}>{formatNumber(rec.nutrition.calories, { maximumFractionDigits: 0 })} kcal</Text>
        <Text style={styles.nutritionItem}>{formatNumber(rec.nutrition.protein_g)}g protein</Text>
        <Text style={styles.nutritionItem}>{formatNumber(rec.nutrition.carbohydrates_g)}g carbs</Text>
        <Text style={styles.nutritionItem}>{formatNumber(rec.nutrition.fat_g)}g fat</Text>
        {rec.nutrition.fiber_g !== null && (
          <Text style={styles.nutritionItem}>{formatNumber(rec.nutrition.fiber_g)}g fiber</Text>
        )}
      </View>
      <Text style={styles.rationale}>{rec.rationale}</Text>
      {onAddToMealPlan && (
        <TouchableOpacity
          style={styles.addToPlanButton}
          onPress={() =>
            onAddToMealPlan({
              foodId: rec.food.id,
              foodName: rec.food.name,
              servings: rec.suggested_servings,
              date: selectedDate,
              foodServingSize: rec.food.serving_size,
              foodServingUnit: rec.food.serving_unit,
            })
          }
        >
          <Text style={styles.addToPlanButtonText}>Add to Meal Plan</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  const renderLoading = () => (
    <View style={styles.centered}>
      <ActivityIndicator size="large" color="#16a34a" />
      <Text style={styles.loadingText}>Loading recommendations...</Text>
    </View>
  );

  const renderError = () => (
    <View style={styles.centered}>
      <Text style={styles.errorText}>{errorCode === "nutrition_setup_required" ? "Complete nutrition setup to get recommendations." : errorCode === "nutrition_target_unverified" ? "Review nutrition setup before using recommendations." : error}</Text>
      <TouchableOpacity style={styles.retryButton} onPress={errorCode === "nutrition_setup_required" || errorCode === "nutrition_target_unverified" ? onOpenProfile ?? onBack : handleRetry}>
        <Text style={styles.retryButtonText}>{errorCode === "nutrition_setup_required" || errorCode === "nutrition_target_unverified" ? "Open Profile" : "Retry"}</Text>
      </TouchableOpacity>
    </View>
  );

  const renderEmpty = () => (
    <View style={styles.centered}>
      <Text style={styles.emptyText}>No recommendations available for this date.</Text>
      <Text style={styles.emptySubtext}>
        This may mean your remaining calorie budget is too low. Try logging fewer meals or adjusting your profile targets.
      </Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backButton}>
          <Text style={styles.backButtonText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Recommendations</Text>
        <View style={styles.headerSpacer} />
      </View>

      <View style={styles.dateNav}>
        <TouchableOpacity style={styles.dateNavButton} onPress={handlePrevDate}>
          <Text style={styles.dateNavButtonText}>←</Text>
        </TouchableOpacity>
        <Text style={styles.dateLabel}>{selectedDate}</Text>
        <TouchableOpacity
          style={[styles.dateNavButton, isNextDateDisabled(selectedDate) && styles.dateNavButtonDisabled]}
          onPress={handleNextDate}
          disabled={isNextDateDisabled(selectedDate)}
        >
          <Text style={styles.dateNavButtonText}>→</Text>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        renderLoading()
      ) : error ? (
        renderError()
      ) : data && data.recommendations.length === 0 ? (
        renderEmpty()
      ) : data ? (
        <ScrollView style={styles.scrollView}>
          {renderRemainingCard()}
          <Text style={styles.sectionTitle}>
            Recommended Foods ({data.recommendations.length})
          </Text>
          {data.recommendations.map((rec) => renderRecommendationCard(rec))}
        </ScrollView>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
  },
  backButton: {
    padding: 8,
  },
  backButtonText: {
    fontFamily: fontFamilies.bold, fontSize: 16,
    color: "#16a34a",
    fontWeight: "600",
  },
  title: {
    fontFamily: fontFamilies.bold, fontSize: 20,
    fontWeight: "700",
    color: "#111827",
  },
  headerSpacer: {
    width: 40,
  },
  dateNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
    gap: 16,
  },
  dateNavButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#f3f4f6",
    justifyContent: "center",
    alignItems: "center",
  },
  dateNavButtonDisabled: {
    opacity: 0.4,
  },
  dateNavButtonText: {
    fontFamily: fontFamilies.regular, fontSize: 18,
    color: "#374151",
  },
  dateLabel: {
    fontFamily: fontFamilies.regular, fontSize: 16,
    fontWeight: "600",
    color: "#111827",
    minWidth: 100,
    textAlign: "center",
  },
  scrollView: {
    flex: 1,
    padding: 16,
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  loadingText: {
    marginTop: 12,
    fontFamily: fontFamilies.regular, fontSize: 14,
    color: "#6b7280",
  },
  errorText: {
    fontFamily: fontFamilies.regular, fontSize: 14,
    color: "#dc2626",
    textAlign: "center",
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: "#16a34a",
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButtonText: {
    color: "#ffffff",
    fontFamily: fontFamilies.regular, fontSize: 14,
    fontWeight: "600",
  },
  emptyText: {
    fontFamily: fontFamilies.regular, fontSize: 16,
    fontWeight: "600",
    color: "#374151",
    textAlign: "center",
    marginBottom: 8,
  },
  emptySubtext: {
    fontFamily: fontFamilies.regular, fontSize: 13,
    color: "#6b7280",
    textAlign: "center",
    lineHeight: 18,
  },
  remainingCard: {
    backgroundColor: "#f0fdf4",
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#bbf7d0",
  },
  remainingTitle: {
    fontFamily: fontFamilies.bold, fontSize: 14,
    fontWeight: "700",
    color: "#166534",
    marginBottom: 12,
  },
  remainingGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  remainingItem: {
    alignItems: "center",
    minWidth: 70,
  },
  remainingValue: {
    fontFamily: fontFamilies.bold, fontSize: 16,
    fontWeight: "700",
    color: "#166534",
  },
  remainingLabel: {
    fontFamily: fontFamilies.bold, fontSize: 11,
    color: "#4b5563",
    marginTop: 2,
  },
  sectionTitle: {
    fontFamily: fontFamilies.bold, fontSize: 16,
    fontWeight: "700",
    color: "#111827",
    marginBottom: 12,
  },
  recCard: {
    backgroundColor: "#ffffff",
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  recHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  recName: {
    fontFamily: fontFamilies.bold, fontSize: 16,
    fontWeight: "700",
    color: "#111827",
    flex: 1,
  },
  inventoryBadge: {
    backgroundColor: "#dcfce7",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  inventoryBadgeText: {
    fontFamily: fontFamilies.regular, fontSize: 11,
    fontWeight: "600",
    color: "#166534",
  },
  recQuantity: {
    fontFamily: fontFamilies.regular, fontSize: 13,
    color: "#4b5563",
    marginBottom: 8,
  },
  nutritionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 8,
  },
  nutritionItem: {
    fontFamily: fontFamilies.regular, fontSize: 12,
    color: "#374151",
    backgroundColor: "#f3f4f6",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  rationale: {
    fontFamily: fontFamilies.regular, fontSize: 12,
    color: "#6b7280",
    lineHeight: 16,
  },
  addToPlanButton: {
    marginTop: 12,
    backgroundColor: "#16a34a",
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: "center",
  },
  addToPlanButtonText: {
    color: "#ffffff",
    fontFamily: fontFamilies.regular, fontSize: 14,
    fontWeight: "600",
  },
});
