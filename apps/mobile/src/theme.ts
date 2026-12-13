import { TextStyle } from "react-native";

/** Shared visual tokens for the SmartMeal mobile application. */
export const colors = {
  background: "#F6F7F8",
  surface: "#FFFFFF",
  textPrimary: "#17191A",
  textSecondary: "#62696B",
  textMuted: "#858C8E",
  accent: "#007A63",
  accentTint: "#E5F8F3",
  border: "#DCE1E2",
  divider: "#E8EBEC",
  track: "#E3E7E8",
  success: "#176B4D",
  successTint: "#E8F5EF",
  warning: "#8A5700",
  warningTint: "#FFF4D8",
  error: "#A83232",
  errorTint: "#FDECEC",
  disabledSurface: "#EEF0F1",
  inverseText: "#FFFFFF",
} as const;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  screen: 20,
} as const;

export const radii = {
  input: 12,
  control: 16,
  card: 20,
  pill: 999,
} as const;

export const sizes = {
  pageTitle: 32,
  pageTitleLine: 38,
  sectionTitle: 24,
  sectionTitleLine: 30,
  cardTitle: 18,
  cardTitleLine: 24,
  body: 16,
  bodyLine: 24,
  secondary: 14,
  secondaryLine: 20,
  caption: 12,
  captionLine: 16,
  nutritionValue: 32,
  nutritionValueLine: 38,
  macroValue: 18,
  macroValueLine: 24,
  buttonHeight: 52,
  secondaryButtonHeight: 48,
  inputHeight: 52,
  touchTarget: 48,
  icon: 24,
  tabBarContentHeight: 78,
  progressHeight: 8,
} as const;

/** Font family names registered by Expo before the app shell is rendered. */
export const fontFamilies = {
  regular: "CabinetGrotesk-Regular",
  medium: "CabinetGrotesk-Medium",
  bold: "CabinetGrotesk-Bold",
  extraBold: "CabinetGrotesk-Extrabold",
} as const;

/** Android system bar fallback in dp; status bar uses the runtime-reported height. */
export const systemInsets = {
  androidNavigationBar: 24,
} as const;

export const typography: Record<string, TextStyle> = {
  pageTitle: {
    fontFamily: fontFamilies.extraBold,
    fontSize: sizes.pageTitle,
    lineHeight: sizes.pageTitleLine,
    fontWeight: "800",
    letterSpacing: -0.6,
    color: colors.textPrimary,
  },
  sectionTitle: {
    fontFamily: fontFamilies.bold,
    fontSize: sizes.sectionTitle,
    lineHeight: sizes.sectionTitleLine,
    fontWeight: "800",
    letterSpacing: -0.3,
    color: colors.textPrimary,
  },
  cardTitle: {
    fontFamily: fontFamilies.bold,
    fontSize: sizes.cardTitle,
    lineHeight: sizes.cardTitleLine,
    fontWeight: "800",
    letterSpacing: -0.15,
    color: colors.textPrimary,
  },
  body: {
    fontFamily: fontFamilies.regular,
    fontSize: sizes.body,
    lineHeight: sizes.bodyLine,
    fontWeight: "400",
    color: colors.textPrimary,
  },
  secondary: {
    fontFamily: fontFamilies.regular,
    fontSize: sizes.secondary,
    lineHeight: sizes.secondaryLine,
    fontWeight: "400",
    color: colors.textSecondary,
  },
  caption: {
    fontFamily: fontFamilies.medium,
    fontSize: sizes.caption,
    lineHeight: sizes.captionLine,
    fontWeight: "500",
    color: colors.textSecondary,
  },
  nutritionValue: {
    fontFamily: fontFamilies.extraBold,
    fontSize: sizes.nutritionValue,
    lineHeight: sizes.nutritionValueLine,
    fontWeight: "800",
    color: colors.textPrimary,
    fontVariant: ["tabular-nums"],
  },
  macroValue: {
    fontFamily: fontFamilies.bold,
    fontSize: sizes.macroValue,
    lineHeight: sizes.macroValueLine,
    fontWeight: "700",
    color: colors.textPrimary,
    fontVariant: ["tabular-nums"],
  },
};

export const shadows = {
  card: {
    shadowColor: "#000000",
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
} as const;
