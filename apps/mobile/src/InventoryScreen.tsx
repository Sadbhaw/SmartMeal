import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerChangeEvent,
} from '@react-native-community/datetimepicker';
import {
  createInventoryItem,
  deleteInventoryItem,
  getInventory,
  updateInventoryItem,
  type InventoryItem,
  type InventoryItemInput,
} from './groceryClient';
import { formatLocalDateOnly } from './groceryDateUtils';
import { foodClient, type Food } from './foodClient';
import { colors, fontFamilies, radii, sizes, spacing, typography } from './theme';
import { LatestRequestGate } from './latestRequest';
import { createInventoryAccessibleLabel, inventoryStatusBadgeColors } from './groceryAccessibility';
import { LoadingState, PrimaryButton, StatePanel } from './components';
import { getGroceryListPresentation, SingleFlightRequest } from './groceryListState';

type ItemStatus = 'expired' | 'expiring' | 'in_stock' | 'out_of_stock';

function getStatus(item: InventoryItem): ItemStatus {
  if (item.quantity <= 0) return 'out_of_stock';
  if (item.expiry_date) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiry = parseDateOnly(item.expiry_date);
    if (expiry < today) return 'expired';
    const diffDays = (expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24);
    if (diffDays <= 7) return 'expiring';
  }
  return 'in_stock';
}

const STATUS_META: Record<ItemStatus, { label: string; color: string; background: string }> = {
  expired: { label: 'Expired', color: inventoryStatusBadgeColors.expired.foreground, background: inventoryStatusBadgeColors.expired.background },
  expiring: { label: 'Expiring Soon', color: inventoryStatusBadgeColors.expiring.foreground, background: inventoryStatusBadgeColors.expiring.background },
  in_stock: { label: 'In Stock', color: inventoryStatusBadgeColors.in_stock.foreground, background: inventoryStatusBadgeColors.in_stock.background },
  out_of_stock: { label: 'Out of Stock', color: inventoryStatusBadgeColors.out_of_stock.foreground, background: inventoryStatusBadgeColors.out_of_stock.background },
};

// Parse a "YYYY-MM-DD" date-only string as local midnight. Using the Date
// constructor directly (new Date("YYYY-MM-DD")) treats the value as UTC,
// which shifts the day in timezones west of UTC.
function parseDateOnly(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

// Format a Date object to "YYYY-MM-DD" using local date components.
// This avoids timezone shifts that would occur with toISOString().
function toDateOnlyString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Parse a "YYYY-MM-DD" string into a Date at local midnight for the picker.
// Returns null if the string is empty or invalid.
function parseExpiryToPickerDate(value: string): Date | null {
  if (!value) return null;
  const match = value.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const [, y, m, d] = match;
  return new Date(Number(y), Number(m) - 1, Number(d));
}

function formatDate(value: string | null): string {
  if (!value) return '';
  return formatLocalDateOnly(value) ?? 'Date unavailable';
}

interface FormState {
  name: string;
  quantity: string;
  unit: string;
  expiry_date: string;
  notes: string;
  food_id: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  quantity: '1',
  unit: 'pcs',
  expiry_date: '',
  notes: '',
  food_id: '',
};

interface InventoryScreenProps {
  onBack: () => void;
  embedded?: boolean;
  syncedInventory?: InventoryItem[] | null;
}

export const InventoryScreen: React.FC<InventoryScreenProps> = ({ onBack, embedded = false, syncedInventory = null }) => {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [pickerMode, setPickerMode] = useState<'date' | 'time'>('date');
  const [foodPickerOpen, setFoodPickerOpen] = useState(false);
  const [foodSearchQuery, setFoodSearchQuery] = useState('');
  const [foodSearchResults, setFoodSearchResults] = useState<Food[]>([]);
  const [foodSearchLoading, setFoodSearchLoading] = useState(false);
  const [foodSearchError, setFoodSearchError] = useState<string | null>(null);
  const [selectedFood, setSelectedFood] = useState<Pick<Food, 'id' | 'name' | 'serving_size' | 'serving_unit'> | null>(null);
  const inventoryRequests = useRef(new LatestRequestGate());
  const inventoryLoad = useRef(new SingleFlightRequest());
  const itemsRef = useRef(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const load = useCallback((isRefresh = false) => inventoryLoad.current.run(async () => {
    const request = inventoryRequests.current.begin();
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await getInventory();
      if (inventoryRequests.current.isCurrent(request)) {
        itemsRef.current = data;
        setItems(data);
      }
    } catch (e: any) {
      if (inventoryRequests.current.isCurrent(request)) {
        setError(itemsRef.current.length > 0
          ? 'Inventory could not be refreshed. Your current items are still shown.'
          : 'Inventory could not be loaded. Check your connection and retry.');
      }
    } finally {
      if (inventoryRequests.current.isCurrent(request)) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }), []);

  useEffect(() => {
    load();
    return () => inventoryRequests.current.invalidate();
  }, [load]);

  useEffect(() => {
    if (syncedInventory === null) return;
    inventoryRequests.current.invalidate();
    itemsRef.current = syncedInventory;
    setItems(syncedInventory);
    setError(null);
    setLoading(false);
    setRefreshing(false);
  }, [syncedInventory]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setSelectedFood(null);
    setShowDatePicker(false);
    setModalOpen(true);
  };

  const openEdit = (item: InventoryItem) => {
    setEditing(item);
    setForm({
      name: item.name,
      quantity: String(item.quantity),
      unit: item.unit,
      expiry_date: item.expiry_date || '',
      notes: item.notes || '',
      food_id: item.food_id ? String(item.food_id) : '',
    });
    setSelectedFood(item.food_id && item.food_name
      ? {
          id: item.food_id,
          name: item.food_name,
          serving_size: item.food_serving_size ?? 0,
          serving_unit: item.food_serving_unit ?? '',
        }
      : null);
    setShowDatePicker(false);
    setModalOpen(true);
  };

  const openDatePicker = () => {
    setPickerMode('date');
    setShowDatePicker(true);
  };

  const handleDatePickerChange = (
    _event: DateTimePickerChangeEvent,
    date: Date,
  ) => {
    setForm({ ...form, expiry_date: toDateOnlyString(date) });
    setShowDatePicker(false);
  };

  const handleDatePickerDismiss = () => {
    setShowDatePicker(false);
  };

  const clearExpiryDate = () => {
    setForm({ ...form, expiry_date: '' });
  };

  const searchFoodOptions = async () => {
    const query = foodSearchQuery.trim();
    if (query.length < 2) {
      setFoodSearchError('Enter at least two characters to search.');
      setFoodSearchResults([]);
      return;
    }
    setFoodSearchLoading(true);
    setFoodSearchError(null);
    try {
      const result = await foodClient.searchFoods(query, undefined, 30, 0);
      setFoodSearchResults(result.foods);
    } catch (e: any) {
      setFoodSearchError(e?.message || 'Failed to search foods.');
    } finally {
      setFoodSearchLoading(false);
    }
  };

  const selectFood = (food: Food) => {
    setForm((current) => ({ ...current, food_id: String(food.id) }));
    setSelectedFood({
      id: food.id,
      name: food.name,
      serving_size: food.serving_size,
      serving_unit: food.serving_unit,
    });
    setFoodPickerOpen(false);
  };

  const buildInput = (): InventoryItemInput => ({
    name: form.name.trim(),
    quantity: Number(form.quantity),
    unit: form.unit.trim() || 'pcs',
    expiry_date: form.expiry_date.trim() || null,
    notes: form.notes.trim() || null,
    food_id: form.food_id.trim() ? Number(form.food_id) : null,
  });

  const handleSave = async () => {
    if (!form.name.trim()) {
      Alert.alert('Error', 'Name is required.');
      return;
    }
    const quantity = Number(form.quantity);
    if (form.quantity.trim() === '' || !Number.isFinite(quantity) || quantity < 0) {
      Alert.alert('Error', 'Quantity must be a number greater than or equal to 0.');
      return;
    }
    setSaving(true);
    try {
      const input = buildInput();
      if (editing) {
        await updateInventoryItem(editing.id, input);
      } else {
        await createInventoryItem(input);
      }
      setModalOpen(false);
      await load();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to save item.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteInventoryItem(deleteTarget.id);
      setDeleteTarget(null);
      await load();
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Failed to delete item.');
    }
  };

  const renderItem = ({ item }: { item: InventoryItem }) => {
    const status = getStatus(item);
    const meta = STATUS_META[status];
    return (
      <View style={styles.card}>
        <View
          style={styles.cardDetails}
          accessible
          accessibilityRole="text"
          accessibilityLabel={createInventoryAccessibleLabel(
            item.name,
            item.quantity,
            item.unit,
            meta.label,
            item.expiry_date ? formatDate(item.expiry_date) : null,
            item.notes,
          )}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.itemName}>{item.name}</Text>
            <View style={[styles.badge, { backgroundColor: meta.background }]}>
              <Text style={[styles.badgeText, { color: meta.color }]}>{meta.label}</Text>
            </View>
          </View>
          <Text style={styles.itemMeta}>
            <Text style={styles.itemQuantityValue}>{item.quantity}</Text>
            <Text style={styles.itemQuantityUnit}> {item.unit}</Text>
            {item.expiry_date ? ` · Expires ${formatDate(item.expiry_date)}` : ''}
          </Text>
          {item.notes ? <Text style={styles.itemNotes}>{item.notes}</Text> : null}
        </View>
        <View style={styles.cardActions}>
          <Pressable
            style={styles.editBtn}
            onPress={() => openEdit(item)}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${item.name}`}
          >
            <Text style={styles.editBtnText}>Edit</Text>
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
      </View>
    );
  };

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
        <Text style={styles.title} accessibilityRole="header">Inventory</Text>
        <Pressable style={styles.headerAction} onPress={openCreate} accessibilityRole="button" accessibilityLabel="Add inventory item">
          <Text style={styles.headerActionText}>+ Add Item</Text>
        </Pressable>
      </View>
      <FlatList
        data={items}
        keyExtractor={(it) => String(it.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />
        }
        ListEmptyComponent={
          listPresentation === 'loading' ? (
            <LoadingState label="Loading inventory…" style={styles.spinner} />
          ) : listPresentation === 'empty' ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No inventory items</Text>
              <Text style={styles.emptyText}>Tap "Add Item" to get started.</Text>
            </View>
          ) : null
        }
        ListHeaderComponent={
          error ? (
            <View accessibilityLiveRegion="polite">
              <StatePanel
                kind="error"
                title={items.length ? 'Inventory refresh failed' : 'Inventory unavailable'}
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

      <Modal visible={modalOpen} animationType="slide" transparent onRequestClose={() => {
        if (showDatePicker) setShowDatePicker(false);
        else setModalOpen(false);
      }}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            style={styles.keyboardAvoider}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <View style={styles.modalCard}>
              <ScrollView
                style={styles.formScroll}
                contentContainerStyle={styles.formScrollContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.modalTitle}>{editing ? 'Edit Item' : 'Add Item'}</Text>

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
                      accessibilityLabel="Quantity, required"
                      value={form.quantity}
                      onChangeText={(v) => setForm({ ...form, quantity: v })}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={styles.half}>
                    <Text style={styles.label}>Unit</Text>
                    <TextInput
                      style={styles.input}
                      accessibilityLabel="Unit, required"
                      value={form.unit}
                      onChangeText={(v) => setForm({ ...form, unit: v })}
                      placeholder="pcs, kg, L"
                    />
                  </View>
                </View>

                <Text style={styles.label}>Expiry Date</Text>
                <View style={styles.row}>
                  <Pressable
                    style={[styles.input, styles.dateInput, { flex: 1 }]}
                    onPress={openDatePicker}
                    accessibilityRole="button"
                    accessibilityLabel={`Expiry date${form.expiry_date ? `, ${formatDate(form.expiry_date)}` : ', not set'}`}
                    accessibilityHint="Opens the expiry date picker"
                  >
                    <Text style={form.expiry_date ? styles.dateValue : styles.datePlaceholder}>
                      {form.expiry_date ? formatDate(form.expiry_date) : 'Tap to select date'}
                    </Text>
                  </Pressable>
                  {form.expiry_date ? (
                    <Pressable
                      style={styles.clearBtn}
                      onPress={clearExpiryDate}
                      hitSlop={8}
                    >
                      <Text style={styles.clearBtnText}>Clear</Text>
                    </Pressable>
                  ) : null}
                </View>
                {showDatePicker ? (
                  <DateTimePicker
                    value={parseExpiryToPickerDate(form.expiry_date) || new Date()}
                    mode={pickerMode}
                    display="default"
                    onValueChange={handleDatePickerChange}
                    onDismiss={handleDatePickerDismiss}
                  />
                ) : null}

                <Text style={styles.label}>Food link (optional)</Text>
                {selectedFood ? (
                  <View>
                    <Text style={styles.selectedFoodText}>
                      {selectedFood.name} · serving {selectedFood.serving_size} {selectedFood.serving_unit}
                    </Text>
                    <Text style={styles.unitHelpText}>
                      Keep the inventory unit compatible with {selectedFood.serving_unit}. Unit aliases are accepted; quantities are not converted.
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.selectedFoodText}>No food linked. Free-text items are supported.</Text>
                )}
                <View style={styles.row}>
                  <Pressable style={styles.foodLinkButton} onPress={() => {
                    setFoodSearchQuery('');
                    setFoodSearchResults([]);
                    setFoodSearchError(null);
                    setFoodPickerOpen(true);
                  }} accessibilityRole="button" accessibilityLabel={selectedFood ? `Change linked food, ${selectedFood.name}` : 'Search foods, optional'}>
                    <Text style={styles.foodLinkButtonText}>{selectedFood ? 'Change Food' : 'Search Foods'}</Text>
                  </Pressable>
                  {selectedFood ? (
                    <Pressable style={styles.cancelBtn} onPress={() => {
                      setSelectedFood(null);
                      setForm((current) => ({ ...current, food_id: '' }));
                    }}>
                      <Text style={styles.cancelBtnText}>Clear Link</Text>
                    </Pressable>
                  ) : null}
                </View>

                <Text style={styles.label}>Notes</Text>
                <TextInput
                  style={[styles.input, styles.notesInput]}
                  accessibilityLabel="Notes, optional"
                  value={form.notes}
                  onChangeText={(v) => setForm({ ...form, notes: v })}
                  placeholder="Optional notes"
                  multiline
                />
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
                    {saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Item'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal visible={foodPickerOpen} animationType="slide" transparent onRequestClose={() => setFoodPickerOpen(false)}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView
            style={styles.keyboardAvoider}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <View style={styles.foodPickerCard}>
              <Text style={styles.modalTitle}>Link Inventory to Food</Text>
              <TextInput
                style={styles.input}
                accessibilityLabel="Search foods by name"
                value={foodSearchQuery}
                onChangeText={setFoodSearchQuery}
                placeholder="Search foods by name"
                onSubmitEditing={searchFoodOptions}
                returnKeyType="search"
              />
              <Pressable style={styles.foodLinkButton} onPress={searchFoodOptions} disabled={foodSearchLoading}>
                <Text style={styles.foodLinkButtonText}>{foodSearchLoading ? 'Searching…' : 'Search'}</Text>
              </Pressable>
              {foodSearchError ? <Text style={styles.errorText}>{foodSearchError}</Text> : null}
              <FlatList
                data={foodSearchResults}
                keyExtractor={(food) => String(food.id)}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => (
                  <Pressable style={styles.foodOption} onPress={() => selectFood(item)}>
                    <Text style={styles.foodOptionName}>{item.name}</Text>
                    <Text style={styles.foodOptionMeta}>{item.serving_size} {item.serving_unit} per serving</Text>
                  </Pressable>
                )}
                ListEmptyComponent={
                  foodSearchLoading ? <ActivityIndicator style={styles.spinner} /> : null
                }
              />
              <Pressable style={styles.cancelBtn} onPress={() => setFoodPickerOpen(false)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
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
    </View>
  );
};
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.screen, paddingVertical: spacing.sm, backgroundColor: colors.background, gap: spacing.sm },
  backButton: { color: colors.accent, fontFamily: fontFamilies.medium, fontSize: sizes.body, fontWeight: '600', marginRight: spacing.md, minHeight: 48, textAlignVertical: 'center' },
  title: { ...typography.pageTitle },
  listContent: { padding: spacing.screen, paddingBottom: 104 },
  spinner: { marginTop: 40 },
  errorText: { color: colors.error, fontFamily: fontFamilies.bold, fontSize: sizes.body },
  retryButton: { minHeight: 48, paddingHorizontal: spacing.md },
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.card, padding: spacing.sm, marginBottom: spacing.xs },
  cardDetails: { flex: 1, minWidth: 0, gap: spacing.xxs },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.xs },
  itemName: { fontFamily: fontFamilies.bold, fontSize: sizes.body, fontWeight: '700', color: colors.textPrimary, flex: 1, marginRight: spacing.sm },
  badge: { borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, fontWeight: '700' },
  itemMeta: { ...typography.secondary, fontFamily: fontFamilies.extraBold },
  itemQuantityValue: { ...typography.secondary, fontFamily: fontFamilies.bold, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  itemQuantityUnit: { ...typography.caption },
  itemNotes: { fontFamily: fontFamilies.extraBold, fontSize: sizes.caption, color: colors.textSecondary, marginTop: spacing.xs, fontStyle: 'italic' },
  editBtn: { alignSelf: 'center', paddingHorizontal: spacing.sm, minHeight: 48, justifyContent: 'center', borderRadius: radii.input, backgroundColor: colors.accentTint },
  editBtnText: { color: colors.accent, fontWeight: '700', fontFamily: fontFamilies.bold, fontSize: sizes.caption },
  deleteBtn: { alignSelf: 'center', paddingHorizontal: spacing.sm, minHeight: 48, justifyContent: 'center', borderRadius: radii.input, backgroundColor: colors.errorTint },
  deleteBtnText: { color: colors.error, fontWeight: '700', fontFamily: fontFamilies.bold, fontSize: sizes.caption },
  empty: { alignItems: 'center', marginTop: 60 },
  emptyTitle: { fontFamily: fontFamilies.bold, fontSize: sizes.sectionTitle, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
  emptyText: { fontFamily: fontFamilies.extraBold, fontSize: sizes.secondary, color: colors.textSecondary },
  headerAction: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.textPrimary },
  headerActionText: { color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, fontWeight: '700' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(18, 25, 24, 0.4)', justifyContent: 'flex-end' },
  keyboardAvoider: { flex: 1, justifyContent: 'flex-end' },
  modalCard: { backgroundColor: colors.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, padding: spacing.lg, maxHeight: '90%' },
  formScroll: { flexShrink: 1 },
  formScrollContent: { paddingBottom: spacing.sm },
  modalTitle: { fontFamily: fontFamilies.extraBold, fontSize: sizes.sectionTitle, fontWeight: '800', color: colors.textPrimary, marginBottom: spacing.md },
  label: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs, marginTop: spacing.md },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, minHeight: 48, paddingHorizontal: spacing.md, paddingVertical: 10, fontFamily: fontFamilies.bold, fontSize: sizes.body, color: colors.textPrimary, backgroundColor: colors.surface },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  foodLinkButton: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: 12, minHeight: 48, borderRadius: radii.input, backgroundColor: colors.accentTint },
  foodLinkButtonText: { color: colors.accent, fontWeight: '700', fontFamily: fontFamilies.bold },
  selectedFoodText: { color: colors.textSecondary, fontFamily: fontFamilies.bold, fontSize: sizes.secondary, marginBottom: spacing.sm },
  unitHelpText: { color: colors.textSecondary, fontFamily: fontFamilies.bold, fontSize: sizes.caption, marginBottom: spacing.sm },
  foodPickerCard: { backgroundColor: colors.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, padding: spacing.md, maxHeight: '90%', flex: 1 },
  foodOption: { paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  foodOptionName: { color: colors.textPrimary, fontFamily: fontFamilies.bold, fontSize: sizes.body, fontWeight: '700' },
  foodOptionMeta: { color: colors.textSecondary, fontFamily: fontFamilies.bold, fontSize: sizes.caption, marginTop: 3 },
  half: { flexGrow: 1, flexBasis: 120, minWidth: 120 },
  notesInput: { minHeight: 72, textAlignVertical: 'top' },
  dateInput: { justifyContent: 'center' },
  dateValue: { fontFamily: fontFamilies.extraBold, fontSize: sizes.body, color: colors.textPrimary },
  datePlaceholder: { fontFamily: fontFamilies.extraBold, fontSize: sizes.body, color: colors.textSecondary },
  clearBtn: { paddingHorizontal: spacing.md, paddingVertical: 10, minHeight: sizes.touchTarget, borderRadius: radii.input, backgroundColor: colors.errorTint, justifyContent: 'center' },
  clearBtnText: { color: colors.error, fontWeight: '700', fontFamily: fontFamilies.bold, fontSize: sizes.caption },
  modalActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
  cancelBtn: { paddingHorizontal: 20, paddingVertical: 12, minHeight: 48, borderRadius: radii.input, backgroundColor: colors.disabledSurface, justifyContent: 'center' },
  cancelBtnText: { color: colors.textPrimary, fontWeight: '700', fontFamily: fontFamilies.bold },
  saveBtn: { paddingHorizontal: 20, paddingVertical: 12, minHeight: 48, borderRadius: radii.input, backgroundColor: colors.textPrimary, justifyContent: 'center' },
  saveBtnText: { color: colors.inverseText, fontWeight: '700', fontFamily: fontFamilies.bold },
  confirmCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.card, padding: spacing.lg, margin: spacing.lg },
  confirmTitle: { fontFamily: fontFamilies.extraBold, fontSize: sizes.sectionTitle, fontWeight: '800', color: colors.textPrimary, marginBottom: spacing.sm },
  confirmText: { fontFamily: fontFamilies.bold, fontSize: sizes.secondary, color: colors.textSecondary, marginBottom: spacing.sm },
  deleteConfirmBtn: { paddingHorizontal: 20, paddingVertical: 12, minHeight: 48, borderRadius: radii.input, backgroundColor: colors.error, justifyContent: 'center' },
  deleteConfirmText: { color: colors.inverseText, fontWeight: '700', fontFamily: fontFamilies.bold },
});
