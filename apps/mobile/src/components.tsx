import React from "react";
import {
  ActivityIndicator,
  Animated,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  TouchableOpacity,
  View,
  ViewStyle,
} from "react-native";
import { fontFamilies, colors, radii, sizes, spacing, typography } from "./theme";
import { formatNutritionNumber } from "./formatNutritionNumber";

export const ScreenFrame: React.FC<React.PropsWithChildren<{ style?: StyleProp<ViewStyle> }>> = ({ children, style }) => (
  <View style={[styles.screenFrame, style]}>{children}</View>
);

export const ScreenScroll: React.FC<React.PropsWithChildren<ScrollViewProps>> = ({ children, contentContainerStyle, ...props }) => (
  <ScrollView
    {...props}
    style={[styles.screenFrame, props.style]}
    contentContainerStyle={[styles.screenContent, contentContainerStyle]}
    showsVerticalScrollIndicator={false}
  >
    {children}
  </ScrollView>
);

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}> = ({ title, subtitle, action, style }) => (
  <View style={[styles.pageHeader, style]}>
    <View style={styles.headerText}>
      <Text style={typography.pageTitle} accessibilityRole="header">{title}</Text>
      {subtitle ? <Text style={[typography.secondary, styles.headerSubtitle]}>{subtitle}</Text> : null}
    </View>
    {action}
  </View>
);

export const SectionHeader: React.FC<{
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}> = ({ title, actionLabel, onAction, style }) => (
  <View style={[styles.sectionHeader, style]}>
    <Text style={[typography.sectionTitle, { flexShrink: 1 }]} accessibilityRole="header">{title}</Text>
    {actionLabel && onAction ? (
      <TouchableOpacity onPress={onAction} style={styles.textAction} accessibilityRole="button">
        <Text style={styles.textActionLabel}>{actionLabel}</Text>
      </TouchableOpacity>
    ) : null}
  </View>
);

export const Surface: React.FC<React.PropsWithChildren<{
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  accessibilityLabel?: string;
}>> = ({ children, style, padded = true, accessibilityLabel }) => (
  <View
    accessibilityLabel={accessibilityLabel}
    style={[styles.surface, padded && styles.surfacePadded, style]}
  >
    {children}
  </View>
);

type ActionButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  labelStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
};

export const PrimaryButton: React.FC<ActionButtonProps> = ({
  label, onPress, disabled = false, loading = false, style, labelStyle, accessibilityLabel,
}) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel ?? label}
    accessibilityState={{ disabled: disabled || loading, busy: loading }}
    activeOpacity={0.82}
    disabled={disabled || loading}
    onPress={onPress}
    style={[styles.primaryButton, (disabled || loading) && styles.buttonDisabled, style]}
  >
    {loading ? <ActivityIndicator color={colors.inverseText} /> : <Text style={[styles.primaryButtonLabel, labelStyle]}>{label}</Text>}
  </TouchableOpacity>
);

export const SecondaryButton: React.FC<ActionButtonProps> = ({
  label, onPress, disabled = false, loading = false, style, labelStyle, accessibilityLabel,
}) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel ?? label}
    accessibilityState={{ disabled: disabled || loading, busy: loading }}
    activeOpacity={0.78}
    disabled={disabled || loading}
    onPress={onPress}
    style={[styles.secondaryButton, (disabled || loading) && styles.secondaryDisabled, style]}
  >
    {loading ? <ActivityIndicator color={colors.accent} /> : <Text style={[styles.secondaryButtonLabel, labelStyle]}>{label}</Text>}
  </TouchableOpacity>
);

export type AppIconName = "home" | "meals" | "plan" | "groceries" | "profile" | "plus" | "back" | "search" | "check";
export type AppTabName = "home" | "meals" | "plan" | "groceries" | "profile";

/** Small, dependency-free line icons with a shared stroke weight and bounding box. */
export const AppIcon: React.FC<{ name: AppIconName; color?: string; size?: number }> = ({
  name, color = colors.textPrimary, size = sizes.icon,
}) => {
  const stroke = Math.max(1.7, size / 12);
  const common: ViewStyle = { borderColor: color, borderWidth: stroke };

  if (name === "home") {
    return (
      <View accessible={false} style={{ width: size, height: size }}>
        <View style={{ position: "absolute", left: size * .18, top: size * .4, width: size * .64, height: size * .5, borderLeftWidth: stroke, borderRightWidth: stroke, borderBottomWidth: stroke, borderColor: color, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 }} />
        <View style={{ position: "absolute", left: size * .24, top: size * .11, width: size * .52, height: size * .52, borderLeftWidth: stroke, borderTopWidth: stroke, borderColor: color, transform: [{ rotate: "45deg" }] }} />
        <View style={{ position: "absolute", left: size * .43, top: size * .62, width: size * .14, height: size * .28, backgroundColor: color, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
      </View>
    );
  }

  if (name === "meals") {
    return (
      <View accessible={false} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <View style={[common, { width: size * .82, height: size * .82, borderRadius: size, alignItems: "center", justifyContent: "center" }]}>
          <View style={{ width: size * .52, height: size * .52, borderColor: color, borderWidth: stroke, borderRadius: size }} />
        </View>
      </View>
    );
  }

  if (name === "plan") {
    return (
      <View accessible={false} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <View style={[common, { width: size * .72, height: size * .82, borderRadius: 4, paddingTop: size * .27, paddingHorizontal: size * .12, gap: size * .1 }]}>
          <View style={{ height: stroke, backgroundColor: color }} />
          <View style={{ height: stroke, backgroundColor: color, width: "72%" }} />
          <View style={{ height: stroke, backgroundColor: color, width: "84%" }} />
        </View>
        <View style={{ position: "absolute", top: size * .1, width: size * .34, height: stroke * 1.4, backgroundColor: color, borderRadius: 2 }} />
      </View>
    );
  }

  if (name === "groceries") {
    return (
      <View accessible={false} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <View style={{ position: "absolute", top: size * .17, width: size * .34, height: size * .3, borderTopLeftRadius: size, borderTopRightRadius: size, borderWidth: stroke, borderBottomWidth: 0, borderColor: color }} />
        <View style={[common, { position: "absolute", top: size * .38, width: size * .78, height: size * .52, borderBottomLeftRadius: 5, borderBottomRightRadius: 5, borderTopLeftRadius: 2, borderTopRightRadius: 2 }]} />
      </View>
    );
  }

  if (name === "profile") {
    return (
      <View accessible={false} style={{ width: size, height: size, alignItems: "center" }}>
        <View style={[common, { width: size * .36, height: size * .36, borderRadius: size, marginTop: size * .08 }]} />
        <View style={[common, { width: size * .68, height: size * .36, borderTopLeftRadius: size, borderTopRightRadius: size, borderBottomWidth: 0, position: "absolute", bottom: size * .06 }]} />
      </View>
    );
  }

  if (name === "plus") {
    return (
      <View accessible={false} style={[common, { width: size, height: size, borderRadius: size, alignItems: "center", justifyContent: "center" }]}>
        <View style={{ position: "absolute", width: size * .48, height: stroke, backgroundColor: color }} />
        <View style={{ position: "absolute", width: stroke, height: size * .48, backgroundColor: color }} />
      </View>
    );
  }

  if (name === "back") {
    return (
      <View accessible={false} style={{ width: size, height: size, justifyContent: "center", paddingLeft: size * .18 }}>
        <View style={{ position: "absolute", left: size * .12, width: size * .7, height: stroke, backgroundColor: color }} />
        <View style={{ position: "absolute", left: size * .12, width: size * .44, height: size * .44, borderLeftWidth: stroke, borderBottomWidth: stroke, borderColor: color, transform: [{ rotate: "45deg" }] }} />
      </View>
    );
  }

  if (name === "search") {
    return (
      <View accessible={false} style={{ width: size, height: size }}>
        <View style={[common, { position: "absolute", left: size * .08, top: size * .08, width: size * .58, height: size * .58, borderRadius: size }]} />
        <View style={{ position: "absolute", width: size * .4, height: stroke, backgroundColor: color, right: size * .02, bottom: size * .16, transform: [{ rotate: "45deg" }] }} />
      </View>
    );
  }

  return (
    <View accessible={false} style={[common, { width: size, height: size, borderRadius: size, alignItems: "center", justifyContent: "center" }]}>
      <View style={{ width: size * .42, height: size * .22, borderLeftWidth: stroke, borderBottomWidth: stroke, borderColor: color, transform: [{ rotate: "-45deg" }, { translateY: -size * .04 }] }} />
    </View>
  );
};

export function AddFoodButton({ meal, onPress }: { meal: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.addFood} accessibilityRole="button"
      accessibilityLabel={`Add food to ${meal.toLowerCase()}`} activeOpacity={0.72} onPress={onPress}>
      <AppIcon name="plus" color={colors.accent} size={20} />
      <Text style={styles.addFoodLabel}>Add food</Text>
    </TouchableOpacity>
  );
}

export const IconButton: React.FC<{
  icon: AppIconName;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}> = ({ icon, label, onPress, style }) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    style={[styles.iconButton, style]}
  >
    <AppIcon name={icon} color={colors.textPrimary} />
  </TouchableOpacity>
);

const tabItems: Array<{ name: AppTabName; label: string; icon: AppIconName }> = [
  { name: "home", label: "Home", icon: "home" },
  { name: "meals", label: "Meals", icon: "meals" },
  { name: "plan", label: "Plan", icon: "plan" },
  { name: "groceries", label: "Groceries", icon: "groceries" },
  { name: "profile", label: "Profile", icon: "profile" },
];

export const BottomNavigation: React.FC<{
  selected: AppTabName;
  onSelect: (tab: AppTabName) => void;
}> = ({ selected, onSelect }) => {
  const [width, setWidth] = React.useState(0);
  const itemWidth = Math.max(0, (width - spacing.xxs * 2) / tabItems.length);
  const indicatorX = React.useRef(new Animated.Value(tabItems.findIndex((item) => item.name === selected) * itemWidth)).current;
  React.useEffect(() => {
    Animated.spring(indicatorX, { toValue: tabItems.findIndex((item) => item.name === selected) * itemWidth, useNativeDriver: true, speed: 24, bounciness: 2 }).start();
  }, [selected, itemWidth, indicatorX]);
  return (
  <View style={styles.bottomNavigationOuter}>
  <View style={styles.bottomNavigation} onLayout={event => setWidth(event.nativeEvent.layout.width)} accessibilityRole="tablist">
    <Animated.View pointerEvents="none" style={[styles.tabSelectionPill, { width: itemWidth, transform: [{ translateX: indicatorX }] }]} />
    {tabItems.map((item) => {
      const isSelected = selected === item.name;
      return (
        <TouchableOpacity
          key={item.name}
          accessibilityRole="tab"
          accessibilityLabel={item.label}
          accessibilityState={{ selected: isSelected }}
          onPress={() => onSelect(item.name)}
          style={styles.tabItem}
        >
          <AppIcon name={item.icon} size={24} color={isSelected ? colors.accent : colors.textSecondary} />
          <Text style={[styles.tabLabel, isSelected ? styles.tabLabelSelected : styles.tabLabelUnselected]}>
            {item.label}
          </Text>
        </TouchableOpacity>
      );
    })}
  </View>
  </View>
  );
};

export const ProgressBar: React.FC<{
  value: number | null | undefined;
  target: number | null | undefined;
  color?: string;
  accessibilityLabel: string;
}> = ({ value, target, color = colors.accent, accessibilityLabel }) => {
  if (typeof value !== "number" || !Number.isFinite(value) || typeof target !== "number" || !Number.isFinite(target) || target <= 0) {
    return null;
  }
  const fraction = Math.max(0, Math.min(1, value / target));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: target, now: Math.max(0, Math.min(value, target)) }}
      style={styles.progressTrack}
    >
      <View style={[styles.progressFill, { width: `${fraction * 100}%`, backgroundColor: color }]} />
    </View>
  );
};

export const NutritionMetric: React.FC<{
  label: string;
  value: string | number | null | undefined;
  target?: string | number | null;
  unit?: string;
  progressValue?: number | null;
  progressTarget?: number | null;
  style?: StyleProp<ViewStyle>;
}> = ({ label, value, target, unit = "", progressValue, progressTarget, style }) => {
  const available = value !== null && value !== undefined && value !== "";
  return (
    <View style={[styles.nutritionMetric, style]}>
      <Text style={typography.caption}>{label}</Text>
      <Text style={styles.metricValue}>{available ? `${value}${unit}` : "—"}</Text>
      {target !== undefined && target !== null ? (
        <Text style={styles.metricTarget}>of {formatNutritionNumber(target)}{unit}</Text>
      ) : null}
      {progressValue !== undefined ? (
        <ProgressBar value={progressValue} target={progressTarget} accessibilityLabel={`${label} progress`} />
      ) : null}
    </View>
  );
};

export const StatePanel: React.FC<{
  kind: "empty" | "error" | "success";
  title: string;
  message?: string;
  action?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}> = ({ kind, title, message, action, style }) => (
  <View style={[styles.statePanel, stateStyles[kind], style]}>
    <Text accessibilityRole={kind === "error" ? "alert" : "header"} style={styles.stateTitle}>{title}</Text>
    {message ? <Text style={styles.stateMessage}>{message}</Text> : null}
    {action ? <View style={styles.stateAction}>{action}</View> : null}
  </View>
);

export const LoadingState: React.FC<{ label?: string; style?: StyleProp<ViewStyle> }> = ({
  label = "Loading…", style,
}) => (
  <View accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLabel={label} style={[styles.loadingState, style]}>
    <ActivityIndicator color={colors.accent} />
    <Text style={styles.loadingLabel}>{label}</Text>
  </View>
);

const stateStyles = StyleSheet.create({
  empty: { backgroundColor: colors.surface, borderColor: colors.border },
  error: { backgroundColor: colors.errorTint, borderColor: colors.error },
  success: { backgroundColor: colors.successTint, borderColor: colors.success },
});

const styles = StyleSheet.create({
  screenFrame: { flex: 1, backgroundColor: colors.background },
  screenContent: { paddingHorizontal: spacing.screen, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.lg },
  pageHeader: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  headerText: { flex: 1 },
  headerSubtitle: { marginTop: spacing.xxs },
  sectionHeader: { flexWrap: "wrap", minHeight: 32, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  textAction: { minHeight: sizes.touchTarget, justifyContent: "center", paddingHorizontal: spacing.xs },
  textActionLabel: { fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, color: colors.accent, fontWeight: "700" },
  surface: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.card },
  surfacePadded: { padding: spacing.md },
  addFood: { minHeight: sizes.touchTarget, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: spacing.xxs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radii.pill,
    backgroundColor: colors.accentTint, borderColor: colors.accent, borderWidth: 1 },
  addFoodLabel: { ...typography.secondary, color: colors.accent, fontFamily: fontFamilies.bold, flexShrink: 1 },
  primaryButton: { minHeight: sizes.buttonHeight, borderRadius: radii.control, backgroundColor: colors.textPrimary, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg },
  primaryButtonLabel: { textAlign: "center", flexShrink: 1, color: colors.inverseText, fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, fontWeight: "700" },
  buttonDisabled: { backgroundColor: colors.textSecondary, opacity: 0.78 },
  secondaryButton: { minHeight: sizes.secondaryButtonHeight, borderRadius: radii.control, borderWidth: 1.5, borderColor: colors.accent, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md },
  secondaryButtonLabel: { textAlign: "center", flexShrink: 1, color: colors.accent, fontFamily: fontFamilies.bold, fontSize: sizes.body, lineHeight: sizes.bodyLine, fontWeight: "700" },
  secondaryDisabled: { backgroundColor: colors.disabledSurface, borderColor: colors.border },
  iconButton: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: "center", justifyContent: "center", borderRadius: radii.pill },
  progressTrack: { height: sizes.progressHeight, backgroundColor: colors.track, borderRadius: radii.pill, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: radii.pill },
  nutritionMetric: { flexGrow: 1, flexBasis: 78, gap: spacing.xxs },
  metricValue: { fontFamily: fontFamilies.bold, fontSize: sizes.macroValue, lineHeight: sizes.macroValueLine, fontWeight: "800", color: colors.textPrimary, fontVariant: ["tabular-nums"] },
  metricTarget: { fontFamily: fontFamilies.medium, fontSize: sizes.caption, lineHeight: sizes.captionLine, fontWeight: "500", color: colors.textSecondary },
  statePanel: { borderWidth: 1, borderRadius: radii.card, padding: spacing.md, gap: spacing.xs },
  stateTitle: { ...typography.cardTitle },
  stateMessage: { ...typography.secondary },
  stateAction: { marginTop: spacing.xs, alignSelf: "flex-start" },
  loadingState: { minHeight: 72, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: spacing.sm },
  loadingLabel: { flexShrink: 1, ...typography.secondary },
  bottomNavigationOuter: { height: sizes.tabBarContentHeight + spacing.sm, paddingHorizontal: spacing.sm, paddingTop: spacing.xxs, paddingBottom: spacing.xs, justifyContent: "center" },
  bottomNavigation: { height: sizes.tabBarContentHeight, flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderRadius: radii.pill, padding: spacing.xxs, position: "relative", shadowColor: "#0B3029", shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 5 },
  tabSelectionPill: { position: "absolute", left: spacing.xxs, top: spacing.xxs, bottom: spacing.xxs, borderRadius: radii.pill, backgroundColor: colors.accentTint },
  tabItem: { flex: 1, minWidth: 0, minHeight: sizes.touchTarget, height: sizes.tabBarContentHeight - spacing.xs * 2, alignItems: "center", justifyContent: "center", gap: 0, zIndex: 1 },
  tabLabel: { fontFamily: fontFamilies.bold, fontSize: sizes.caption, lineHeight: sizes.captionLine, textAlign: "center", includeFontPadding: false },
  tabLabelSelected: { fontFamily: fontFamilies.bold, color: colors.accent, fontWeight: "700" },
  tabLabelUnselected: { fontFamily: fontFamilies.medium, color: colors.textSecondary, fontWeight: "500" },
});
