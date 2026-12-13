import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import DateTimePicker, { DateTimePickerChangeEvent } from "@react-native-community/datetimepicker";
import {
  ShoppingListItem,
  ShoppingPreview,
  getShoppingListItems,
  createShoppingListItem,
  updateShoppingListItem,
  deleteShoppingListItem,
  previewShoppingList,
  generateShoppingList,
  purchaseShoppingListItem,
} from "./shoppingListClient";
import {
  canGenerateShoppingSnapshot,
  formatShoppingQuantity,
  isValidPurchaseQuantity,
} from "./shoppingListData";
import type { InventoryState, InventorySync } from "./inventorySync";
import {fontFamilies,  colors, radii, sizes, spacing, typography } from "./theme";
import { createShoppingCheckboxLabel } from "./groceryAccessibility";
import { LatestRequestGate } from "./latestRequest";
import { LoadingState, PrimaryButton, StatePanel } from "./components";
import { getGroceryListPresentation, SingleFlightRequest } from "./groceryListState";
import { formatLocalDateOnly } from "./groceryDateUtils";

interface Props {
  onBack: () => void;
  embedded?: boolean;
  inventory: InventoryState;
  sync: InventorySync;
}

interface FormState {
  name: string;
  quantity: string;
  unit: string;
}

const EMPTY_FORM: FormState = { name: "", quantity: "", unit: "" };

const getTodayDateString = (): string => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const parseDateOnly = (value: string): Date => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};

const toDateOnlyString = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const ShoppingListScreen: React.FC<Props> = ({ onBack, embedded = false, inventory, sync }) => {
  const [items, setItems] = useState<ShoppingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ShoppingListItem | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ShoppingListItem | null>(null);
  const [planDate, setPlanDate] = useState(getTodayDateString());
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [preview, setPreview] = useState<ShoppingPreview | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [generationLoading, setGenerationLoading] = useState(false);
  const [purchaseTarget, setPurchaseTarget] = useState<ShoppingListItem | null>(null);
  const [purchaseQuantity, setPurchaseQuantity] = useState("");
  const [purchaseLoading, setPurchaseLoading] = useState(false);
  const purchaseInFlight = useRef(false);
  const mounted = useRef(false);
  React.useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const shoppingListRequests = useRef(new LatestRequestGate());
  const shoppingListLoad = useRef(new SingleFlightRequest());
  const itemsRef = useRef(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const load = useCallback((isRefresh = false) => shoppingListLoad.current.run(async () => {
    const request = shoppingListRequests.current.begin();
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await getShoppingListItems();
      if (shoppingListRequests.current.isCurrent(request)) {
        itemsRef.current = data;
        setItems(data);
      }
    } catch (e: any) {
      if (shoppingListRequests.current.isCurrent(request)) {
        setError(itemsRef.current.length > 0
          ? "Shopping list could not be refreshed. Your current items are still shown."
          : "Shopping list could not be loaded. Check your connection and retry.");
      }
    } finally {
      if (shoppingListRequests.current.isCurrent(request)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }), []);

  useEffect(() => {
    load();
    return () => shoppingListRequests.current.invalidate();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (item: ShoppingListItem) => {
    setEditing(item);
    setForm({
      name: item.name,
      quantity: item.quantity_value === null ? "" : String(item.quantity_value),
      unit: item.quantity_unit || "",
    });
    setModalOpen(true);
  };

  const buildInput = () => {
    const quantityTrimmed = form.quantity.trim();
    const quantityValue = quantityTrimmed === "" ? null : Number(quantityTrimmed);
    return {
      name: form.name.trim(),
      quantity_value: quantityValue,
      quantity_unit: form.unit.trim() || null,
      is_checked: editing?.is_checked ?? false,
    };
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      Alert.alert("Error", "Name is required.");
      return;
    }
    const quantityTrimmed = form.quantity.trim();
    if (quantityTrimmed !== "") {
      const quantity = Number(quantityTrimmed);
      if (!Number.isFinite(quantity) || quantity < 0) {
        Alert.alert("Error", "Quantity must be a number greater than or equal to 0.");
        return;
      }
    }
    setSaving(true);
    try {
      const input = buildInput();
      if (editing) {
        await updateShoppingListItem(editing.id, input);
      } else {
        await createShoppingListItem(input);
      }
      setModalOpen(false);
      await load();
    } catch (e: any) {
      Alert.alert("Error", e?.message || "Failed to save item.");
    } finally {
      setSaving(false);
    }
  };

  const toggleChecked = async (item: ShoppingListItem) => {
    try {
      await updateShoppingListItem(item.id, {
        name: item.name,
        quantity_value:
          item.quantity_value === null ? null : Number(item.quantity_value),
        quantity_unit: item.quantity_unit,
        is_checked: !item.is_checked,
      });
      await load();
    } catch (e: any) {
      Alert.alert("Error", e?.message || "Failed to update item.");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteShoppingListItem(deleteTarget.id);
      setDeleteTarget(null);
      await load();
    } catch (e: any) {
      Alert.alert("Error", e?.message || "Failed to delete item.");
    }
  };

  const handleDateChange = (_event: DateTimePickerChangeEvent, date?: Date) => {
    setDatePickerOpen(false);
    if (date) setPlanDate(toDateOnlyString(date));
  };

  const handlePreview = async () => {
    setPreviewLoading(true);
    try {
      const result = await previewShoppingList(planDate);
      setPreview(result);
      setPreviewOpen(true);
    } catch (e: any) {
      Alert.alert("Preview failed", e?.message || "Failed to preview shopping requirements.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleGenerate = async () => {
    if (!preview || preview.summary.unresolved_count > 0) return;
    setGenerationLoading(true);
    try {
      await generateShoppingList(planDate);
      setPreviewOpen(false);
      setPreview(null);
      await load();
      Alert.alert("Shopping list generated", `Snapshot created for ${formatLocalDateOnly(planDate) ?? "date unavailable"}.`);
    } catch (e: any) {
      Alert.alert("Generation failed", e?.message || "Failed to generate shopping list.");
    } finally {
      setGenerationLoading(false);
    }
  };

  const openPurchase = (item: ShoppingListItem) => {
    if (purchaseInFlight.current) return;
    setPurchaseTarget(item);
    setPurchaseQuantity("");
  };

  const handlePurchase = async () => {
    if (!purchaseTarget || !purchaseTarget.quantity_unit || purchaseInFlight.current) return;
    const { id, quantity_unit: unit } = purchaseTarget;
    const quantity = Number(purchaseQuantity.trim());
    if (!isValidPurchaseQuantity(purchaseQuantity)) {
      Alert.alert("Invalid quantity", "Enter an actual received quantity greater than zero, with up to six decimal places.");
      return;
    }
    purchaseInFlight.current = true;
    setPurchaseLoading(true);
    let result;
    try {
      result = await sync.purchase(() => purchaseShoppingListItem(id, quantity, unit));
    } catch (e) {
      if (mounted.current) {
        const reason = e instanceof Error ? e.message : "No confirmation received.";
        Alert.alert("Purchase not confirmed", `${reason} Refresh the shopping list before trying again.`);
      }
      return;
    } finally {
      purchaseInFlight.current = false;
      if (mounted.current) setPurchaseLoading(false);
    }
    if (!result || !mounted.current) return;
    setPurchaseTarget(null);
    // Keep the confirmed receipt visible even if the independent list reload fails.
    setItems(current => current.map(item => item.id === id ? {
      ...item, is_purchased: true, received_quantity: result.received_quantity,
      received_unit: result.unit, purchased_at: result.purchased_at,
    } : item));
    shoppingListLoad.current = new SingleFlightRequest();
    void load();
    Alert.alert(
      result.already_purchased ? "Already purchased" : "Purchase recorded",
      result.already_purchased
        ? `This item was already added to inventory as ${formatShoppingQuantity(result.received_quantity, result.unit)}.`
        : `${formatShoppingQuantity(result.received_quantity, result.unit)} was added to inventory.`
    );
  };

  const renderItem = ({ item }: { item: ShoppingListItem }) => (
    <View style={[styles.card, item.is_checked && styles.cardChecked]}>
      <View style={styles.cardRow}>
        {item.origin === "manual" ? (
          <Pressable
            style={[styles.checkbox, item.is_checked && styles.checkboxChecked]}
            onPress={() => toggleChecked(item)}
            accessibilityRole="checkbox"
            accessibilityLabel={createShoppingCheckboxLabel(item.name)}
            accessibilityState={{ checked: item.is_checked }}
            accessibilityHint="Changes whether this item is complete"
          >
            <View style={[styles.checkboxArtwork, item.is_checked && styles.checkboxArtworkChecked]}>
              {item.is_checked ? <Text style={styles.checkboxMark}>✓</Text> : null}
            </View>
          </Pressable>
        ) : (
          <View style={styles.generatedMarker} accessible accessibilityRole="text" accessibilityLabel="Generated from meal plan">
            <Text style={styles.generatedMarkerText}>G</Text>
          </View>
        )}
        <View style={styles.cardBody}>
          <Text style={[styles.itemName, item.is_checked && styles.itemNameChecked]}>
            {item.name}
          </Text>
          {item.quantity_value !== null ? (
            <Text style={styles.itemQuantity}>
              <Text style={styles.itemQuantityValue}>{item.quantity_value}</Text>
              {item.quantity_unit ? <Text style={styles.itemQuantityUnit}> {item.quantity_unit}</Text> : null}
            </Text>
          ) : null}
          {item.origin === "generated" ? (
            <>
              <Text style={styles.generatedMeta}>Generated for {formatLocalDateOnly(item.plan_date) ?? "Date unavailable"}</Text>
              {item.is_purchased ? (
                <Text style={styles.purchasedMeta}>
                  Purchased · received {formatShoppingQuantity(item.received_quantity ?? 0, item.received_unit ?? item.quantity_unit ?? "")}
                </Text>
              ) : null}
            </>
          ) : null}
        </View>
        {item.origin === "manual" ? (
          <View style={styles.itemActions}>
            <Pressable
              style={styles.editButton}
              onPress={() => openEdit(item)}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${item.name}`}
            >
              <Text style={styles.editButtonText}>Edit</Text>
            </Pressable>
            <Pressable
              style={styles.deleteBtn}
              onPress={() => setDeleteTarget(item)}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${item.name}`}
            >
              <Text style={styles.deleteBtnText}>Delete</Text>
            </Pressable>
          </View>
        ) : !item.is_purchased ? (
          <Pressable style={styles.purchaseButton} onPress={() => openPurchase(item)} accessibilityRole="button" accessibilityLabel={`Purchase ${item.name}`}>
            <Text style={styles.purchaseButtonText}>Purchase</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  const listPresentation = getGroceryListPresentation({
    loading,
    hasItems: items.length > 0,
    hasError: Boolean(error),
  });

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        {!embedded && <TouchableOpacity onPress={onBack}>
          <Text style={styles.backButton}>‹ Back</Text>
        </TouchableOpacity>}
        <Text style={styles.title} accessibilityRole="header">Shopping List</Text>
        <Pressable style={styles.headerAction} onPress={openCreate} accessibilityRole="button" accessibilityLabel="Add shopping list item">
          <Text style={styles.headerActionText}>+ Add</Text>
        </Pressable>
      </View>
      <View style={styles.generatorBar}>
        <Pressable style={styles.dateSelect} onPress={() => setDatePickerOpen(true)} accessibilityRole="button" accessibilityLabel={`Plan date, ${formatLocalDateOnly(planDate) ?? "Date unavailable"}`} accessibilityHint="Opens the plan date picker">
          <Text style={styles.dateSelectLabel}>Plan date</Text>
          <Text style={styles.dateSelectValue}>{formatLocalDateOnly(planDate) ?? "Date unavailable"}</Text>
        </Pressable>
        <Pressable
          style={[styles.previewButton, previewLoading && { opacity: 0.6 }]}
          onPress={handlePreview}
          disabled={previewLoading}
          accessibilityRole="button"
          accessibilityLabel={previewLoading ? "Loading meal plan preview" : "Generate shopping list preview from meal plan"}
          accessibilityState={{ disabled: previewLoading }}
        >
          <Text style={styles.previewButtonText}>{previewLoading ? "Loading…" : "Generate from Meal Plan"}</Text>
        </Pressable>
      </View>
      {datePickerOpen ? (
        <DateTimePicker
          value={parseDateOnly(planDate)}
          mode="date"
          display="default"
          onValueChange={handleDateChange}
          onDismiss={() => setDatePickerOpen(false)}
        />
      ) : null}
      {inventory.purchasePendingRefresh && inventory.failed && (
        <View accessibilityLiveRegion="polite" style={styles.syncNotice}>
          <StatePanel
            kind="error"
            title="Purchase recorded"
            message="Inventory couldn’t refresh. Retry to see the latest stock. Your purchase won’t be repeated."
            action={<PrimaryButton label="Retry inventory refresh" onPress={sync.refresh} loading={inventory.busy} />}
          />
        </View>
      )}
      <FlatList
        data={items}
        keyExtractor={(it) => String(it.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />
        }
        ListEmptyComponent={
          listPresentation === "loading" ? (
            <LoadingState label="Loading shopping list…" style={styles.spinner} />
          ) : listPresentation === "empty" ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No shopping list items</Text>
              <Text style={styles.emptyText}>Tap "Add Item" to get started.</Text>
            </View>
          ) : null
        }
        ListHeaderComponent={
          error ? (
            <View accessibilityLiveRegion="polite">
              <StatePanel
                kind="error"
                title={items.length ? "Shopping list refresh failed" : "Shopping list unavailable"}
                message={error}
                action={(
                  <PrimaryButton
                    label="Retry"
                    onPress={() => void load(items.length > 0)}
                    loading={loading || refreshing}
                    style={styles.retryButton}
                  />
                )}
              />
            </View>
          ) : null
        }
      />

      <Modal visible={modalOpen} animationType="slide" transparent onRequestClose={() => setModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            style={styles.keyboardAvoider}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <View style={styles.modalCard}>
              <ScrollView
                style={styles.formScroll}
                contentContainerStyle={styles.formScrollContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.modalTitle}>{editing ? "Edit Item" : "Add Item"}</Text>

                <Text style={styles.label}>Name *</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel="Item name, required"
                  value={form.name}
                  onChangeText={(v) => setForm({ ...form, name: v })}
                  placeholder="e.g. Milk"
                />

                <View style={styles.row}>
                  <View style={styles.half}>
                    <Text style={styles.label}>Quantity</Text>
                    <TextInput
                      style={styles.input}
                      accessibilityLabel="Quantity, optional"
                      value={form.quantity}
                      onChangeText={(v) => setForm({ ...form, quantity: v })}
                      keyboardType="numeric"
                      placeholder="Optional"
                    />
                  </View>
                  <View style={styles.half}>
                    <Text style={styles.label}>Unit</Text>
                    <TextInput
                      style={styles.input}
                      accessibilityLabel="Unit, optional"
                      value={form.unit}
                      onChangeText={(v) => setForm({ ...form, unit: v })}
                      placeholder="pcs, kg, L"
                    />
                  </View>
                </View>
              </ScrollView>
              <View style={styles.modalActions}>
                <Pressable style={styles.cancelBtn} onPress={() => setModalOpen(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                  onPress={handleSave}
                  disabled={saving}
                >
                  <Text style={styles.saveBtnText}>
                    {saving ? "Saving…" : editing ? "Save Changes" : "Add Item"}
                  </Text>
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal visible={!!deleteTarget} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>Delete Item?</Text>
            <Text style={styles.confirmText}>
              Are you sure you want to delete "{deleteTarget?.name}"?
            </Text>
            <View style={styles.modalActions}>
              <Pressable style={styles.cancelBtn} onPress={() => setDeleteTarget(null)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.deleteConfirmBtn} onPress={confirmDelete}>
                <Text style={styles.deleteConfirmText}>Delete</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={previewOpen} animationType="slide" transparent onRequestClose={() => setPreviewOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.previewCard}>
            <Text style={styles.modalTitle}>Preview · {formatLocalDateOnly(preview?.plan_date) ?? "Date unavailable"}</Text>
            {preview ? (
              <>
                <Text style={styles.previewSummary}>
                  {preview.summary.purchase_required_count} to buy · {preview.summary.fully_available_count} covered · {preview.summary.unresolved_count} need review
                </Text>
                {preview.summary.unlinked_inventory_count > 0 ? (
                  <Text style={styles.unresolvedText}>
                    {preview.summary.unlinked_inventory_count} inventory row(s) have no food link and were not deducted. Link matching foods in Inventory to use that stock.
                  </Text>
                ) : null}
                <ScrollView style={styles.previewRows}>
                  {preview.rows.length === 0 ? (
                    <Text style={styles.emptyText}>No planned foods for this date.</Text>
                  ) : preview.rows.map((row) => (
                    <View key={`${row.food_id}:${row.unit}`} style={styles.previewRow}>
                      <Text style={styles.previewFoodName}>{row.food_name}</Text>
                      <Text style={styles.itemMeta}>Required: {row.required_quantity} {row.unit}</Text>
                      {row.status === "unresolved" ? (
                        <Text style={styles.unresolvedText}>
                          Inventory quantity is unresolved ({row.unresolved_reasons.join(", ")}). Check its food link and unit.
                        </Text>
                      ) : (
                        <Text style={styles.itemMeta}>
                          Available: {formatShoppingQuantity(row.available_quantity ?? 0, row.unit)} · Missing: {formatShoppingQuantity(row.missing_quantity ?? 0, row.unit)}
                        </Text>
                      )}
                    </View>
                  ))}
                </ScrollView>
                {preview.summary.unresolved_count > 0 ? (
                  <Text style={styles.unresolvedText}>Resolve linked inventory units before generating a snapshot.</Text>
                ) : null}
                <View style={styles.modalActions}>
                  <Pressable style={styles.cancelBtn} onPress={() => setPreviewOpen(false)}>
                    <Text style={styles.cancelBtnText}>Close</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.saveBtn, (generationLoading || !canGenerateShoppingSnapshot(preview.summary.unresolved_count)) && { opacity: 0.5 }]}
                    onPress={handleGenerate}
                    disabled={generationLoading || !canGenerateShoppingSnapshot(preview.summary.unresolved_count)}
                  >
                    <Text style={styles.saveBtnText}>{generationLoading ? "Generating…" : "Confirm Generation"}</Text>
                  </Pressable>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      <Modal visible={!!purchaseTarget} animationType="slide" transparent onRequestClose={() => setPurchaseTarget(null)}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView style={styles.keyboardAvoider} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            <View style={styles.previewCard}>
              <ScrollView
                style={styles.formScroll}
                contentContainerStyle={styles.formScrollContent}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
              >
                <Text style={styles.modalTitle}>Confirm Purchase</Text>
                <Text style={styles.previewFoodName}>{purchaseTarget?.name}</Text>
                <Text style={styles.itemMeta}>
                  Planned missing amount: {purchaseTarget?.quantity_value} {purchaseTarget?.quantity_unit}
                </Text>
                <Text style={styles.label}>Actual quantity received ({purchaseTarget?.quantity_unit})</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel={`Actual quantity received${purchaseTarget?.quantity_unit ? ` in ${purchaseTarget.quantity_unit}` : ''}`}
                  value={purchaseQuantity}
                  onChangeText={setPurchaseQuantity}
                  keyboardType="decimal-pad"
                  placeholder="Enter received quantity"
                />
                <Text style={styles.itemMeta}>This exact amount will be added to inventory once.</Text>
                <View style={styles.modalActions}>
                  <Pressable style={styles.cancelBtn} onPress={() => setPurchaseTarget(null)} accessibilityRole="button" accessibilityLabel="Cancel purchase">
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.saveBtn, purchaseLoading && { opacity: 0.6 }]}
                    onPress={handlePurchase}
                    disabled={purchaseLoading}
                    accessibilityRole="button"
                    accessibilityLabel={purchaseLoading ? `Saving received quantity for ${purchaseTarget?.name ?? "item"}` : `Confirm received quantity for ${purchaseTarget?.name ?? "item"}`}
                    accessibilityState={{ disabled: purchaseLoading }}
                  >
                    <Text style={styles.saveBtnText}>{purchaseLoading ? "Saving…" : "Confirm Received"}</Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.screen, paddingVertical: spacing.sm, backgroundColor: colors.background, gap: spacing.sm },
  backButton: { color: colors.accent, fontFamily: fontFamilies.medium, fontSize: sizes.body, fontWeight: '600', marginRight: spacing.md, minHeight: 48, textAlignVertical: 'center' },
  title: { flex: 1, minWidth: 0, ...typography.pageTitle },
  generatorBar: { paddingHorizontal: spacing.screen, paddingVertical: spacing.sm, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm },
  dateSelect: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: 48, paddingHorizontal: spacing.md },
  dateSelectLabel: { color: colors.textSecondary, fontFamily: fontFamilies.bold, fontSize: sizes.secondary },
  dateSelectValue: { color: colors.textPrimary, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: '700' },
  previewButton: { backgroundColor: colors.textPrimary, borderRadius: radii.input, minHeight: 48, padding: spacing.md, alignItems: 'center', justifyContent: 'center' },
  previewButtonText: { color: colors.inverseText, fontWeight: '700', fontFamily: fontFamilies.bold },
  listContent: { padding: spacing.screen, paddingBottom: 104 },
  spinner: { marginTop: 40 },
  empty: { alignItems: 'center', marginTop: 40 },
  emptyTitle: { fontFamily: fontFamilies.bold, fontSize: sizes.sectionTitle, fontWeight: '700', color: colors.textPrimary },
  emptyText: { fontFamily: fontFamilies.bold, fontSize: sizes.secondary, color: colors.textSecondary, marginTop: spacing.xs },
  retryButton: { minHeight: 48, paddingHorizontal: spacing.md },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.card, padding: spacing.sm, marginBottom: spacing.xs },
  cardChecked: { opacity: 0.65 },
  generatedMarker: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.accentTint, alignItems: 'center', justifyContent: 'center' },
  generatedMarkerText: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.caption, fontWeight: '700' },
  generatedMeta: { color: colors.textSecondary, fontFamily: fontFamilies.bold, fontSize: sizes.caption, marginTop: 4 },
  purchaseButton: { alignSelf: 'center', paddingHorizontal: spacing.md, paddingVertical: 8, minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, justifyContent: 'center', borderRadius: radii.input, backgroundColor: colors.accentTint },
  purchaseButtonText: { color: colors.accent, fontWeight: '700', fontFamily: fontFamilies.bold, fontSize: sizes.caption },
  purchasedMeta: { color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.caption, marginTop: 4, fontWeight: '700' },
  cardRow: { flexDirection: 'row', alignItems: 'center' },
  checkbox: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginRight: spacing.xs },
  checkboxChecked: {},
  checkboxArtwork: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  checkboxArtworkChecked: { backgroundColor: colors.accent },
  checkboxMark: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: 16, fontWeight: '700' },
  cardBody: { flex: 1 },
  itemName: { flexShrink: 1, fontFamily: fontFamilies.bold, fontSize: sizes.body, fontWeight: '700', color: colors.textPrimary },
  itemNameChecked: { textDecorationLine: 'line-through', color: colors.textSecondary },
  itemMeta: { fontFamily: fontFamilies.extraBold, fontSize: sizes.caption, color: colors.textSecondary, marginTop: 2 },
  itemQuantity: { marginTop: 2 },
  itemQuantityValue: { ...typography.secondary, fontFamily: fontFamilies.bold, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  itemQuantityUnit: { ...typography.caption },
  itemActions: { alignItems: 'stretch', gap: 4 },
  editButton: { paddingHorizontal: spacing.sm, minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: radii.input, backgroundColor: colors.accentTint },
  editButtonText: { color: colors.accent, fontWeight: '700', fontFamily: fontFamilies.bold, fontSize: sizes.caption },
  deleteBtn: { paddingHorizontal: spacing.sm, minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: radii.input, backgroundColor: colors.errorTint },
  deleteBtnText: { color: colors.error, fontWeight: '700', fontFamily: fontFamilies.bold, fontSize: sizes.caption },
  headerAction: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.textPrimary },
  headerActionText: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(18, 25, 24, 0.4)', justifyContent: 'flex-end' },
  keyboardAvoider: { flex: 1, justifyContent: 'flex-end' },
  syncNotice: { marginHorizontal: spacing.screen, marginVertical: spacing.xs },
  modalCard: { backgroundColor: colors.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, padding: spacing.lg, maxHeight: '90%' },
  formScroll: { flexShrink: 1 },
  formScrollContent: { paddingBottom: spacing.sm },
  modalTitle: { fontFamily: fontFamilies.extraBold, fontSize: sizes.sectionTitle, fontWeight: '800', color: colors.textPrimary, marginBottom: spacing.md },
  label: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: sizes.inputHeight, paddingHorizontal: spacing.md, paddingVertical: 10, fontFamily: fontFamilies.extraBold, fontSize: sizes.body, color: colors.textPrimary, backgroundColor: colors.surface, marginBottom: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  half: { flexGrow: 1, flexBasis: 120, minWidth: 120 },
  modalActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
  cancelBtn: { paddingHorizontal: 20, paddingVertical: 12, minHeight: 48, justifyContent: 'center', borderRadius: radii.input, backgroundColor: colors.disabledSurface },
  cancelBtnText: { color: colors.textPrimary, fontWeight: '700', fontFamily: fontFamilies.bold },
  saveBtn: { paddingHorizontal: 20, paddingVertical: 12, minHeight: 48, justifyContent: 'center', borderRadius: radii.input, backgroundColor: colors.textPrimary },
  saveBtnText: { color: colors.inverseText, fontWeight: '700', fontFamily: fontFamilies.bold },
  confirmCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, margin: spacing.lg, borderRadius: radii.card, padding: spacing.lg },
  confirmTitle: { fontFamily: fontFamilies.extraBold, fontSize: sizes.sectionTitle, fontWeight: '800', color: colors.textPrimary, marginBottom: spacing.sm },
  confirmText: { fontFamily: fontFamilies.bold, fontSize: sizes.secondary, color: colors.textSecondary, marginBottom: spacing.md },
  deleteConfirmBtn: { paddingHorizontal: 20, paddingVertical: 12, minHeight: 48, justifyContent: 'center', borderRadius: radii.input, backgroundColor: colors.error },
  deleteConfirmText: { color: colors.inverseText, fontWeight: '700', fontFamily: fontFamilies.bold },
  previewCard: { backgroundColor: colors.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, padding: spacing.md, maxHeight: '88%' },
  previewSummary: { color: colors.textPrimary, fontWeight: '700', marginBottom: spacing.sm },
  previewRows: { maxHeight: 420 },
  previewRow: { paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  previewFoodName: { fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: '700', color: colors.textPrimary, marginBottom: 4 },
  unresolvedText: { color: colors.warning, fontFamily: fontFamilies.regular, fontSize: sizes.caption, marginTop: 4 },
});
