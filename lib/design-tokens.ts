import { Platform } from "react-native";

/**
 * HAMI design system — Phase 8.
 *
 * Single source of truth for spacing, type, radii, tap targets, and shadows.
 * Colour tokens live in theme.config.js (light/dark); this module holds the
 * scheme-independent scale plus the fixed deep-plum surfaces used for the
 * warm keepsake hero cards (identical in both schemes, contrast-verified).
 *
 * Screens must consume these tokens (directly or through
 * components/hami-primitives.tsx) instead of inventing local values.
 */

/** 4-based spacing scale. Screen gutter is `xl` (20). */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  gutter: 20,
} as const;

/** Corner radii. */
export const radius = {
  sm: 12,
  md: 16,
  btn: 18,
  lg: 20,
  xl: 24,
  xxl: 28,
  full: 999,
} as const;

/** Minimum touch sizes (iOS HIG / Material: 44-48). */
export const tap = {
  /** Minimum height/width for any tappable element. */
  min: 44,
  /** Standard control height: buttons, inputs, rows. */
  control: 52,
  /** Round icon button diameter. */
  icon: 44,
} as const;

/**
 * Type scale. Body copy never goes below 12; 11 is reserved for
 * bold uppercase eyebrows/labels. Line heights are generous by default.
 */
export const type = {
  eyebrow: { fontSize: 11, lineHeight: 15, fontWeight: "800", letterSpacing: 1.6 },
  hero: { fontSize: 32, lineHeight: 38, fontWeight: "800", letterSpacing: -0.8 },
  screenTitle: { fontSize: 30, lineHeight: 36, fontWeight: "800", letterSpacing: -0.6 },
  sheetTitle: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4 },
  section: { fontSize: 17, lineHeight: 22, fontWeight: "800", letterSpacing: -0.2 },
  cardTitle: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  body: { fontSize: 15, lineHeight: 22, fontWeight: "400" },
  callout: { fontSize: 14, lineHeight: 20, fontWeight: "400" },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "400" },
  micro: { fontSize: 11, lineHeight: 15, fontWeight: "700" },
} as const;

type FontWeight = "400" | "700" | "800";

/** Type-safe fontWeight access (React Native expects the literal union). */
export function fontWeight(weight: FontWeight): FontWeight {
  return weight;
}

/**
 * Fixed deep-plum surfaces for hero/keepsake cards. Deliberately identical in
 * light and dark mode; text pairs are contrast-verified (6:1 - 9:1).
 */
export const plum = {
  bg: "#2C1B21",
  soft: "#4B3038",
  chip: "#50313A",
  divider: "#5F414A",
  text: "#FFF9F7",
  body: "#DABEC3",
  muted: "#C7AAB0",
  faint: "#B9959D",
  kicker: "#D2A7B0",
  glyph: "#F4C1CB",
  ring: "#90616B",
} as const;

/** Gentle keepsake shadows. Neutral ink at low opacity suits both schemes. */
export const shadows = {
  card: Platform.select({
    ios: {
      shadowColor: "#2C1B21",
      shadowOpacity: 0.07,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 5 },
    },
    android: { elevation: 2 },
    web: { boxShadow: "0 5px 16px rgba(44, 27, 33, 0.08)" },
    default: {},
  }),
  sheet: Platform.select({
    ios: {
      shadowColor: "#2C1B21",
      shadowOpacity: 0.16,
      shadowRadius: 24,
      shadowOffset: { width: 0, height: -6 },
    },
    android: { elevation: 12 },
    web: { boxShadow: "0 -8px 32px rgba(44, 27, 33, 0.16)" },
    default: {},
  }),
} as const;

/**
 * Readable text colour for a solid background hex: white or deep ink,
 * whichever contrasts better. Used by Pill for arbitrary solid fills.
 */
export function readableOn(hex: string): "#FFFFFF" | "#231318" {
  const clean = hex.replace("#", "");
  if (clean.length < 6) return "#FFFFFF";
  const channels = [0, 2, 4].map((i) => {
    const value = parseInt(clean.slice(i, i + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  const inkLuminance = 0.0123; // #231318
  const contrastWhite = 1.05 / (luminance + 0.05);
  const contrastInk = (luminance + 0.05) / (inkLuminance + 0.05);
  return contrastWhite >= contrastInk ? "#FFFFFF" : "#231318";
}
