"use client";

import type { ChangeEvent } from "react";
import { useEffect, useMemo, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MenuItemCard } from "@/components/public-menu/menu-item-card";
import type { PublicFontOption } from "@/lib/font-registry";
import {
  defaultPublicMenuAppearance,
  extractThemeCustomCss,
  getPublicMenuBackgroundStyle,
  publicMenuBackgroundPatternOptions,
  publicMenuCardStyleOptions,
  publicMenuColorModeOptions,
  publicMenuColorPresets,
  publicMenuLayoutDensityOptions,
  publicMenuRadiusStyleOptions,
  radiusStyleToValue,
  type PublicMenuCardStyle,
  type PublicMenuBackgroundPattern,
  type PublicMenuColorMode,
  type PublicMenuLayoutDensity,
  type PublicMenuRadiusStyle,
} from "@/lib/theme-options";
import type { RestaurantThemeRecord } from "./restaurant-ui";

type ThemeDesignerFieldsProps = {
  theme: RestaurantThemeRecord;
  fonts: PublicFontOption[];
};

type ThemeDesignerState = {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: string;
  layoutDensity: PublicMenuLayoutDensity;
  cardStyle: PublicMenuCardStyle;
  backgroundPattern: PublicMenuBackgroundPattern;
  radiusStyle: PublicMenuRadiusStyle;
  colorMode: PublicMenuColorMode;
  customCss: string;
};

const densityPadding: Record<PublicMenuLayoutDensity, string> = {
  compact: "p-3",
  default: "p-4",
  spacious: "p-6",
};

const densityGap: Record<PublicMenuLayoutDensity, string> = {
  compact: "gap-2",
  default: "gap-3",
  spacious: "gap-5",
};

const cardStyleLabels: Record<PublicMenuCardStyle, { title: string; description: string }> = {
  simple: { title: "ردیفی فشرده", description: "ردیف کامل با عکس کوچک و قیمت کنار آیتم" },
  carded: { title: "کارت افقی", description: "عکس در کنار نام، توضیحات و قیمت" },
  "image-first": { title: "عکس‌محور", description: "عکس بزرگ بالا و جزئیات در پایین کارت" },
};

const patternLabels: Record<PublicMenuBackgroundPattern, string> = {
  none: "بدون پترن",
  dots: "نقطه‌ای",
  grid: "کافه",
  diagonal: "رستوران",
  rings: "آبمیوه‌فروشی",
};

function selectClasses() {
  return "h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
}

function initialState(theme: RestaurantThemeRecord): ThemeDesignerState {
  const extracted = extractThemeCustomCss(theme?.customCss);
  const appearance = {
    ...defaultPublicMenuAppearance,
    ...extracted.appearance,
  };

  return {
    primaryColor: theme?.primaryColor ?? "#16a34a",
    secondaryColor: theme?.secondaryColor ?? "#f5f1e8",
    accentColor: theme?.accentColor ?? "#f59e0b",
    backgroundColor: theme?.backgroundColor ?? "#ffffff",
    textColor: theme?.textColor ?? "#111827",
    fontFamily: theme?.fontFamily ?? "Inter",
    layoutDensity: appearance.layoutDensity,
    cardStyle: appearance.cardStyle,
    backgroundPattern: appearance.backgroundPattern ?? "none",
    radiusStyle: appearance.radiusStyle,
    colorMode: appearance.colorMode,
    customCss: extracted.customCss,
  };
}

export function ThemeDesignerFields({ theme, fonts }: ThemeDesignerFieldsProps) {
  const [state, setState] = useState<ThemeDesignerState>(() => initialState(theme));
  const [systemDark, setSystemDark] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const fontOptions = useMemo(() => {
    if (fonts.some((font) => font.name === state.fontFamily)) return fonts;
    return [{ name: state.fontFamily, label: state.fontFamily, woff2Url: null }, ...fonts];
  }, [fonts, state.fontFamily]);
  const borderRadius = useMemo(() => radiusStyleToValue(state.radiusStyle), [state.radiusStyle]);
  const dark = state.colorMode === "dark" || (state.colorMode === "auto" && systemDark);
  const previewBackground = dark ? `color-mix(in srgb, ${state.backgroundColor} 12%, ${state.textColor})` : state.backgroundColor;
  const previewText = dark ? `color-mix(in srgb, ${state.textColor} 12%, ${state.backgroundColor})` : state.textColor;
  const previewSecondary = dark ? `color-mix(in srgb, ${state.secondaryColor} 18%, ${previewBackground})` : state.secondaryColor;
  const previewPanel = dark ? `color-mix(in srgb, ${previewSecondary} 78%, ${previewBackground})` : previewSecondary;
  const previewRadius = state.radiusStyle === "pill" ? "2rem" : borderRadius;
  const previewBorder = `color-mix(in srgb, ${state.primaryColor} 18%, transparent)`;
  const previewSpacing = state.layoutDensity === "compact" ? 12 : state.layoutDensity === "spacious" ? 24 : 18;
  const illustrationColor = /^#[\da-f]{6}$/i.test(state.primaryColor) ? state.primaryColor : "#e75c00";
  const previewImage = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300"><rect width="480" height="300" fill="${illustrationColor}"/><g fill="white"><ellipse cx="224" cy="244" rx="104" ry="12" opacity=".2"/><path d="M146 107h148v71a61 61 0 0 1-61 61h-26a61 61 0 0 1-61-61z" opacity=".9"/><path d="M292 122h15a30 30 0 0 1 0 60h-15" fill="none" stroke="white" stroke-width="14"/><ellipse cx="220" cy="107" rx="74" ry="18" opacity=".65"/><path d="M197 83c-26-25 24-23 0-48m48 48c-26-25 24-23 0-48" fill="none" stroke="white" stroke-width="6" opacity=".5"/></g></svg>`)}`;

  function setField<Key extends keyof ThemeDesignerState>(key: Key, value: ThemeDesignerState[Key]) {
    setState((current) => ({ ...current, [key]: value }));
  }

  function onColorChange(
    key: keyof Pick<ThemeDesignerState, "primaryColor" | "secondaryColor" | "accentColor" | "backgroundColor" | "textColor">,
  ) {
    return (event: ChangeEvent<HTMLInputElement>) => setField(key, event.target.value);
  }

  return (
    <div className="space-y-6">
      <input name="borderRadius" type="hidden" value={borderRadius} />
      <div className="rounded-2xl border p-4">
        <h3 className="font-medium">پالت‌های آماده</h3>
        <p className="text-sm text-muted-foreground">یک پایه رنگی انتخاب کنید و در صورت نیاز رنگ‌ها را دقیق‌تر تنظیم کنید.</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {publicMenuColorPresets.map((preset) => (
            <button
              className="rounded-xl border p-3 text-right transition hover:bg-secondary"
              key={preset.name}
              onClick={() =>
                setState((current) => ({
                  ...current,
                  primaryColor: preset.primaryColor,
                  secondaryColor: preset.secondaryColor,
                  accentColor: preset.accentColor,
                  backgroundColor: preset.backgroundColor,
                  textColor: preset.textColor,
                }))
              }
              type="button"
            >
              <span className="text-sm font-medium">{preset.name}</span>
              <span className="mt-2 flex gap-1">
                {[preset.primaryColor, preset.secondaryColor, preset.accentColor, preset.backgroundColor, preset.textColor].map(
                  (color) => (
                    <span className="h-6 flex-1 rounded-md border" key={color} style={{ backgroundColor: color }} />
                  ),
                )}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <ColorField label="رنگ اصلی" name="primaryColor" value={state.primaryColor} onChange={onColorChange("primaryColor")} />
        <ColorField label="رنگ ثانویه" name="secondaryColor" value={state.secondaryColor} onChange={onColorChange("secondaryColor")} />
        <ColorField label="رنگ تأکیدی" name="accentColor" value={state.accentColor} onChange={onColorChange("accentColor")} />
        <ColorField label="رنگ پس‌زمینه" name="backgroundColor" value={state.backgroundColor} onChange={onColorChange("backgroundColor")} />
        <ColorField label="رنگ متن" name="textColor" value={state.textColor} onChange={onColorChange("textColor")} />
        <div className="space-y-2">
          <Label htmlFor="theme-font-family">فونت</Label>
          <select
            className={selectClasses()}
            id="theme-font-family"
            name="fontFamily"
            onChange={(event) => setField("fontFamily", event.target.value)}
            value={state.fontFamily}
          >
            {fontOptions.map((font) => (
              <option key={font.name} value={font.name}>
                {font.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <SelectField label="تراکم چیدمان" name="layoutDensity" options={publicMenuLayoutDensityOptions} value={state.layoutDensity} onChange={(value) => setField("layoutDensity", value as PublicMenuLayoutDensity)} />
        <SelectField label="گردی گوشه‌ها" name="radiusStyle" options={publicMenuRadiusStyleOptions} value={state.radiusStyle} onChange={(value) => setField("radiusStyle", value as PublicMenuRadiusStyle)} />
        <SelectField label="حالت رنگ" name="colorMode" options={publicMenuColorModeOptions} value={state.colorMode} onChange={(value) => setField("colorMode", value as PublicMenuColorMode)} />
      </div>

      <fieldset className="space-y-3">
        <legend className="font-medium">استایل کارت آیتم</legend>
        <p className="text-xs leading-6 text-muted-foreground">هر سه طرح عکس آیتم را نمایش می‌دهند؛ آیتم بدون عکس، بدون جایگاه خالی تصویر نمایش داده می‌شود.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {publicMenuCardStyleOptions.map((style) => (
            <label className="relative cursor-pointer" key={style}>
              <input className="peer sr-only" checked={state.cardStyle === style} name="cardStyle" onChange={() => setField("cardStyle", style)} type="radio" value={style} />
              <div className="h-full rounded-xl border p-3 transition peer-checked:border-primary peer-checked:bg-primary/5 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2">
                <div className="flex h-24 items-center justify-center overflow-hidden rounded-lg p-3" aria-hidden="true" style={{ backgroundColor: previewBackground }}>
                  <div className={`flex w-full overflow-hidden border ${style === "image-first" ? "max-w-24 flex-col" : "items-center"} ${style === "simple" ? "gap-2 p-2" : ""}`} style={{ backgroundColor: previewPanel, borderColor: previewBorder, borderRadius: state.radiusStyle === "sharp" ? 0 : 12 }}>
                    <span className={`block shrink-0 ${style === "simple" ? "size-6 rounded" : style === "image-first" ? "h-9 w-full" : "h-14 w-1/3"}`} style={{ backgroundColor: state.primaryColor, opacity: 0.65 }} />
                    <span className="flex flex-1 flex-col gap-1.5 p-2">
                      <span className="h-1.5 w-full rounded-full" style={{ backgroundColor: previewText, opacity: 0.5 }} />
                      <span className="h-1 w-2/3 rounded-full" style={{ backgroundColor: previewText, opacity: 0.2 }} />
                    </span>
                    {style === "simple" ? <span className="h-2 w-4 rounded-full" style={{ backgroundColor: state.primaryColor }} /> : null}
                  </div>
                </div>
                <p className="mt-3 text-sm font-semibold">{cardStyleLabels[style].title}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{cardStyleLabels[style].description}</p>
                <p className="mt-2 text-xs font-medium text-primary">{state.cardStyle === style ? "انتخاب شده" : "انتخاب طرح"}</p>
              </div>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-medium">پترن پس‌زمینه منو</legend>
        <p className="text-xs leading-6 text-muted-foreground">طرح روی رنگ پس‌زمینه قرار می‌گیرد و رنگ آن از رنگ اصلی قالب گرفته می‌شود.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {publicMenuBackgroundPatternOptions.map((pattern) => (
            <label className="relative cursor-pointer" key={pattern}>
              <input
                className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
                checked={state.backgroundPattern === pattern}
                name="backgroundPattern"
                onChange={() => setField("backgroundPattern", pattern)}
                type="radio"
                value={pattern}
              />
              <div className="rounded-xl border p-2 text-center transition peer-checked:border-primary peer-checked:bg-primary/5 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2">
                <div aria-hidden="true" className="h-16 rounded-lg border" style={{ backgroundColor: previewBackground, borderColor: previewBorder, ...getPublicMenuBackgroundStyle(pattern, state.primaryColor) }} />
                <p className="mt-2 text-xs font-medium">{patternLabels[pattern]}</p>
              </div>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor="theme-custom-css">CSS سفارشی</Label>
        <textarea
          className="min-h-28 w-full rounded-md border bg-background px-3 py-2 text-sm"
          id="theme-custom-css"
          name="customCss"
          onChange={(event) => setField("customCss", event.target.value)}
          placeholder=".menu-custom-class { ... }"
          value={state.customCss}
        />
      </div>

      <div className="rounded-2xl border p-4">
        <h3 className="font-medium">پیش‌نمایش زنده</h3>
        <div
          className={`mt-4 ${densityPadding[state.layoutDensity]}`}
          dir="rtl"
          style={{
            ...getPublicMenuBackgroundStyle(state.backgroundPattern, state.primaryColor),
            backgroundColor: previewBackground,
            borderRadius: previewRadius,
            color: previewText,
            fontFamily: state.fontFamily,
          }}
        >
          <div className={`grid items-start ${state.cardStyle === "simple" ? "" : "sm:grid-cols-2"} ${densityGap[state.layoutDensity]}`}>
            {[true, false].map((withImage) => (
              <MenuItemCard
                key={String(withImage)}
                cardStyle={state.cardStyle}
                item={{ name: withImage ? "قهوه اسپرسو" : "نمونه آیتم بدون عکس", description: "عصاره‌گیری تازه با دانه عربیکا", imageUrl: withImage ? previewImage : null, isFeatured: false }}
                price="۱۲۰٬۰۰۰ تومان"
                appearance={{ surface: previewPanel, text: previewText, mutedText: `color-mix(in srgb, ${previewText} 62%, transparent)`, primary: state.primaryColor, accent: state.accentColor, border: previewBorder, radius: previewRadius, spacing: previewSpacing }}
              >
                <button className="px-3 py-2 text-xs font-bold" style={{ backgroundColor: state.primaryColor, color: previewBackground, borderRadius }} type="button">افزودن +</button>
              </MenuItemCard>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ColorField({
  label,
  name,
  value,
  onChange,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={`theme-${name}`}>{label}</Label>
      <div className="flex gap-2">
        <Input id={`theme-${name}`} name={name} onChange={onChange} type="color" value={value} />
        <Input className="font-mono text-xs" onChange={onChange} value={value} />
      </div>
    </div>
  );
}

function SelectField({
  label,
  name,
  options,
  value,
  onChange,
}: {
  label: string;
  name: string;
  options: readonly string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={`theme-${name}`}>{label}</Label>
      <select className={selectClasses()} id={`theme-${name}`} name={name} onChange={(event) => onChange(event.target.value)} value={value}>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}
