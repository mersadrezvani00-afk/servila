"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  CircleDot,
  Coffee,
  LayoutGrid,
  LoaderCircle,
  MapPin,
  UtensilsCrossed,
} from "lucide-react";

import { BrandLogo } from "@/components/branding/brand-logo";
import type {
  PublicMenuTheme,
  PublicRestaurantMenu,
} from "@/lib/public-menu";
import { withAlpha } from "@/lib/public-menu";
import { getPublicMenuBackgroundStyle, getPublicMenuColors } from "@/lib/theme-options";
import { menuCopy, menuUrlInLanguage } from "@/lib/guest-menu-copy";
import { enabledMenuLanguages, menuLanguages, type MenuLanguage } from "@/lib/menu-translations";
import { MenuLanguageSelect, useGuestMenuLanguage } from "./menu-language-select";
import { MenuVideo } from "./menu-media";

type EntryTable = {
  code: string;
  id: string;
  name: string;
  occupied: boolean;
};

export function TableEntryScreen({
  catalogPath,
  fromMenuQr,
  initialLanguage,
  restaurant,
  tables,
  theme,
}: {
  catalogPath?: string;
  fromMenuQr?: boolean;
  initialLanguage?: MenuLanguage;
  restaurant: Pick<
    PublicRestaurantMenu,
    "coverUrl" | "entryVideoUrl" | "description" | "logoUrl" | "name" | "catalogName" | "orderMode" | "slug" | "takeawayEnabled" | "deliveryEnabled" | "customerAccountEnabled" | "menuSecondaryLanguage" | "menuLanguages" | "publicPageUrl" | "reservationUrl"
  >;
  tables: EntryTable[];
  theme: PublicMenuTheme;
}) {
  const router = useRouter();
  const availableLanguages = enabledMenuLanguages(restaurant.menuLanguages, restaurant.menuSecondaryLanguage);
  const { language, select } = useGuestMenuLanguage(availableLanguages, initialLanguage);
  const copy = (text: string) => menuCopy(language, text);
  const [systemDark, setSystemDark] = useState(false);
  const [hybridChoice, setHybridChoice] = useState<"table" | "open">("table");
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    if (theme.colorMode !== "auto") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [theme.colorMode]);

  const preferDark =
    theme.colorMode === "dark" ||
    (theme.colorMode === "auto" && systemDark);
  const density = theme.layoutDensity ?? "default";
  const spacing = density === "compact" ? 12 : density === "spacious" ? 24 : 18;
  const radius =
    theme.radiusStyle === "pill" ? "2rem" : theme.borderRadius;
  const { background: effectiveBackground, text: effectiveText, surface, dark } = getPublicMenuColors(theme, preferDark);
  const mutedText = `color-mix(in srgb, ${effectiveText} 62%, transparent)`;
  const border = `color-mix(in srgb, ${theme.primaryColor} 18%, transparent)`;
  const shadow = `0 24px 70px ${dark ? "rgb(0 0 0 / 0.28)" : withAlpha(theme.textColor, "12")}`;
  const pageStyle = {
    ...getPublicMenuBackgroundStyle(theme.backgroundPattern, theme.primaryColor),
    "--entry-accent": theme.primaryColor,
    "--entry-bg": effectiveBackground,
    "--entry-border": border,
    "--entry-muted": mutedText,
    "--entry-radius": radius,
    "--entry-surface": surface,
    "--entry-text": effectiveText,
    backgroundColor: effectiveBackground,
    color: effectiveText,
    colorScheme: dark ? "dark" : "light",
    fontFamily: theme.fontFamily,
  } as CSSProperties;

  const availableCount = useMemo(
    () => tables.filter((table) => !table.occupied).length,
    [tables],
  );
  const showTables =
    restaurant.orderMode === "TABLE" ||
    (restaurant.orderMode === "HYBRID" && hybridChoice === "table");

  function openWithoutTable() {
    setNavigating(true);
    router.push(menuUrlInLanguage(`${catalogPath ?? `/m/${restaurant.slug}/main`}?skipTable=1${fromMenuQr ? "&src=qr" : ""}`, language));
  }

  function selectTable(table: EntryTable) {
    if (navigating) return;
    setSelectedTableId(table.id);
    setNavigating(true);
    router.push(
      menuUrlInLanguage(catalogPath ? `${catalogPath}?table=${encodeURIComponent(table.code)}` : `/m/${restaurant.slug}/main?tableId=${encodeURIComponent(table.id)}`, language),
    );
  }

  return (
    <main
      className="relative min-h-screen overflow-hidden"
      data-color-mode={theme.colorMode ?? "light"}
      data-layout-density={density}
      dir={menuLanguages[language].direction}
      lang={language}
      style={pageStyle}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[42vh] bg-cover bg-center"
        style={{
          backgroundImage: restaurant.coverUrl
            ? `linear-gradient(to bottom, transparent, ${effectiveBackground}), url("${restaurant.coverUrl}")`
            : `linear-gradient(145deg, ${withAlpha(theme.primaryColor, "2B")}, ${withAlpha(theme.accentColor, "14")}, transparent)`,
          opacity: restaurant.coverUrl ? 0.32 : 1,
        }}
      />
      <div
        className="pointer-events-none absolute -right-24 top-24 size-72 rounded-full blur-3xl"
        style={{ backgroundColor: withAlpha(theme.primaryColor, "18") }}
      />
      <div
        className="pointer-events-none absolute -left-24 bottom-10 size-72 rounded-full blur-3xl"
        style={{ backgroundColor: withAlpha(theme.accentColor, "14") }}
      />

      <div
        className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 py-8 sm:px-6 lg:px-8"
        style={{ gap: spacing * 1.5 }}
      >
        <header className="flex flex-col items-center text-center">
          {availableLanguages.length ? <div className="mb-4 self-end"><MenuLanguageSelect languages={availableLanguages} value={language} onChange={select} style={{ borderColor: border, borderRadius: radius, backgroundColor: surface }} /></div> : null}
          <div
            className="grid size-20 place-items-center overflow-hidden border backdrop-blur"
            style={{
              backgroundColor: withAlpha(surface, "E8"),
              borderColor: border,
              borderRadius: radius,
              boxShadow: shadow,
            }}
          >
            {restaurant.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt={restaurant.name}
                className="size-full object-cover"
                src={restaurant.logoUrl}
              />
            ) : (
              <UtensilsCrossed
                className="size-8"
                style={{ color: theme.primaryColor }}
              />
            )}
          </div>
          <h1 className="mt-5 text-3xl font-black tracking-tight sm:text-4xl" dir="auto">
            {restaurant.name}
          </h1>
          {restaurant.catalogName ? <p className="mt-2 font-semibold" dir="auto">{restaurant.catalogName}</p> : null}
          <p
            className="mt-3 max-w-xl text-sm leading-7 sm:text-base"
            style={{ color: mutedText }}
          >
            {restaurant.orderMode === "OPEN"
              ? copy("برای مشاهده منو و شروع سفارش آماده‌اید؟")
              : restaurant.orderMode === "HYBRID"
                ? copy("با میز یا بدون میز، تجربه سفارش خود را انتخاب کنید.")
                : copy("برای شروع سفارش، میز خود را انتخاب کنید.")}
          </p>
        </header>

        {restaurant.entryVideoUrl ? <div className="mx-auto w-full max-w-xl text-center">
          <MenuVideo key={restaurant.entryVideoUrl} src={restaurant.entryVideoUrl} poster={restaurant.coverUrl} label={copy("ویدیوی معرفی مجموعه")} language={language} />
        </div> : null}

        {restaurant.orderMode === "HYBRID" ? (
          <div
            className="mx-auto grid w-full max-w-md grid-cols-2 border p-1.5"
            style={{
              backgroundColor: surface,
              borderColor: border,
              borderRadius: radius,
            }}
          >
            <ModeButton
              active={hybridChoice === "table"}
              icon={LayoutGrid}
              label={copy("با میز")}
              onClick={() => setHybridChoice("table")}
              primaryColor={theme.primaryColor}
              radius={radius}
              textColor={effectiveText}
            />
            <ModeButton
              active={hybridChoice === "open"}
              icon={Coffee}
              label={copy("بدون میز")}
              onClick={() => setHybridChoice("open")}
              primaryColor={theme.primaryColor}
              radius={radius}
              textColor={effectiveText}
            />
          </div>
        ) : null}

        {showTables ? (
          <section
            className="border backdrop-blur"
            style={{
              backgroundColor: withAlpha(surface, dark ? "E8" : "F2"),
              borderColor: border,
              borderRadius: radius,
              boxShadow: shadow,
              padding: spacing,
            }}
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold">{copy("انتخاب میز")}</h2>
                <p className="mt-1 text-sm" style={{ color: mutedText }}>
                  {availableCount} {copy("میز آماده پذیرش سفارش است")}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <StatusLegend
                  color={theme.primaryColor}
                  label={copy("آماده")}
                />
                <StatusLegend color={theme.accentColor} label={copy("در حال استفاده")} />
              </div>
            </div>

            {tables.length ? (
              <div
                className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
                style={{ gap: spacing }}
              >
                {tables.map((table) => {
                  const selected = selectedTableId === table.id;
                  const statusColor = table.occupied
                    ? theme.accentColor
                    : theme.primaryColor;
                  return (
                    <button
                      aria-label={`انتخاب ${table.name}`}
                      className="group relative min-h-36 overflow-hidden border text-right transition duration-200 ease-out hover:-translate-y-1 hover:scale-[1.02] disabled:cursor-wait"
                      disabled={navigating}
                      key={table.id}
                      onClick={() => selectTable(table)}
                      style={{
                        backgroundColor: selected
                          ? withAlpha(theme.primaryColor, dark ? "2E" : "18")
                          : effectiveBackground,
                        borderColor: selected ? theme.primaryColor : border,
                        borderRadius: radius,
                        boxShadow: selected
                          ? `0 0 0 3px ${withAlpha(theme.primaryColor, "22")}, ${shadow}`
                          : undefined,
                        padding: spacing,
                      }}
                      type="button"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span
                          className="grid size-11 place-items-center"
                          style={{
                            backgroundColor: withAlpha(statusColor, "18"),
                            borderRadius: radius,
                            color: statusColor,
                          }}
                        >
                          {selected && navigating ? (
                            <LoaderCircle className="size-5 animate-spin" />
                          ) : (
                            <MapPin className="size-5 transition-transform duration-200 group-hover:scale-110" />
                          )}
                        </span>
                        {selected ? (
                          <span
                            className="grid size-6 place-items-center rounded-full"
                            style={{
                              backgroundColor: theme.primaryColor,
                              color: effectiveBackground,
                            }}
                          >
                            <Check className="size-3.5" />
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-5 text-base font-bold">{table.name}</p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center gap-1.5 text-xs font-medium"
                          style={{ color: statusColor }}
                        >
                          <CircleDot className="size-3" />
                          {table.occupied ? copy("در حال استفاده") : copy("آماده")}
                        </span>
                        <ArrowLeft
                          className="size-4 opacity-45 transition-transform duration-200 group-hover:-translate-x-1 group-hover:opacity-100"
                          style={{ color: theme.primaryColor }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div
                className="mt-5 border border-dashed px-5 py-10 text-center text-sm"
                style={{
                  borderColor: border,
                  borderRadius: radius,
                  color: mutedText,
                }}
              >
                {copy("میز فعالی برای انتخاب وجود ندارد.")}
              </div>
            )}
            {restaurant.orderMode === "TABLE" && (restaurant.takeawayEnabled || restaurant.deliveryEnabled) ? (
              <button
                className="mt-5 min-h-12 w-full border px-4 text-sm font-semibold transition hover:opacity-80 disabled:opacity-50"
                disabled={navigating}
                onClick={openWithoutTable}
                style={{ borderColor: theme.primaryColor, borderRadius: radius, color: theme.primaryColor }}
                type="button"
              >
                {restaurant.takeawayEnabled && restaurant.deliveryEnabled ? copy("سفارش بیرون‌بر یا ارسال، بدون میز") : restaurant.takeawayEnabled ? copy("سفارش بیرون‌بر، بدون میز") : copy("سفارش ارسال، بدون میز")}
              </button>
            ) : null}
          </section>
        ) : (
          <section
            className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center border px-6 py-12 text-center backdrop-blur"
            style={{
              backgroundColor: withAlpha(surface, dark ? "E8" : "F2"),
              borderColor: border,
              borderRadius: radius,
              boxShadow: shadow,
            }}
          >
            <span
              className="grid size-16 place-items-center"
              style={{
                backgroundColor: withAlpha(theme.primaryColor, "18"),
                borderRadius: radius,
                color: theme.primaryColor,
              }}
            >
              <Coffee className="size-7" />
            </span>
            <h2 className="mt-5 text-2xl font-black">{copy("شروع سفارش")}</h2>
            <p className="mt-3 max-w-sm text-sm leading-7" style={{ color: mutedText }}>
              {copy("منو را مشاهده کنید، آیتم‌های دلخواه را انتخاب کنید و سفارش خود را بدون نیاز به انتخاب میز ثبت کنید.")}
            </p>
            <button
              className="mt-7 inline-flex min-h-12 w-full items-center justify-center gap-2 px-6 text-sm font-bold transition duration-200 hover:-translate-y-0.5 hover:scale-[1.01] disabled:cursor-wait disabled:opacity-70"
              disabled={navigating}
              onClick={openWithoutTable}
              style={{
                backgroundColor: theme.primaryColor,
                borderRadius: radius,
                color: effectiveBackground,
                boxShadow: `0 14px 35px ${withAlpha(theme.primaryColor, "35")}`,
              }}
              type="button"
            >
              {navigating ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <UtensilsCrossed className="size-4" />
              )}
              {navigating ? copy("در حال ورود...") : copy("شروع سفارش")}
            </button>
          </section>
        )}

        <footer className="mt-auto text-center text-xs" style={{ color: mutedText }}>
          {restaurant.customerAccountEnabled ? <Link className="mb-3 block py-2 underline" href={`/m/${restaurant.slug}/account`}>{copy("ورود / عضویت مشتری")}</Link> : null}
          {restaurant.publicPageUrl ? <Link className="mb-3 block py-2 underline" href={restaurant.publicPageUrl}>{copy("معرفی مجموعه")}</Link> : null}
          {restaurant.reservationUrl ? <Link className="mb-3 block py-2 underline" href={restaurant.reservationUrl}>{copy("رزرو میز و رویداد")}</Link> : null}
          <span className="inline-flex rounded-lg bg-background px-3 py-2">
            <span className="sr-only">{copy("تجربه سفارش سریع و امن با سرویلا")}</span>
            <BrandLogo className="h-auto w-24" language={language === "en" ? "en" : "fa"} decorative />
          </span>
        </footer>
      </div>
    </main>
  );
}

function ModeButton({
  active,
  icon: Icon,
  label,
  onClick,
  primaryColor,
  radius,
  textColor,
}: {
  active: boolean;
  icon: typeof LayoutGrid;
  label: string;
  onClick: () => void;
  primaryColor: string;
  radius: string;
  textColor: string;
}) {
  return (
    <button
      className="flex min-h-11 items-center justify-center gap-2 px-4 text-sm font-semibold transition duration-200"
      onClick={onClick}
      style={{
        backgroundColor: active ? primaryColor : "transparent",
        borderRadius: radius,
        color: active ? "var(--entry-bg)" : textColor,
        boxShadow: active
          ? `0 8px 22px ${withAlpha(primaryColor, "2E")}`
          : undefined,
      }}
      type="button"
    >
      <Icon className="size-4" />
      {label}
    </button>
  );
}

function StatusLegend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="size-2 rounded-full"
        style={{ backgroundColor: color }}
      />
      {label}
    </span>
  );
}
