import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { ApiRequestError } from "./authenticatedRequest";
import { foodClient } from "./foodClient";
import type { Food } from "./foodSearchClientCore";
import { getPersonalizationErrorMessage, personalizationClient, type CatalogFoodPreferenceType, type FoodPreference } from "./personalizationClient";
import { PrimaryButton, SecondaryButton, SectionHeader, StatePanel, Surface } from "./components";
import { colors, radii, sizes, spacing, typography } from "./theme";
import { createFoodPreferenceMutationGate } from "./foodPreferenceMutation";

const isCatalogPreference = (item: FoodPreference): item is FoodPreference & { food_id: number } =>
  (item.preference_type === "food_like" || item.preference_type === "food_dislike") && Number.isSafeInteger(item.food_id);

export const FoodPreferencesSection: React.FC = () => {
  const [preferences, setPreferences] = useState<FoodPreference[]>([]);
  const [foodNames, setFoodNames] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<CatalogFoodPreferenceType | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Food[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);
  const [mutatingId, setMutatingId] = useState<number | null>(null);
  const [pendingSearch, setPendingSearch] = useState(false);
  const mutationGate = useRef(createFoodPreferenceMutationGate()).current;

  const reload = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setLoadError(null);
    try {
      const rows = await personalizationClient.getFoodPreferences();
      setPreferences(rows);
      const ids = [...new Set(rows.filter(isCatalogPreference).map((item) => item.food_id))];
      const lookups = await Promise.allSettled(ids.map((id) => foodClient.getFoodById(id)));
      const names: Record<number, string> = {};
      lookups.forEach((result, index) => {
        const id = ids[index]!;
        names[id] = result.status === "fulfilled" ? result.value.name : `Food #${id}`;
      });
      setFoodNames(names);
      return true;
    } catch (error) {
      setLoadError(getPersonalizationErrorMessage(error));
      return false;
    } finally { if (showLoading) setLoading(false); }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const likes = useMemo(() => preferences.filter((item) => isCatalogPreference(item) && item.preference_type === "food_like"), [preferences]);
  const dislikes = useMemo(() => preferences.filter((item) => isCatalogPreference(item) && item.preference_type === "food_dislike"), [preferences]);
  const search = async () => {
    if (!mode) return;
    const term = query.trim();
    if (!term) { setSearchError("Enter a food name to search."); return; }
    setSearching(true); setSearchError(null); setResults([]); setPendingSearch(true);
    try {
      const result = await foodClient.searchFoods(term, undefined, 20, 0);
      setResults(result.foods);
    } catch (error) {
      setSearchError(getPersonalizationErrorMessage(error));
    } finally { setSearching(false); setPendingSearch(false); }
  };

  const add = async (food: Food) => {
    if (!mode || !mutationGate.acquire()) return;
    setMutating(true); setMutationError(null); setSuccess(null);
    let stored = false;
    try {
      await personalizationClient.addCatalogFoodPreference({ preference_type: mode, food_id: food.id });
      stored = true;
      setSuccess(mode === "food_like" ? `${food.name} added to foods you like.` : `${food.name} added to foods you dislike.`);
      if (!(await reload(false))) setMutationError("The preference was saved, but the list could not refresh. Retry loading preferences.");
      else setResults((current) => current.filter((item) => item.id !== food.id));
    } catch (error) {
      setMutationError(stored ? "The preference was saved, but the list could not refresh." : getPersonalizationErrorMessage(error));
    } finally { mutationGate.release(); setMutating(false); }
  };

  const remove = async (preference: FoodPreference) => {
    if (!mutationGate.acquire()) return;
    setMutating(true); setMutatingId(preference.id); setMutationError(null); setSuccess(null);
    let removed = false;
    try {
      await personalizationClient.deleteFoodPreference(preference.id);
      removed = true;
      setPreferences((current) => current.filter((item) => item.id !== preference.id));
      setSuccess("Food preference removed.");
      if (!(await reload(false))) setMutationError("The preference was removed, but the list could not refresh. Retry loading preferences.");
    } catch (error) {
      setMutationError(removed ? "The preference was removed, but the list could not refresh." : getPersonalizationErrorMessage(error));
    } finally { mutationGate.release(); setMutating(false); setMutatingId(null); }
  };

  const confirmRemove = (preference: FoodPreference, label: string) => {
    Alert.alert(
      preference.preference_type === "food_like" ? "Remove liked food?" : "Remove disliked food?",
      `Remove ${label} from your preferences?`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: () => { void remove(preference); } },
      ],
    );
  };

  const renderPreference = (preference: FoodPreference) => {
    const label = preference.food_id ? foodNames[preference.food_id] ?? `Food #${preference.food_id}` : preference.display_value ?? "Saved food";
    return <View key={preference.id} style={styles.preferenceRow}>
      <Text style={styles.foodName}>{label}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove ${label} from ${preference.preference_type === "food_like" ? "likes" : "dislikes"}`} disabled={mutating} onPress={() => confirmRemove(preference, label)} style={styles.removeButton}>
        {mutatingId === preference.id ? <ActivityIndicator color={colors.error} /> : <Text style={styles.removeText}>Remove</Text>}
      </TouchableOpacity>
    </View>;
  };

  return <View style={styles.wrap}>
    <SectionHeader title="Food preferences" />
    <Surface style={styles.card}>
      <View style={styles.preferenceGroup}>
        <Text style={styles.groupTitle}>Foods you like</Text>
        {loading ? <ActivityIndicator color={colors.accent} /> : loadError && !preferences.length ? null : likes.length ? likes.map(renderPreference) : <Text style={styles.empty}>No liked foods saved.</Text>}
      </View>
      <View style={styles.preferenceGroup}>
        <Text style={styles.groupTitle}>Foods you dislike</Text>
        {loading ? <ActivityIndicator color={colors.accent} /> : loadError && !preferences.length ? null : dislikes.length ? dislikes.map(renderPreference) : <Text style={styles.empty}>No disliked foods saved.</Text>}
      </View>
      {loadError ? <StatePanel kind="error" title="Preferences unavailable" message={loadError} action={<SecondaryButton label="Retry preferences" onPress={() => void reload()} />} /> : null}
      {mutationError ? <Text accessibilityRole="alert" style={styles.error}>{mutationError}</Text> : null}
      {success ? <Text accessibilityRole="text" style={styles.success}>{success}</Text> : null}
      <View style={styles.addGroup}>
        <Text style={styles.groupTitle}>Add a catalog food</Text>
        <View style={styles.modeRow}>
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: mode === "food_like" }} onPress={() => { setMode("food_like"); setSearchError(null); setResults([]); }} style={[styles.modeButton, mode === "food_like" && styles.likeSelected]}><Text style={styles.modeText}>Find a food to like</Text></TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: mode === "food_dislike" }} onPress={() => { setMode("food_dislike"); setSearchError(null); setResults([]); }} style={[styles.modeButton, mode === "food_dislike" && styles.dislikeSelected]}><Text style={styles.modeText}>Find a food to dislike</Text></TouchableOpacity>
        </View>
        {mode ? <>
          <TextInput accessibilityLabel="Search catalog foods" placeholder="Search foods" value={query} onChangeText={setQuery} onSubmitEditing={() => void search()} returnKeyType="search" style={styles.searchInput} />
          <PrimaryButton label="Search foods" onPress={() => void search()} loading={searching} disabled={searching || mutating} />
          {searchError ? <Text accessibilityRole="alert" style={styles.error}>{searchError}</Text> : null}
          {searching ? <ActivityIndicator color={colors.accent} /> : pendingSearch ? null : results.length ? results.map((food) => {
            const alreadySaved = preferences.some((item) => isCatalogPreference(item) && item.preference_type === mode && item.food_id === food.id);
            return <View key={food.id} style={styles.resultRow}>
            <View style={styles.resultDescription}><Text style={styles.foodName}>{food.name}</Text><Text style={styles.resultMeta}>{food.serving_size} {food.serving_unit} · {food.calories_per_serving} kcal</Text></View>
            <SecondaryButton label={alreadySaved ? "Saved" : mode === "food_like" ? "Like" : "Dislike"} onPress={() => void add(food)} loading={mutating && !alreadySaved} disabled={mutating || alreadySaved} style={mode === "food_like" ? styles.likeAction : styles.dislikeAction} />
          </View>;
          }) : pendingSearch ? null : query.trim() && !searchError ? <Text style={styles.empty}>No catalog foods found.</Text> : null}
        </> : <Text style={styles.empty}>Choose whether you like or dislike a food, then search the catalog.</Text>}
      </View>
    </Surface>
  </View>;
};

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, marginBottom: spacing.md }, card: { gap: spacing.md },
  preferenceGroup: { gap: spacing.xs, borderRadius: radii.input, padding: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  groupTitle: { ...typography.cardTitle, fontSize: sizes.body, lineHeight: sizes.bodyLine }, empty: { ...typography.secondary, color: colors.textSecondary },
  preferenceRow: { minHeight: sizes.touchTarget, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.xs },
  foodName: { ...typography.body, flexShrink: 1 }, removeButton: { minHeight: sizes.touchTarget, minWidth: sizes.touchTarget, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm }, removeText: { ...typography.secondary, color: colors.error },
  addGroup: { gap: spacing.sm }, modeRow: { gap: spacing.xs }, modeButton: { minHeight: sizes.touchTarget, justifyContent: "center", paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radii.control }, likeSelected: { borderColor: colors.success, backgroundColor: colors.successTint }, dislikeSelected: { borderColor: colors.error, backgroundColor: colors.errorTint }, modeText: { ...typography.secondary },
  searchInput: { minHeight: sizes.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, paddingHorizontal: spacing.md, backgroundColor: colors.surface, ...typography.body }, resultRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider }, resultDescription: { flex: 1, gap: spacing.xxs }, resultMeta: { ...typography.caption }, likeAction: { borderColor: colors.success }, dislikeAction: { borderColor: colors.error }, error: { ...typography.secondary, color: colors.error }, success: { ...typography.secondary, color: colors.success },
});
