export const publicMenuLayoutDensityOptions = ["compact", "default", "spacious"] as const;
export const publicMenuCardStyleOptions = ["simple", "carded", "image-first"] as const;
export const publicMenuBackgroundPatternOptions = ["none", "dots", "grid", "diagonal", "rings"] as const;
export const publicMenuRadiusStyleOptions = ["sharp", "soft", "rounded", "pill"] as const;
export const publicMenuColorModeOptions = ["light", "dark", "auto"] as const;

export type PublicMenuLayoutDensity = (typeof publicMenuLayoutDensityOptions)[number];
export type PublicMenuCardStyle = (typeof publicMenuCardStyleOptions)[number];
export type PublicMenuBackgroundPattern = (typeof publicMenuBackgroundPatternOptions)[number];
export type PublicMenuRadiusStyle = (typeof publicMenuRadiusStyleOptions)[number];
export type PublicMenuColorMode = (typeof publicMenuColorModeOptions)[number];

export type PublicMenuThemeAppearance = {
  layoutDensity: PublicMenuLayoutDensity;
  cardStyle: PublicMenuCardStyle;
  radiusStyle: PublicMenuRadiusStyle;
  colorMode: PublicMenuColorMode;
  backgroundPattern?: PublicMenuBackgroundPattern;
};

export type ThemeColorPreset = {
  name: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
};

export const servilaMenuColors = {
  primaryColor: "#fa6744",
  secondaryColor: "#272a31",
  accentColor: "#b8bcc7",
  backgroundColor: "#1f2126",
  textColor: "#edf0f5",
};

const themeMetadataPrefix = "__MENU_THEME_META__";
const themeMetadataPattern = /^\/\*__MENU_THEME_META__([\s\S]*?)\*\/\s*/;

export const defaultPublicMenuAppearance: PublicMenuThemeAppearance = {
  layoutDensity: "default",
  cardStyle: "carded",
  radiusStyle: "soft",
  colorMode: "light",
  backgroundPattern: "none",
};

export const publicMenuColorPresets: ThemeColorPreset[] = [
  { name: "Servila", ...servilaMenuColors },
  {
    name: "Emerald",
    primaryColor: "#059669",
    secondaryColor: "#ecfdf5",
    accentColor: "#f59e0b",
    backgroundColor: "#ffffff",
    textColor: "#111827",
  },
  {
    name: "Slate",
    primaryColor: "#334155",
    secondaryColor: "#f8fafc",
    accentColor: "#0ea5e9",
    backgroundColor: "#ffffff",
    textColor: "#0f172a",
  },
  {
    name: "Rose",
    primaryColor: "#e11d48",
    secondaryColor: "#fff1f2",
    accentColor: "#f97316",
    backgroundColor: "#fffafa",
    textColor: "#18181b",
  },
  {
    name: "Amber",
    primaryColor: "#b45309",
    secondaryColor: "#fffbeb",
    accentColor: "#16a34a",
    backgroundColor: "#fffdf7",
    textColor: "#1f2937",
  },
  {
    name: "Midnight",
    primaryColor: "#38bdf8",
    secondaryColor: "#111827",
    accentColor: "#fbbf24",
    backgroundColor: "#020617",
    textColor: "#f8fafc",
  },
];

function hexChannels(hex: string) {
  const rgb = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(hex)?.[1];
  if (!rgb) return null;

  const expanded = rgb.length === 3 ? [...rgb].map((digit) => digit + digit).join("") : rgb;
  const red = parseInt(expanded.slice(0, 2), 16);
  const green = parseInt(expanded.slice(2, 4), 16);
  const blue = parseInt(expanded.slice(4, 6), 16);
  return [red, green, blue];
}

function colorBrightness(hex: string) {
  const channels = hexChannels(hex);
  if (!channels) return null;
  const [red, green, blue] = channels;
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function relativeLuminance(hex: string) {
  const channels = hexChannels(hex);
  if (!channels) return null;
  const [red, green, blue] = channels.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

export function getPublicMenuPrimaryText({
  primaryColor, backgroundColor, textColor,
}: Pick<ThemeColorPreset, "primaryColor" | "backgroundColor" | "textColor">) {
  const primary = relativeLuminance(primaryColor);
  if (primary === null) return backgroundColor;

  for (const color of [backgroundColor, textColor]) {
    const luminance = relativeLuminance(color);
    if (luminance !== null && (Math.max(primary, luminance) + 0.05) / (Math.min(primary, luminance) + 0.05) >= 4.5) {
      return color;
    }
  }

  return primary > 0.179 ? "#000000" : "#ffffff";
}

export function getPublicMenuColors(
  theme: Pick<ThemeColorPreset, "backgroundColor" | "textColor" | "secondaryColor">,
  preferDark: boolean,
) {
  const backgroundBrightness = colorBrightness(theme.backgroundColor);
  const textBrightness = colorBrightness(theme.textColor);
  const hasDarkBackground = backgroundBrightness !== null && textBrightness !== null
    && backgroundBrightness < textBrightness;

  if (!preferDark || hasDarkBackground) {
    return {
      background: theme.backgroundColor,
      text: theme.textColor,
      surface: theme.secondaryColor,
      dark: hasDarkBackground,
    };
  }

  const background = `color-mix(in srgb, ${theme.backgroundColor} 12%, ${theme.textColor})`;
  const text = `color-mix(in srgb, ${theme.textColor} 12%, ${theme.backgroundColor})`;
  const surface = `color-mix(in srgb, ${theme.secondaryColor} 14%, ${background})`;

  return { background, text, surface, dark: true };
}

export function radiusStyleToValue(radiusStyle: PublicMenuRadiusStyle) {
  switch (radiusStyle) {
    case "sharp":
      return "0px";
    case "rounded":
      return "1.25rem";
    case "pill":
      return "999px";
    case "soft":
    default:
      return "0.75rem";
  }
}

export function inferRadiusStyle(borderRadius?: string | null): PublicMenuRadiusStyle {
  const value = (borderRadius ?? "").trim().toLowerCase();
  if (value === "0" || value === "0px") return "sharp";
  if (value === "999px" || value === "9999px" || value.includes("999")) return "pill";
  if (value === "1.25rem" || value === "1.5rem" || value === "24px" || value === "20px") return "rounded";
  return "soft";
}

export function normalizePublicMenuAppearance(
  value?: Partial<PublicMenuThemeAppearance> | null,
  borderRadius?: string | null,
): PublicMenuThemeAppearance {
  const layoutDensity = publicMenuLayoutDensityOptions.includes(value?.layoutDensity as PublicMenuLayoutDensity)
    ? (value?.layoutDensity as PublicMenuLayoutDensity)
    : defaultPublicMenuAppearance.layoutDensity;
  const cardStyle = publicMenuCardStyleOptions.includes(value?.cardStyle as PublicMenuCardStyle)
    ? (value?.cardStyle as PublicMenuCardStyle)
    : defaultPublicMenuAppearance.cardStyle;
  const radiusStyle = publicMenuRadiusStyleOptions.includes(value?.radiusStyle as PublicMenuRadiusStyle)
    ? (value?.radiusStyle as PublicMenuRadiusStyle)
    : inferRadiusStyle(borderRadius);
  const colorMode = publicMenuColorModeOptions.includes(value?.colorMode as PublicMenuColorMode)
    ? (value?.colorMode as PublicMenuColorMode)
    : defaultPublicMenuAppearance.colorMode;

  const backgroundPattern = publicMenuBackgroundPatternOptions.includes(value?.backgroundPattern as PublicMenuBackgroundPattern)
    ? (value?.backgroundPattern as PublicMenuBackgroundPattern)
    : "none";

  return { layoutDensity, cardStyle, radiusStyle, colorMode, backgroundPattern };
}

// Keep the stored keys so existing restaurant themes need no migration.
// grid = cafe, diagonal = restaurant, rings = juice bar.
const menuIllustrationPaths = {
  grid: `
    <g transform="translate(16 15) rotate(-8 20 20)">
      <path d="M4 13h28v15a10 10 0 0 1-10 10h-8A10 10 0 0 1 4 28zM32 16h4a6 6 0 0 1 0 12h-4M1 42h34M11 7c-5-5 5-5 0-10M22 7c-5-5 5-5 0-10"/>
    </g>
    <g transform="translate(103 20) rotate(28 12 15)">
      <ellipse cx="12" cy="15" rx="10" ry="15"/>
      <path d="M14 1c-10 8 6 16-4 28"/>
    </g>
    <g transform="translate(33 91) rotate(-22 12 15)">
      <ellipse cx="12" cy="15" rx="10" ry="15"/>
      <path d="M14 1c-10 8 6 16-4 28"/>
    </g>
    <g transform="translate(102 86) rotate(8 17 22)">
      <path d="M7 20h20l5 22H2zM7 20 4 7h26l-3 13M4 7h26M12 2h10M17 7v13M12 22l-2 17M22 22l2 17M30 9h6v17h-7"/>
    </g>`,
  diagonal: `
    <g transform="translate(13 13) rotate(-8 25 22)">
      <circle cx="25" cy="22" r="16"/><circle cx="25" cy="22" r="11"/>
      <path d="M1 3v12q3 5 6 0V3M4 3v38M48 3v38M48 3q-7 5-5 20h5"/>
    </g>
    <g transform="translate(104 18) rotate(12 17 18)">
      <path d="M5 25C-6 23 0 8 9 11 9-1 26-1 26 11 38 5 44 23 30 25v12H5zM5 31h25M13 25v-7M23 25v-7"/>
    </g>
    <g transform="translate(24 94) rotate(6 22 16)">
      <path d="M3 28a19 19 0 0 1 38 0M0 28h44M3 34h38M22 9V5M18 5h8M10 24a12 12 0 0 1 8-9"/>
    </g>
    <g transform="translate(109 93) rotate(-18 14 18)">
      <path d="M1 1v12q5 7 10 0V1M6 1v37M26 1v37M26 1q-10 7-7 22h7"/>
    </g>`,
  rings: `
    <g transform="translate(16 12) rotate(-8 19 24)">
      <path d="M3 13h31l-4 35H7zM21 32 25 1h10M5 25h26M10 32l2 9M2 13h34"/>
      <path d="M7 7a9 9 0 0 1 18 0H7zM16 0v7"/>
    </g>
    <g transform="translate(106 20) rotate(15 17 17)">
      <circle cx="17" cy="17" r="17"/><circle cx="17" cy="17" r="12"/>
      <path d="M17 5v24M5 17h24M9 9l16 16M9 25 25 9"/>
    </g>
    <g transform="translate(24 91) rotate(-12 20 20)">
      <path d="M20 12C0 1-2 22 9 35q6 7 11 2 7 5 13-3C45 14 32 3 20 12zM20 12c-2-8 1-12 5-14M22 5C23-3 35-4 35-4S33 8 22 5zM10 16c-4 4-3 9-1 12"/>
    </g>
    <g transform="translate(105 94) rotate(12 19 19)">
      <path d="M2 7a19 19 0 0 0 38 0zM7 11a14 14 0 0 0 28 0M21 8v14M10 8l5 12M32 8l-5 12"/>
    </g>`,
};

function getMenuIllustrationBackground(pattern: keyof typeof menuIllustrationPaths, primaryColor: string) {
  // Only a validated color may enter SVG markup; all paths are fixed locally.
  const stroke = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i.test(primaryColor)
    ? primaryColor
    : servilaMenuColors.primaryColor;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="168" height="148" viewBox="0 0 168 148"><g fill="none" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.22">${menuIllustrationPaths[pattern]}<circle cx="80" cy="70" r="1"/><circle cx="154" cy="76" r="1"/></g></svg>`;
  return {
    backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
    backgroundSize: "168px 148px",
  };
}

// Inline vector tiles use the restaurant palette without external image requests.
export function getPublicMenuBackgroundStyle(
  pattern: PublicMenuBackgroundPattern = "none",
  primaryColor: string,
) {
  const ink = `color-mix(in srgb, ${primaryColor} 14%, transparent)`;
  switch (pattern) {
    case "dots":
      return { backgroundImage: `radial-gradient(circle, ${ink} 1px, transparent 1.5px)`, backgroundSize: "20px 20px" };
    case "grid":
    case "diagonal":
    case "rings":
      return getMenuIllustrationBackground(pattern, primaryColor);
    default:
      return { backgroundImage: "none", backgroundSize: "auto" };
  }
}

export function sanitizeThemeCustomCss(value?: string | null) {
  return (value ?? "")
    .replace(/</g, "\\3C ")
    .replace(/>/g, "\\3E ")
    .replace(/\u0000/g, "");
}

export function extractThemeCustomCss(customCss?: string | null) {
  const rawCss = customCss ?? "";
  const match = rawCss.match(themeMetadataPattern);

  if (!match) {
    return {
      appearance: defaultPublicMenuAppearance,
      customCss: sanitizeThemeCustomCss(rawCss),
    };
  }

  try {
    return {
      appearance: normalizePublicMenuAppearance(JSON.parse(match[1] ?? "{}")),
      customCss: sanitizeThemeCustomCss(rawCss.replace(themeMetadataPattern, "")),
    };
  } catch {
    return {
      appearance: defaultPublicMenuAppearance,
      customCss: sanitizeThemeCustomCss(rawCss.replace(themeMetadataPattern, "")),
    };
  }
}

export function serializeThemeCustomCss(
  appearance: PublicMenuThemeAppearance,
  customCss?: string | null,
) {
  const normalizedAppearance = normalizePublicMenuAppearance(appearance);
  const cleanedCustomCss = sanitizeThemeCustomCss(
    (customCss ?? "").replace(themeMetadataPattern, ""),
  ).trim();
  const metadata = `/*${themeMetadataPrefix}${JSON.stringify(normalizedAppearance)}*/`;

  return cleanedCustomCss ? `${metadata}\n${cleanedCustomCss}` : metadata;
}
