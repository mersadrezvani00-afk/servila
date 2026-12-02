import {
  defaultPublicMenuAppearance,
  extractThemeCustomCss,
  normalizePublicMenuAppearance,
  type PublicMenuCardStyle,
  type PublicMenuBackgroundPattern,
  type PublicMenuColorMode,
  type PublicMenuLayoutDensity,
  type PublicMenuRadiusStyle,
} from "@/lib/theme-options";
import type { ModifierGroup } from "@/lib/menu-modifiers";
import type { FoodInfo } from "@/lib/menu-food-info";
import type { PublicTakeawaySlot } from "@/lib/takeaway-options";
import type { MenuTranslationTexts, SecondaryMenuLanguage } from "@/lib/menu-translations";

export type PublicMenuTheme = {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: string;
  borderRadius: string;
  layoutDensity?: PublicMenuLayoutDensity;
  cardStyle?: PublicMenuCardStyle;
  backgroundPattern?: PublicMenuBackgroundPattern;
  radiusStyle?: PublicMenuRadiusStyle;
  colorMode?: PublicMenuColorMode;
  customCss?: string | null;
};

export type PublicMenuItem = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  translated?: MenuTranslationTexts;
  imageUrl: string | null;
  priceInCents: number;
  modifierGroups?: ModifierGroup[];
  foodInfo?: FoodInfo;
  stockUnavailableOptionIds?: string[];
  availabilityIssue?: "inventory" | "required-options" | "schedule";
  sortOrder: number;
  isAvailable: boolean;
  isFeatured: boolean;
};

export { normalizeMenuSearch } from "@/lib/menu-search";

export type PublicMenuCategory = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  translated?: MenuTranslationTexts;
  sortOrder: number;
  menuItems: PublicMenuItem[];
};

export type PublicRestaurantMenu = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  phone: string | null;
  address: string | null;
  currency: string;
  locale: string;
  timezone: string;
  orderingEnabled: boolean;
  orderMode: "TABLE" | "OPEN" | "HYBRID";
  orderingMode: "VIEW_ONLY" | "ORDER_ACTIVE";
  paymentMode: "ONLINE_ONLY" | "CASH_ONLY" | "BOTH";
  takeawayEnabled: boolean;
  takeawaySlots?: PublicTakeawaySlot[];
  deliveryEnabled: boolean;
  paymentsEnabled: boolean;
  smsEnabled: boolean;
  customerAccountEnabled?: boolean;
  orderingUnavailableReason?: string;
  menuSecondaryLanguage?: SecondaryMenuLanguage;
  deliveryZones?: import("./restaurant-operation-options").RestaurantOperations["deliveryZones"];
  themeSetting: PublicMenuTheme | null;
  categories: PublicMenuCategory[];
};

export const defaultPublicMenuTheme: PublicMenuTheme = {
  primaryColor: "#16a34a",
  secondaryColor: "#f8fafc",
  accentColor: "#f59e0b",
  backgroundColor: "#ffffff",
  textColor: "#111827",
  fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
  borderRadius: "1rem",
  ...defaultPublicMenuAppearance,
  customCss: null,
};

export function resolvePublicMenuTheme(themeSetting?: PublicMenuTheme | null) {
  const extracted = extractThemeCustomCss(themeSetting?.customCss);
  const baseTheme = {
    ...defaultPublicMenuTheme,
    ...themeSetting,
    ...normalizePublicMenuAppearance(extracted.appearance, themeSetting?.borderRadius),
    customCss: extracted.customCss || null,
  };

  return {
    ...baseTheme,
    borderRadius: themeSetting?.borderRadius ?? defaultPublicMenuTheme.borderRadius,
  };
}

export function withAlpha(color: string, alphaHex: string) {
  if (!color.startsWith("#")) {
    return color;
  }

  if (color.length === 4) {
    const expanded = `#${color
      .slice(1)
      .split("")
      .map((channel) => channel.repeat(2))
      .join("")}`;

    return `${expanded}${alphaHex}`;
  }

  if (color.length === 7) {
    return `${color}${alphaHex}`;
  }

  return color;
}
