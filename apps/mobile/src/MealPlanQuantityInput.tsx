import React from "react";
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { formatFoodQuantity, QuantityMode, supportsFoodUnitQuantity } from "./servingQuantity";
import { colors, fontFamilies, radii, sizes, spacing, typography } from "./theme";

interface MealPlanQuantityInputProps {
  hint?: string;
  servingUnit: string;
  servingSize: number;
  mode: QuantityMode;
  servingsValue: string;
  foodQuantityValue: string;
  onModeChange: (mode: QuantityMode) => void;
  onServingsChange: (value: string) => void;
  onFoodQuantityChange: (value: string) => void;
}

export const MealPlanQuantityInput: React.FC<MealPlanQuantityInputProps> = ({
  servingUnit, servingSize, mode, servingsValue, foodQuantityValue,
  onModeChange, onServingsChange, onFoodQuantityChange, hint,
}) => {
  const foodUnit = supportsFoodUnitQuantity({ serving_unit: servingUnit });
  return (
    <>
      {foodUnit ? (
        <View style={styles.quantityModes} accessibilityRole="tablist">
          {(["servings", "food-unit"] as const).map((option) => {
            const selected = mode === option;
            return <TouchableOpacity key={option} onPress={() => onModeChange(option)} accessibilityRole="tab" accessibilityState={{ selected }} style={[styles.quantityMode, selected && styles.quantityModeSelected]}><Text style={[styles.quantityModeText, selected && styles.quantityModeTextSelected]}>{option === "servings" ? "Servings" : servingUnit}</Text></TouchableOpacity>;
          })}
        </View>
      ) : null}
      <Text style={styles.quantityLabel}>{mode === "servings" ? "Servings" : `Quantity (${servingUnit})`}</Text>
      <TextInput
        style={styles.quantityInput}
        value={mode === "servings" ? servingsValue : foodQuantityValue}
        onChangeText={mode === "servings" ? onServingsChange : onFoodQuantityChange}
        keyboardType="decimal-pad"
        placeholder="1"
        accessibilityLabel={mode === "servings" ? "Servings" : `Quantity in ${servingUnit}`}
      />
      {hint !== undefined ? <Text style={styles.quantityHint}>{hint}</Text> : foodUnit && mode === "servings" && servingSize > 0 ? <Text style={styles.quantityHint}>1 serving = {formatFoodQuantity(servingSize)} {servingUnit}</Text> : null}
      {hint === undefined && foodUnit && mode === "food-unit" ? <Text style={styles.quantityHint}>Equivalent to {Number.isFinite(Number(foodQuantityValue)) && Number(foodQuantityValue) > 0 && servingSize > 0 ? formatFoodQuantity(Number(foodQuantityValue) / servingSize) : "—"} servings</Text> : null}
    </>
  );
};

const styles = StyleSheet.create({
  quantityModes: { flexDirection: "row", gap: spacing.xs, marginBottom: spacing.xs },
  quantityMode: { minHeight: sizes.touchTarget, justifyContent: "center", borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, paddingHorizontal: spacing.md, backgroundColor: colors.surface },
  quantityModeSelected: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  quantityModeText: { color: colors.textSecondary, fontFamily: fontFamilies.medium, fontSize: sizes.secondary, lineHeight: sizes.secondaryLine, fontWeight: "600" },
  quantityModeTextSelected: { color: colors.accent, fontWeight: "700" },
  quantityLabel: { ...typography.secondary, color: colors.textPrimary, fontWeight: "700", marginBottom: spacing.xxs },
  quantityInput: { minHeight: sizes.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, paddingHorizontal: spacing.md, fontFamily: fontFamilies.bold, fontSize: sizes.body, color: colors.textPrimary, marginBottom: spacing.xs, backgroundColor: colors.surface },
  quantityHint: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs },
});
