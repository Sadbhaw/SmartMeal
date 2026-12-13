import React, { useState, useEffect, useMemo } from "react";
import { BackHandler, PanResponder, Platform, StatusBar as NativeStatusBar, StyleSheet, Text, View, ActivityIndicator, TouchableOpacity } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { AuthProvider, useAuth } from "./AuthContext";
import { LoginScreen, RegisterScreen } from "./AuthScreens";
import { ProfileFormScreen, ProfileDisplayScreen } from "./ProfileScreens";
import { FoodSearchScreen, FoodDetailScreen } from "./FoodScreens";
import { MealTrackingScreen } from "./MealScreens";
import { InventoryScreen } from "./InventoryScreen";
import { getInventory } from "./groceryClient";
import { createInventorySync, initialInventory } from "./inventorySync";
import { ShoppingListScreen } from "./ShoppingListScreen";
import { RecommendationScreen } from "./RecommendationScreens";
import { HomeScreen } from "./HomeScreen";
import { MealPlanScreen } from "./MealPlanScreen";
import { getTodayDateString } from "./MealScreens";
import { profileClient, ProfileData } from "./profileClient";
import { Food } from "./foodClient";
import { MealPlanCategory } from "./mealPlanClient";
import { AppTabName, BottomNavigation } from "./components";
import { colors, fontFamilies, spacing, systemInsets } from "./theme";
import {
  RecommendationAddItem,
  resolveInitialSelectedDate,
  completeFoodSearchHandoff,
  createFoodDetailsHandoff,
  createMealPlanInitialAddItem,
} from "./mealPlanAddItem";

type Screen = "profile-form" | "tabs" | "food-search" | "food-detail" | "recommendations" | "meal-plan-food-search";

const MainFlow: React.FC = () => {
  const { userEmail, logout, isLoading: authLoading } = useAuth();
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentScreen, setCurrentScreen] = useState<Screen>("tabs");
  const [profileRevision, setProfileRevision] = useState(0);
  const [activeTab, setActiveTab] = useState<AppTabName>("home");
  const [visitedTabs, setVisitedTabs] = useState<AppTabName[]>(["home"]);
  const [grocerySection, setGrocerySection] = useState<"inventory" | "shopping-list">("inventory");
  const [visitedGrocerySections, setVisitedGrocerySections] = useState<Array<"inventory" | "shopping-list">>(["inventory"]);
  const [inventory, setInventory] = useState(initialInventory);
  const [inventorySync] = useState(() => createInventorySync(getInventory, setInventory));
  React.useLayoutEffect(inventorySync.startSession, [inventorySync]);
  const [selectedFood, setSelectedFood] = useState<Food | null>(null);
  const [pendingAddFood, setPendingAddFood] = useState<{
    date: string;
    mealType: MealPlanCategory;
    food?: Food;
    servings?: number;
    returnToProfile?: boolean;
  } | null>(null);
  const [pendingRecommendationItem, setPendingRecommendationItem] = useState<RecommendationAddItem | null>(null);
  const tabOrder: AppTabName[] = ["home", "meals", "plan", "groceries", "profile"];

  const tabSwipeResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) =>
      currentScreen === "tabs" && Math.abs(gesture.dx) > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.35,
    onPanResponderRelease: (_event, gesture) => {
      if (Math.abs(gesture.dx) < 56 || Math.abs(gesture.dx) < Math.abs(gesture.dy) * 1.35) return;
      const nextIndex = Math.max(0, Math.min(tabOrder.length - 1, tabOrder.indexOf(activeTab) + (gesture.dx < 0 ? 1 : -1)));
      if (nextIndex !== tabOrder.indexOf(activeTab)) handleSelectTab(tabOrder[nextIndex]);
    },
  }), [activeTab, currentScreen]);

  useEffect(() => {
    loadProfile();
  }, []);

  const loadProfile = async () => {
    try {
      setError(null);
      const profile = await profileClient.getProfile();
      setProfileData(profile);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setError(message);
      setProfileData(null);
    }
  };

  const handleProfileSaved = (profile: ProfileData) => {
    setProfileData(profile);
    setProfileRevision((revision) => revision + 1);
    setIsEditing(false);
    setCurrentScreen("tabs");
  };

  const handleProfileChanged = async () => {
    try {
      const profile = await profileClient.getProfile();
      setProfileData(profile);
      setError(null);
      setProfileRevision((revision) => revision + 1);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not refresh profile details.";
      setError(message);
      throw err;
    }
  };

  const handleEdit = () => {
    setIsEditing(true);
    setCurrentScreen("profile-form");
  };

  const handleSelectTab = (tab: AppTabName) => {
    setActiveTab(tab);
    setVisitedTabs((current) => current.includes(tab) ? current : [...current, tab]);
    setCurrentScreen("tabs");
  };

  const openGroceriesSection = (section: "inventory" | "shopping-list") => {
    setActiveTab("groceries");
    setVisitedTabs((current) => current.includes("groceries") ? current : [...current, "groceries"]);
    setGrocerySection(section);
    setVisitedGrocerySections((current) => current.includes(section) ? current : [...current, section]);
    setCurrentScreen("tabs");
  };

  const handleLogout = async () => {
    try {
      await logout();
      setProfileData(null);
    } catch (err) {
      console.error("Logout failed:", err);
    }
  };

  const handleOpenFoodSearch = () => {
    setCurrentScreen("food-search");
  };

  const handleFoodSelected = (food: Food) => {
    setSelectedFood(food);
    setCurrentScreen("food-detail");
  };

  const handleBackFromFoodDetail = () => {
    setCurrentScreen("food-search");
  };

  const handleBackFromFoodSearch = () => {
    setCurrentScreen("tabs");
  };

  const handleOpenMealTracking = () => {
    handleSelectTab("meals");
  };

  const handleBackFromMealTracking = () => {
    handleSelectTab("home");
  };

  const handleOpenInventory = () => {
    openGroceriesSection("inventory");
  };

  const handleBackFromInventory = () => {
    handleSelectTab("home");
  };

  const handleOpenShoppingList = () => {
    openGroceriesSection("shopping-list");
  };

  const handleBackFromShoppingList = () => {
    handleSelectTab("home");
  };

  const handleOpenRecommendations = () => {
    setCurrentScreen("recommendations");
  };

  const handleBackFromRecommendations = () => {
    setCurrentScreen("tabs");
  };

  const handleAddToMealPlanFromRecommendation = (item: RecommendationAddItem) => {
    setPendingRecommendationItem(item);
    handleSelectTab("plan");
  };

  const handleOpenMealPlan = () => {
    handleSelectTab("plan");
  };

  const handleBackFromMealPlan = () => {
    setPendingAddFood(null);
    setPendingRecommendationItem(null);
    handleSelectTab("home");
  };

  const requestFoodSelection = (date: string, mealType: MealPlanCategory) => {
    setPendingAddFood({ date, mealType });
    setCurrentScreen("meal-plan-food-search");
  };

  const handleMealPlanFoodSelected = (food: Food) => {
    setPendingAddFood((current) => current ? completeFoodSearchHandoff(current, food) : null);
    handleSelectTab("plan");
  };

  const handleMealPlanFoodSearchCancel = () => {
    setPendingAddFood((current) => current ? { date: current.date, mealType: current.mealType } : null);
    setCurrentScreen("tabs");
  };

  const handleFoodDetailsAdd = (food: Food, servings: number, mealType: MealPlanCategory) => {
    const handoff = createFoodDetailsHandoff(food, servings, mealType, getTodayDateString());
    if (!handoff) return;
    setPendingAddFood(handoff);
    handleSelectTab("plan");
  };

  const handleMealPlanAddComplete = () => {
    const returnToProfile = pendingAddFood?.returnToProfile;
    setPendingAddFood(null);
    setPendingRecommendationItem(null);
    if (returnToProfile) handleSelectTab("profile");
  };

  const handleMealPlanAddCancelled = () => {
    const returnToDetails = pendingAddFood?.returnToProfile;
    setPendingAddFood(null);
    setPendingRecommendationItem(null);
    if (returnToDetails && selectedFood) setCurrentScreen("food-detail");
  };

  useEffect(() => {
    if (authLoading) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (isEditing) {
        setIsEditing(false);
        setCurrentScreen("tabs");
        return true;
      }
      if (currentScreen === "food-detail") {
        handleBackFromFoodDetail();
        return true;
      }
      if (currentScreen === "food-search") {
        handleBackFromFoodSearch();
        return true;
      }
      if (currentScreen === "meal-plan-food-search") {
        handleMealPlanFoodSearchCancel();
        return true;
      }
      if (currentScreen === "recommendations") {
        handleBackFromRecommendations();
        return true;
      }
      if (currentScreen === "tabs") {
        if (activeTab !== "home") {
          handleSelectTab("home");
          return true;
        }
      }
      return false;
    });
    return () => subscription.remove();
  }, [activeTab, authLoading, currentScreen, isEditing]);

  if (authLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (isEditing) {
    return (
      <ProfileFormScreen
        initialProfile={isEditing ? profileData : null}
        onProfileSaved={handleProfileSaved}
      />
    );
  }

  const renderTab = (tab: AppTabName) => {
    if (tab === "home") {
      return (
        <HomeScreen
          active={activeTab === "home"}
          refreshKey={profileRevision}
          onOpenProfile={() => handleSelectTab("profile")}
          onOpenMeals={handleOpenMealTracking}
          onOpenPlan={handleOpenMealPlan}
          onOpenGroceries={handleOpenInventory}
          onOpenRecommendations={handleOpenRecommendations}
          onAddRecommendationToPlan={handleAddToMealPlanFromRecommendation}
        />
      );
    }
    if (tab === "meals") return <MealTrackingScreen onBack={handleBackFromMealTracking} refreshKey={profileRevision} />;
    if (tab === "plan") {
      return (
        <MealPlanScreen
          onBack={handleBackFromMealPlan}
          embedded
          onAddFood={requestFoodSelection}
          onAddComplete={handleMealPlanAddComplete}
          onAddCancelled={handleMealPlanAddCancelled}
          initialDate={pendingAddFood?.date}
          nutritionTargets={profileData ? {
            calories: profileData.target_calories,
            protein_g: profileData.target_protein_g,
            carbohydrates_g: profileData.target_carbohydrates_g,
            fat_g: profileData.target_fat_g,
          } : null}
          initialAddItem={
            pendingAddFood?.food
                ? createMealPlanInitialAddItem(
                  pendingAddFood.food,
                  resolveInitialSelectedDate(pendingAddFood.date, getTodayDateString()),
                  pendingAddFood.mealType,
                  pendingAddFood.servings ?? 1,
                )
              : pendingRecommendationItem
              ? createMealPlanInitialAddItem(
                  { id: pendingRecommendationItem.foodId, name: pendingRecommendationItem.foodName, serving_size: pendingRecommendationItem.foodServingSize, serving_unit: pendingRecommendationItem.foodServingUnit },
                  resolveInitialSelectedDate(pendingRecommendationItem.date, getTodayDateString()),
                  "breakfast",
                  pendingRecommendationItem.servings,
                )
              : null
          }
        />
      );
    }
    if (tab === "groceries") {
      const selectSection = (section: "inventory" | "shopping-list") => {
        setGrocerySection(section);
        setVisitedGrocerySections((current) => current.includes(section) ? current : [...current, section]);
      };
      return (
        <View style={styles.groceriesTab}>
          <View style={styles.grocerySwitcher} accessibilityRole="tablist">
            {(["inventory", "shopping-list"] as const).map((section) => (
              <TouchableOpacity
                key={section}
                accessibilityRole="tab"
                accessibilityState={{ selected: grocerySection === section }}
                onPress={() => selectSection(section)}
                style={[styles.grocerySwitchItem, grocerySection === section && styles.grocerySwitchItemSelected]}
              >
                <Text style={[styles.grocerySwitchLabel, grocerySection === section && styles.grocerySwitchLabelSelected]}>
                  {section === "inventory" ? "Inventory" : "Shopping list"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {visitedGrocerySections.map((section) => (
            <View key={section} style={[styles.groceryScene, section !== grocerySection && styles.sceneHidden]}>
              {section === "inventory"
                ? <InventoryScreen onBack={handleBackFromInventory} embedded inventory={inventory} sync={inventorySync} />
                : <ShoppingListScreen onBack={handleBackFromShoppingList} embedded inventory={inventory} sync={inventorySync} />}
            </View>
          ))}
        </View>
      );
    }
    return (
      <ProfileDisplayScreen
        profile={profileData}
        profileError={error}
        onRetryProfile={loadProfile}
        onProfileChanged={handleProfileChanged}
        onEdit={handleEdit}
        onLogout={handleLogout}
        onOpenFoodSearch={handleOpenFoodSearch}
        onOpenMealTracking={handleOpenMealTracking}
        onOpenInventory={handleOpenInventory}
        onOpenShoppingList={handleOpenShoppingList}
        onOpenRecommendations={handleOpenRecommendations}
        onOpenMealPlan={handleOpenMealPlan}
      />
    );
  };

  return (
    <View style={styles.appShell}>
      <View style={styles.tabContent} {...tabSwipeResponder.panHandlers}>
        {visitedTabs.map((tab) => (
          <View key={tab} style={[styles.tabScene, tab !== activeTab && styles.sceneHidden]}>
            {renderTab(tab)}
          </View>
        ))}
        {currentScreen === "recommendations" ? (
          <View style={styles.routeOverlay}>
          <RecommendationScreen onBack={handleBackFromRecommendations} onOpenProfile={() => handleSelectTab("profile")} onAddToMealPlan={handleAddToMealPlanFromRecommendation} />
          </View>
        ) : null}
        {currentScreen === "food-search" ? (
          <View style={styles.routeOverlay}>
            <FoodSearchScreen onFoodSelected={handleFoodSelected} onCancel={handleBackFromFoodSearch} />
          </View>
        ) : null}
        {currentScreen === "food-detail" && selectedFood ? (
          <View style={styles.routeOverlay}>
            <FoodDetailScreen food={selectedFood} onBack={handleBackFromFoodDetail} onAddToMealPlan={handleFoodDetailsAdd} />
          </View>
        ) : null}
        {currentScreen === "meal-plan-food-search" ? (
          <View style={styles.routeOverlay}>
            <FoodSearchScreen title="Add to meal plan" onFoodSelected={handleMealPlanFoodSelected} onCancel={handleMealPlanFoodSearchCancel} />
          </View>
        ) : null}
      </View>
      <BottomNavigation selected={activeTab} onSelect={handleSelectTab} />
    </View>
  );

};

const AuthFlow: React.FC = () => {
  const [isLogin, setIsLogin] = useState(true);
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (isAuthenticated) {
    return <MainFlow />;
  }

  return isLogin ? (
    <LoginScreen onSwitchToRegister={() => setIsLogin(false)} />
  ) : (
    <RegisterScreen onSwitchToLogin={() => setIsLogin(true)} />
  );
};

export default function App() {
  const [fontsLoaded] = useFonts({
    [fontFamilies.regular]: require("../assets/fonts/CabinetGrotesk-Regular.otf"),
    [fontFamilies.medium]: require("../assets/fonts/CabinetGrotesk-Medium.otf"),
    [fontFamilies.bold]: require("../assets/fonts/CabinetGrotesk-Bold.otf"),
    [fontFamilies.extraBold]: require("../assets/fonts/CabinetGrotesk-Extrabold.otf"),
  });

  if (!fontsLoaded) {
    return <View style={styles.fontLoading}><ActivityIndicator size="large" color={colors.accent} /></View>;
  }
  return (
    <AuthProvider>
      <View style={styles.systemSafeArea}>
        <AuthFlow />
      </View>
      <StatusBar style="dark" />
    </AuthProvider>
  );
}

const styles = StyleSheet.create({
  systemSafeArea: {
    flex: 1,
    paddingTop: Platform.OS === "android" ? NativeStatusBar.currentHeight ?? 0 : 0,
    paddingBottom: Platform.OS === "android" ? systemInsets.androidNavigationBar : 0,
    backgroundColor: colors.background,
  },
  container: {
    flex: 1,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  errorTitle: {
    fontFamily: fontFamilies.bold, fontSize: 20,
    fontWeight: "bold",
    color: "#FF3B30",
    marginBottom: 12,
  },
  errorMessage: {
    fontFamily: fontFamilies.regular, fontSize: 16,
    color: "#666",
    textAlign: "center",
  },
  appShell: { flex: 1, backgroundColor: colors.background },
  fontLoading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background },
  tabContent: { flex: 1, position: "relative" },
  tabScene: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.background },
  sceneHidden: { display: "none" },
  routeOverlay: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.background, zIndex: 2 },
  groceriesTab: { flex: 1, backgroundColor: colors.background },
  grocerySwitcher: { height: 56, flexDirection: "row", marginHorizontal: spacing.screen, marginTop: spacing.sm, marginBottom: spacing.xs, padding: 4, borderRadius: 24, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
  grocerySwitchItem: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 20 },
  grocerySwitchItemSelected: { backgroundColor: colors.accentTint, borderWidth: 1, borderColor: colors.accent },
  grocerySwitchLabel: { color: colors.textSecondary, fontFamily: fontFamilies.medium, fontSize: 14, fontWeight: "500" },
  grocerySwitchLabelSelected: { color: colors.accent, fontWeight: "700" },
  groceryScene: { position: "absolute", left: 0, right: 0, top: 76, bottom: 0 },
});
