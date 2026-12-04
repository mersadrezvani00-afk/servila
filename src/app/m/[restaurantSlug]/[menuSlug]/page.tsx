import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { unstable_noStore as noStore } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";

import { PublicMenuClient } from "@/components/public-menu/public-menu-client";
import { TableEntryScreen } from "@/components/public-menu/table-entry-screen";
import { findPublicFont, getAvailablePublicFonts } from "@/lib/font-registry";
import {
  type PublicRestaurantMenu,
  resolvePublicMenuTheme,
} from "@/lib/public-menu";
import { buildPublicOrderPath, buildPublicOrderUrl } from "@/lib/public-order";
import { prisma } from "@/lib/prisma";
import { readModifierGroups } from "@/lib/menu-modifiers";
import { readFoodInfo } from "@/lib/menu-food-info";
import { inventoryAvailability } from "@/lib/inventory";
import { itemAvailableAt, orderingAvailability, restaurantOperations } from "@/lib/restaurant-operation-options";
import { publicTakeawaySlots } from "@/lib/takeaway-slots";
import { takeawayOnClosedDate } from "@/lib/takeaway-options";
import { approvedMenuTexts, secondaryMenuLanguage, sourceMenuTexts } from "@/lib/menu-translations";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { paymentProviderIsConfigured } from "@/lib/payments/provider-registry";
import { getRestaurantPlanFeatureState } from "@/lib/plan-features";
import { retryTableSessionTransaction, startOrTouchTableSession } from "@/lib/table-sessions";

type PublicMenuParams = {
  restaurantSlug: string;
  menuSlug: string;
};

const publicMenuGate = { enablePublicMenus: true, maintenanceMode: true } as const;

function publicMenuEnabled(platform: { enablePublicMenus: boolean; maintenanceMode: boolean } | null) {
  return !platform?.maintenanceMode && platform?.enablePublicMenus !== false;
}

function publicRestaurantWhere(slug: string): Prisma.RestaurantWhereInput {
  return { status: "ACTIVE", OR: [{ slug }, { publicSlugs: { some: { slug } } }] };
}

async function getPublicMenu(restaurantSlug: string): Promise<PublicRestaurantMenu | null> {
  const [platformSetting, restaurant] = await Promise.all([
    prisma.platformSetting.findUnique({
      where: { key: "platform" },
      select: {
        enableOrdering: true,
        enablePayments: true,
        enableMultiLanguage: true,
        ...publicMenuGate,
      },
    }),
    prisma.restaurant.findFirst({
      where: publicRestaurantWhere(restaurantSlug),
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        logoUrl: true,
        coverUrl: true,
        phone: true,
        address: true,
        currency: true,
        locale: true,
        menuSecondaryLanguage: true,
        timezone: true,
        orderMode: true,
        orderingMode: true,
        paymentMode: true,
        takeawayEnabled: true,
        deliveryEnabled: true,
        customerAccountEnabled: true,
        operationsSettings: true,
        themeSetting: {
          select: {
            primaryColor: true,
            secondaryColor: true,
            accentColor: true,
            backgroundColor: true,
            textColor: true,
            fontFamily: true,
            borderRadius: true,
            customCss: true,
          },
        },
        categories: {
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            menuTranslations: true,
            sortOrder: true,
            menuItems: {
              where: { isAvailable: true },
              orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
              select: {
                id: true,
                name: true,
                slug: true,
                description: true,
                menuTranslations: true,
                imageUrl: true,
                priceInCents: true,
                modifierGroups: true,
                foodInfo: true,
                inventoryRecipe: true,
                sortOrder: true,
                isAvailable: true,
                isFeatured: true,
              },
            },
          },
        },
      },
    }),
  ]);

  if (!publicMenuEnabled(platformSetting) || !restaurant) return null;
  const stockProjection = await inventoryAvailability(restaurant.id, restaurant.timezone, restaurant.currency);
  const operations = restaurantOperations(restaurant.operationsSettings), availability = orderingAvailability(operations, restaurant.timezone);

  const secondary = platformSetting?.enableMultiLanguage ? secondaryMenuLanguage(restaurant.menuSecondaryLanguage) : undefined;
  const [orderingFeature, paymentFeature, smsState, languageFeature] = await Promise.all([
    getRestaurantPlanFeatureState(prisma, restaurant.id, "ordering"),
    getRestaurantPlanFeatureState(prisma, restaurant.id, "payments"),
    getSMSGlobalState(restaurant.id),
    secondary ? getRestaurantPlanFeatureState(prisma, restaurant.id, "multiLanguage") : null,
  ]);
  const language = languageFeature?.enabled ? secondary : undefined;
  const orderingEnabled = restaurant.orderingMode === "ORDER_ACTIVE" && platformSetting?.enableOrdering !== false &&
    orderingFeature.enabled && availability.available;
  const takeawaySlots = restaurant.takeawayEnabled && orderingEnabled
    ? (await publicTakeawaySlots(restaurant.id)).filter(slot => !takeawayOnClosedDate(slot, operations.closedDates))
    : [];

  return {
    id: restaurant.id,
    name: restaurant.name,
    slug: restaurant.slug,
    description: restaurant.description,
    logoUrl: restaurant.logoUrl,
    coverUrl: restaurant.coverUrl,
    phone: restaurant.phone,
    address: restaurant.address,
    orderingHours: operations.hoursEnabled ? operations.weekly : undefined,
    currency: restaurant.currency,
    locale: restaurant.locale,
    menuSecondaryLanguage: language,
    timezone: restaurant.timezone,
    orderingEnabled,
    orderingUnavailableReason: availability.reason,
    deliveryZones: operations.deliveryZones,
    orderMode: restaurant.orderMode,
    orderingMode: restaurant.orderingMode,
    paymentMode: restaurant.paymentMode,
    takeawayEnabled: restaurant.takeawayEnabled,
    takeawaySlots,
    deliveryEnabled: restaurant.deliveryEnabled,
    paymentsEnabled:
      restaurant.orderingMode === "ORDER_ACTIVE" &&
      restaurant.paymentMode !== "CASH_ONLY" &&
      platformSetting?.enablePayments !== false &&
      paymentFeature.enabled &&
      (await paymentProviderIsConfigured(restaurant.id)) &&
      ["IRR", "TOMAN"].includes(restaurant.currency.toUpperCase()),
    smsEnabled: smsState.fullyEnabled,
    customerAccountEnabled: restaurant.customerAccountEnabled,
    themeSetting: restaurant.themeSetting,
    categories: restaurant.categories.map(({ menuTranslations: categoryTranslations, ...category }) => ({ ...category,
      translated: language ? approvedMenuTexts(categoryTranslations, language, sourceMenuTexts(category)) : undefined,
      menuItems: category.menuItems.map(({ menuTranslations, ...item }) => {
        const { stockIssue, stockAvailable, stockUnavailableOptionIds, ...view } = stockProjection(item);
        const availableNow = itemAvailableAt(operations, item.id, restaurant.timezone);
        const groups = readModifierGroups(view.modifierGroups);
        return {
          ...view,
          isAvailable: item.isAvailable && stockAvailable && availableNow,
          availabilityIssue: stockIssue ?? (availableNow ? undefined : "schedule"),
          stockUnavailableOptionIds: stockUnavailableOptionIds.length ? stockUnavailableOptionIds : undefined,
          foodInfo: readFoodInfo(view.foodInfo),
          modifierGroups: groups,
          translated: language ? approvedMenuTexts(menuTranslations, language, sourceMenuTexts({ ...item, modifierGroups: groups })) : undefined,
        };
      }),
    })),
  };
}

async function getPublicMenuUrl(restaurantSlug: string) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "127.0.0.1:3101";
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");

  return buildPublicOrderUrl(`${protocol}://${host}`, restaurantSlug);
}

function fontFaceCss(fontName: string, fontUrl: string) {
  const safeFontName = fontName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

  return `@font-face{font-family:"${safeFontName}";src:url("${fontUrl}") format("woff2");font-display:swap;font-style:normal;font-weight:100 900;}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<PublicMenuParams>;
}): Promise<Metadata> {
  noStore();
  const { restaurantSlug } = await params;
  const [platform, identity] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.restaurant.findFirst({ where: publicRestaurantWhere(restaurantSlug), select: { name: true, description: true } }),
  ]);
  const restaurant = publicMenuEnabled(platform) ? identity : null;

  return {
    title: restaurant ? `${restaurant.name} - Menu` : "Menu not found",
    description: restaurant?.description ?? "Public restaurant menu",
  };
}

export default async function PublicMenuPage({
  params,
  searchParams,
}: {
  params: Promise<PublicMenuParams>;
  searchParams: Promise<{ table?: string | string[]; skipTable?: string | string[]; lang?: string | string[] }>;
}) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const restaurant = await getPublicMenu(resolvedParams.restaurantSlug);

  if (!restaurant) notFound();
  const language = resolvedSearchParams.lang === restaurant.menuSecondaryLanguage ? restaurant.menuSecondaryLanguage : undefined;

  const theme = resolvePublicMenuTheme(restaurant.themeSetting);
  const tableQuery = typeof resolvedSearchParams.table === "string" ? resolvedSearchParams.table : "";
  const tableToken = (resolvedParams.menuSlug === "main" ? tableQuery : resolvedParams.menuSlug).trim();
  const tableWhere = { restaurantId: restaurant.id, status: "ACTIVE", publicToken: tableToken } satisfies Prisma.TableWhereInput;
  if (restaurant.slug !== resolvedParams.restaurantSlug) {
    const originalTable = tableToken ? await prisma.table.findFirst({ where: tableWhere, select: { publicToken: true } }) : null;
    const path = buildPublicOrderPath(restaurant.slug, originalTable?.publicToken);
    const query = new URLSearchParams();
    if (resolvedSearchParams.skipTable === "1") query.set("skipTable", "1");
    if (language) query.set("lang", language);
    redirect(query.size ? `${path}?${query}` : path);
  }
  const table = restaurant.orderingEnabled && tableToken
    ? await retryTableSessionTransaction(() => prisma.$transaction(
        async (transaction) => {
          const resolvedTable = await transaction.table.findFirst({
            where: tableWhere,
            select: {
              id: true,
              name: true,
              publicToken: true,
            },
          });

          if (!resolvedTable) return null;

          const session = await startOrTouchTableSession(transaction, restaurant.id, resolvedTable.id);

          return {
            id: resolvedTable.id,
            name: resolvedTable.name,
            code: resolvedTable.publicToken,
            sessionId: session.id,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ))
    : null;

  const fonts = await getAvailablePublicFonts();
  const selectedFont = findPublicFont(fonts, theme.fontFamily);
  const showEntryScreen = restaurant.orderingEnabled && restaurant.orderMode !== "TABLE" && !table && resolvedSearchParams.skipTable !== "1";

  if (showEntryScreen) {
    const tables: [] = [];

    return (
      <>
        {selectedFont?.woff2Url ? (
          <>
            <link
              as="font"
              crossOrigin="anonymous"
              href={selectedFont.woff2Url}
              rel="preload"
              type="font/woff2"
            />
            <style
              dangerouslySetInnerHTML={{
                __html: fontFaceCss(
                  selectedFont.name,
                  selectedFont.woff2Url,
                ),
              }}
            />
          </>
        ) : null}
        {theme.customCss ? (
          <style dangerouslySetInnerHTML={{ __html: theme.customCss }} />
        ) : null}
        <TableEntryScreen
          initialLanguage={language}
          restaurant={restaurant}
          tables={tables}
          theme={theme}
        />
      </>
    );
  }

  const publicUrl = await getPublicMenuUrl(restaurant.slug);
  const checkoutScope = tableToken ? createHash("sha256").update(tableToken).digest("hex") : "";

  return (
    <>
      {selectedFont?.woff2Url ? (
        <>
          <link as="font" crossOrigin="anonymous" href={selectedFont.woff2Url} rel="preload" type="font/woff2" />
          <style dangerouslySetInnerHTML={{ __html: fontFaceCss(selectedFont.name, selectedFont.woff2Url) }} />
        </>
      ) : null}
      {theme.customCss ? <style dangerouslySetInnerHTML={{ __html: theme.customCss }} /> : null}
      <PublicMenuClient
        checkoutScope={checkoutScope}
        initialLanguage={language}
        key={`${restaurant.id}:${checkoutScope}`}
        publicUrl={publicUrl}
        restaurant={restaurant}
        table={table}
        theme={theme}
      />
    </>
  );
}
