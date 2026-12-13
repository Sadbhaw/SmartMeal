import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { ApiRequestError } from "./authenticatedRequest";
import { personalizationClient } from "./personalizationClient";
import type { BodyMeasurement, MeasurementCreateRequest, MeasurementType, MeasurementUnit } from "./personalizationClientCore";
import { PrimaryButton, SecondaryButton, SectionHeader, Surface } from "./components";
import { colors, radii, sizes, spacing, typography } from "./theme";
import { createMeasurementSubmitGate, submitMeasurementWithReconciliation } from "./measurementSubmission";
import { correctionChainLeaves, correctionRelationships, formatMeasurementValue, latestByObservedAt, measurementLabels, measurementUnits, serializeUtcDateTime, validateMeasurementValue, validateUtcDateRange } from "./measurementPresentation";

const TYPES: MeasurementType[] = ["age", "height", "weight"];
type Draft = { type: MeasurementType; value: string; unit: MeasurementUnit; date: string; time: string };
const utcNowDraft = (): Pick<Draft, "date" | "time"> => {
  const iso = new Date().toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
};
const makeDraft = (type: MeasurementType = "weight"): Draft => ({ type, value: "", unit: measurementUnits[type][0]!, ...utcNowDraft() });
const fromMeasurement = (measurement: BodyMeasurement): Draft => ({
  type: measurement.measurement_type, value: String(measurement.value), unit: measurement.unit,
  date: measurement.observed_at.slice(0, 10), time: measurement.observed_at.slice(11, 16),
});

export const BodyMeasurementsSection: React.FC = () => {
  const [allHistory, setAllHistory] = useState<BodyMeasurement[]>([]);
  const [visibleHistory, setVisibleHistory] = useState<BodyMeasurement[]>([]);
  const [filterType, setFilterType] = useState<MeasurementType | "all">("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => makeDraft());
  const [correcting, setCorrecting] = useState<BodyMeasurement | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [unknownOutcomeReady, setUnknownOutcomeReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [unknownNeedsRefresh, setUnknownNeedsRefresh] = useState(false);
  const [pendingUnknownInput, setPendingUnknownInput] = useState<MeasurementCreateRequest | null>(null);
  const submitGate = useRef(createMeasurementSubmitGate()).current;

  const loadHistory = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setLoadError(null);
    try {
      const [complete, filtered] = await Promise.all([
        personalizationClient.listMeasurements(),
        personalizationClient.listMeasurements({ ...(filterType !== "all" ? { measurement_type: filterType } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) }),
      ]);
      setAllHistory(complete);
      setVisibleHistory(filtered);
      return complete;
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Measurements could not be loaded.");
      throw error;
    } finally { if (showLoading) setLoading(false); }
  }, [filterType, from, to]);

  useEffect(() => {
    let active = true;
    void personalizationClient.listMeasurements().then((rows) => {
      if (active) { setAllHistory(rows); setVisibleHistory(rows); }
    }).catch((error) => {
      if (active) setLoadError(error instanceof Error ? error.message : "Measurements could not be loaded.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const leaves = useMemo(() => correctionChainLeaves(allHistory), [allHistory]);
  const allRelationships = useMemo(() => correctionRelationships(allHistory), [allHistory]);
  const relationshipById = useMemo(() => new Map(allRelationships.map((item) => [item.measurement.id, item])), [allRelationships]);
  const latest = useMemo(() => Object.fromEntries(TYPES.map((type) => [type, latestByObservedAt(allHistory, type)])) as Record<MeasurementType, BodyMeasurement | null>, [allHistory]);
  const setType = (type: MeasurementType) => setDraft((current) => ({ ...current, type, unit: measurementUnits[type][0]! }));
  const startCorrection = (measurement: BodyMeasurement) => {
    setCorrecting(measurement); setDraft(fromMeasurement(measurement)); setFormError(null); setFormSuccess(null); setUnknownOutcomeReady(false); setSaved(false); setUnknownNeedsRefresh(false); setPendingUnknownInput(null);
  };
  const startCreate = () => {
    setCorrecting(null); setDraft(makeDraft()); setFormError(null); setFormSuccess(null); setUnknownOutcomeReady(false); setSaved(false); setUnknownNeedsRefresh(false); setPendingUnknownInput(null);
  };
  const isMatch = (row: BodyMeasurement, input: MeasurementCreateRequest) => row.measurement_type === input.measurement_type
    && row.value === input.value && row.unit === input.unit && row.observed_at === input.observed_at
    && (correcting ? row.corrects_measurement_id === correcting.id : row.corrects_measurement_id === null);

  const submit = async () => {
    if (saving || saved || !submitGate.acquire()) return;
    setFormError(null); setFormSuccess(null); setUnknownOutcomeReady(false); setUnknownNeedsRefresh(false); setPendingUnknownInput(null);
    const valueError = validateMeasurementValue(draft.type, draft.value, draft.unit);
    if (valueError) { setFormError(valueError); submitGate.release(); return; }
    const observedAt = serializeUtcDateTime(draft.date, draft.time);
    if (!observedAt) { setFormError("Enter a real UTC date and time in YYYY-MM-DD and HH:MM format."); submitGate.release(); return; }
    if (Date.parse(observedAt) > Date.now()) { setFormError("Future measurement times are not supported."); submitGate.release(); return; }
    const input: MeasurementCreateRequest = { measurement_type: draft.type, value: Number(draft.value), unit: draft.unit, observed_at: observedAt };
    setSaving(true); setSubmitting(true);
    try {
      const outcome = await submitMeasurementWithReconciliation(
        () => correcting ? personalizationClient.correctMeasurement(correcting.id, input) : personalizationClient.createMeasurement(input),
        async () => (await loadHistory(false)).some((row) => isMatch(row, input)),
      );
      if (outcome === "saved") {
        setSaved(true);
        try { await loadHistory(false); } catch { setFormSuccess("Saved successfully. History could not refresh; retry loading history to confirm it."); return; }
        setFormSuccess(correcting ? "Correction saved. The original remains in history." : "Measurement saved.");
        setCorrecting(null); setDraft(makeDraft());
      } else if (outcome === "unknown_not_found") {
        setFormError("The request outcome is unknown. History was refreshed and no matching record appeared. Review history before choosing whether to try again.");
        setUnknownOutcomeReady(true);
      } else {
        setFormError("The request outcome is unknown and history could not be refreshed. Retry history before submitting again.");
        setUnknownNeedsRefresh(true); setPendingUnknownInput(input);
      }
    } catch (error) {
      const apiMessage = error instanceof ApiRequestError
        ? `${error.status === 409 && correcting ? "This record may no longer be eligible for correction. History was refreshed. " : ""}${error.message}${error.details ? ` ${JSON.stringify(error.details)}` : ""}`
        : null;
      setFormError(apiMessage ?? (error instanceof Error ? error.message : "The measurement could not be saved."));
      if (error instanceof ApiRequestError && error.status === 409) {
        try { await loadHistory(false); } catch { /* keep conflict message and form values */ }
      }
    } finally { setSaving(false); setSubmitting(false); submitGate.release(); }
  };

  const applyFilters = async () => {
    const validation = validateUtcDateRange(from, to);
    if (validation) { setLoadError(validation); return; }
    await loadHistory();
  };

  const retryUnknownHistory = async () => {
    if (!pendingUnknownInput || saving) return;
    try {
      const refreshed = await loadHistory(false);
      if (refreshed.some((row) => isMatch(row, pendingUnknownInput))) {
        setSaved(true); setFormSuccess("The measurement was saved. Refreshed history confirms it; no repeat request was sent.");
        setCorrecting(null); setDraft(makeDraft()); setUnknownNeedsRefresh(false); setPendingUnknownInput(null);
      } else {
        setUnknownNeedsRefresh(false); setUnknownOutcomeReady(true);
        setFormError("History refreshed and no matching record appeared. Review history before choosing whether to try again.");
      }
    } catch { setFormError("History still could not be refreshed. Do not submit again until you can review the latest history."); }
  };

  return <View style={styles.wrap}>
    <SectionHeader title="Body measurements" actionLabel="Add" onAction={startCreate} />
    <Surface style={styles.card}>
      <Text style={styles.note}>Measurement history is separate from your profile and nutrition targets.</Text>
      <Text style={styles.subheading}>Latest observations</Text>
      {TYPES.map((type) => <View key={type} style={styles.latestRow}>
        <Text style={styles.label}>{measurementLabels[type]}</Text>
        {latest[type] ? <View style={styles.latestValue}><Text style={styles.value}>{formatMeasurementValue(latest[type]!)}</Text><Text style={styles.muted}>{new Date(latest[type]!.observed_at).toLocaleString()}</Text>{(() => { const relation = allRelationships.find((item) => item.measurement.id === latest[type]!.id); return relation?.correctedBy ? <Text style={styles.muted}>Corrected by record #{relation.correctedBy.id}</Text> : relation?.corrects ? <Text style={styles.muted}>Correction of record #{relation.corrects.id}</Text> : null; })()}</View> : <Text style={styles.muted}>No observation yet</Text>}
      </View>)}
      <Text style={styles.subheading}>History filters · dates use UTC</Text>
      <View style={styles.row}>{(["all", ...TYPES] as const).map((type) => <TouchableOpacity key={type} accessibilityRole="button" accessibilityState={{ selected: filterType === type }} onPress={() => setFilterType(type)} style={[styles.chip, filterType === type && styles.chipSelected]}><Text style={filterType === type ? styles.chipTextSelected : styles.chipText}>{type === "all" ? "All" : measurementLabels[type]}</Text></TouchableOpacity>)}</View>
      <View style={styles.row}><TextInput accessibilityLabel="From UTC date" style={[styles.input, styles.dateInput]} placeholder="From YYYY-MM-DD" value={from} onChangeText={setFrom} autoCapitalize="none" /><TextInput accessibilityLabel="To UTC date" style={[styles.input, styles.dateInput]} placeholder="To YYYY-MM-DD" value={to} onChangeText={setTo} autoCapitalize="none" /></View>
      <SecondaryButton label="Apply filters" onPress={() => void applyFilters()} />
      {loadError ? <Text accessibilityRole="alert" style={styles.error}>{loadError}</Text> : null}
      {loading ? <ActivityIndicator color={colors.accent} /> : loadError ? <SecondaryButton label="Retry loading measurements" onPress={() => void loadHistory().catch(() => undefined)} /> : visibleHistory.length === 0 ? <Text style={styles.muted}>No measurements match these filters.</Text> : null}
      {!loading ? visibleHistory.map((measurement) => { const { corrects, correctedBy } = relationshipById.get(measurement.id) ?? { corrects: null, correctedBy: null }; return <View key={measurement.id} style={styles.historyRow}>
        <View style={styles.historyMain}><Text style={styles.value}>{measurementLabels[measurement.measurement_type]} · {formatMeasurementValue(measurement)}</Text><Text style={styles.muted}>{new Date(measurement.observed_at).toLocaleString()} · recorded {new Date(measurement.created_at).toLocaleString()}</Text>
          {measurement.corrects_measurement_id !== null ? <Text style={styles.muted}>{corrects ? `Correction of record #${corrects.id}` : `Correction of record #${measurement.corrects_measurement_id}`}</Text> : null}
          {correctedBy ? <Text style={styles.muted}>Corrected by record #{correctedBy.id}</Text> : null}
        </View>
        {leaves.has(measurement.id) ? <TouchableOpacity accessibilityRole="button" onPress={() => startCorrection(measurement)} style={styles.correctButton}><Text style={styles.correctText}>Correct</Text></TouchableOpacity> : null}
      </View>; }) : null}
      <Text style={styles.note}>Correction adds a new history record and preserves the original. Only a confirmed current chain leaf can be corrected.</Text>
    </Surface>

    {(correcting || formSuccess || formError || submitting) ? <Surface style={styles.card}>
      <Text style={styles.subheading}>{correcting ? `Correct ${measurementLabels[correcting.measurement_type].toLowerCase()} record #${correcting.id}` : "Add measurement"}</Text>
      {correcting ? <Text style={styles.note}>The correction will be appended; the original record remains unchanged.</Text> : null}
      <Text style={styles.label}>Measurement type</Text>
      <View style={styles.row}>{TYPES.map((type) => <TouchableOpacity key={type} disabled={Boolean(correcting) || saving} onPress={() => setType(type)} style={[styles.chip, draft.type === type && styles.chipSelected]}><Text style={draft.type === type ? styles.chipTextSelected : styles.chipText}>{measurementLabels[type]}</Text></TouchableOpacity>)}</View>
      <Text style={styles.label}>Value</Text>
      <TextInput style={styles.input} accessibilityLabel="Measurement value" keyboardType={draft.type === "age" ? "number-pad" : "decimal-pad"} value={draft.value} onChangeText={(value) => setDraft((current) => ({ ...current, value }))} editable={!saving} />
      <Text style={styles.label}>Unit</Text>
      <View style={styles.row}>{measurementUnits[draft.type].map((unit) => <TouchableOpacity key={unit} disabled={saving} onPress={() => setDraft((current) => ({ ...current, unit }))} style={[styles.chip, draft.unit === unit && styles.chipSelected]}><Text style={draft.unit === unit ? styles.chipTextSelected : styles.chipText}>{unit}</Text></TouchableOpacity>)}</View>
      <Text style={styles.label}>Observation date (UTC)</Text><TextInput style={styles.input} accessibilityLabel="Observation UTC date" placeholder="YYYY-MM-DD" value={draft.date} onChangeText={(date) => setDraft((current) => ({ ...current, date }))} editable={!saving} />
      <Text style={styles.label}>Observation time (UTC)</Text><TextInput style={styles.input} accessibilityLabel="Observation UTC time" placeholder="HH:MM" value={draft.time} onChangeText={(time) => setDraft((current) => ({ ...current, time }))} editable={!saving} />
      {formError ? <Text accessibilityRole="alert" style={styles.error}>{formError}</Text> : null}
      {formSuccess ? <Text accessibilityRole="text" style={styles.success}>{formSuccess}</Text> : null}
      <PrimaryButton label={correcting ? "Save correction" : "Save measurement"} onPress={() => void submit()} loading={saving} disabled={saving || saved || unknownNeedsRefresh || (unknownOutcomeReady && !submitting)} />
      {unknownNeedsRefresh ? <SecondaryButton label="Retry history before deciding" onPress={() => void retryUnknownHistory()} disabled={saving} /> : null}
      {unknownOutcomeReady ? <SecondaryButton label="I reviewed history — try again" onPress={() => { setUnknownOutcomeReady(false); void submit(); }} disabled={saving} /> : null}
      <SecondaryButton label="Cancel" onPress={() => { setCorrecting(null); setFormError(null); setFormSuccess(null); setUnknownOutcomeReady(false); setSaved(false); setUnknownNeedsRefresh(false); setPendingUnknownInput(null); }} disabled={saving} />
    </Surface> : null}
  </View>;
};

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, marginBottom: spacing.md }, card: { gap: spacing.sm }, note: { ...typography.secondary },
  subheading: { ...typography.cardTitle }, label: { ...typography.caption, color: colors.textPrimary }, muted: { ...typography.secondary, color: colors.textSecondary },
  latestRow: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider, paddingVertical: spacing.xs }, latestValue: { alignItems: "flex-end", flexShrink: 1 },
  value: { ...typography.body, fontFamily: "CabinetGrotesk-Bold", color: colors.textPrimary }, row: { flexDirection: "row", gap: spacing.xs, flexWrap: "wrap" },
  chip: { minHeight: sizes.touchTarget, justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, paddingHorizontal: spacing.md, backgroundColor: colors.surface }, chipSelected: { borderColor: colors.accent, backgroundColor: colors.accentTint }, chipText: { ...typography.secondary }, chipTextSelected: { ...typography.secondary, color: colors.accent },
  input: { minHeight: sizes.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, paddingHorizontal: spacing.md, color: colors.textPrimary, backgroundColor: colors.surface, fontFamily: "CabinetGrotesk-Medium" }, dateInput: { flex: 1, minWidth: 135 },
  historyRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider, paddingVertical: spacing.sm }, historyMain: { flex: 1, gap: spacing.xxs }, correctButton: { minHeight: sizes.touchTarget, justifyContent: "center", paddingHorizontal: spacing.sm }, correctText: { ...typography.secondary, color: colors.accent }, error: { ...typography.secondary, color: colors.error }, success: { ...typography.secondary, color: colors.success },
});
