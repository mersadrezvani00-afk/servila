import { selectedForPlan } from "@/lib/free-plan";
import { selectionIds,planEntitlementWhere } from "@/lib/subscriptions";
import { createHash } from "node:crypto";
import Link from "next/link";
import type { Metadata } from "next";
import { unstable_noStore as noStore } from "next/cache";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";

import { PublicMenuClient } from "@/components/public-menu/public-menu-client";
import { SelfServiceKiosk } from "@/components/public-menu/self-service-kiosk";
import { activeKiosk, kioskPath, kioskPaymentChoices } from "@/lib/restaurant-kiosk";
import { TableEntryScreen } from "@/components/public-menu/table-entry-screen";
import { TvMenu } from "@/components/public-menu/tv-menu";
import { findPublicFont, getAvailablePublicFonts } from "@/lib/font-registry";
import {
  type PublicRestaurantMenu,
  resolvePublicMenuTheme,
} from "@/lib/public-menu";
import { buildPublicOrderPath, buildPublicOrderUrl } from "@/lib/public-order";
import { publicMenuEnabled, publicMenuGate, publicRestaurantWhere } from "@/lib/public-menu-access";
import { publicRestaurantPagePath } from "@/lib/restaurant-public-page";
import { menuMediaUrl } from "@/lib/menu-media";
import { namedMenuAvailable, namedMenuPath, namedMenuSlug } from "@/lib/restaurant-menus";
import { reservationPath, reservationSettings } from "@/lib/reservations";
import { prisma } from "@/lib/prisma";
import { readModifierGroups } from "@/lib/menu-modifiers";
import { readFoodInfo } from "@/lib/menu-food-info";
import { inventoryAvailability } from "@/lib/inventory";
import { itemAvailableAt, localClock, orderingAvailability, restaurantOperations } from "@/lib/restaurant-operation-options";
import { publicTakeawaySlots } from "@/lib/takeaway-slots";
import { takeawayOnClosedDate } from "@/lib/takeaway-options";
import { enabledMenuLanguages, publishedMenuTextsByLanguage, secondaryMenuLanguage, sourceMenuTexts } from "@/lib/menu-translations";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { paymentProviderIsConfigured } from "@/lib/payments/provider-registry";
import { getRestaurantPlanFeatureState } from "@/lib/plan-features";
import { retryTableSessionTransaction, startOrTouchTableSession } from "@/lib/table-sessions";

type PublicMenuParams = {
  restaurantSlug: string;
  menuSlug: string;
};

type PublicMenuSearch = { table?: string | string[]; skipTable?: string | string[]; lang?: string | string[]; display?: string | string[]; menu?: string | string[]; src?: string | string[]; kiosk?: string | string[] };

async function getPublicMenu(restaurantSlug: string): Promise<(PublicRestaurantMenu & { selectedTables: string[] | null }) | null> {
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
        subscriptions: { where: planEntitlementWhere(), orderBy: {createdAt:"desc"}, take:1, select:{ selection:true,plan:{select:{maxMenuItems:true}} } },
        reservationSettings: true,
        reservationEvents: { where: { published: true, closesAt: { gt: new Date() } }, select: { id: true }, take: 1 },
        menuMedia: { where: { itemId: null, kind: "VIDEO" }, select: { id: true }, take: 1 },
        publicPage: { select: { isPublished: true } },
        menuBanners: {
          where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: { id: true, title: true, imageUrl: true, categoryId: true, destinationUrl: true, startDate: true, endDate: true },
        },
        phone: true,
        address: true,
        currency: true,
        locale: true,
        menuSecondaryLanguage: true,
        menuLanguages: true,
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
                galleryImageUrls: true,
                media: { select: { id: true, kind: true } },
                priceInCents: true,
                preparationMinutes: true,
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
  const accessPlan = restaurant.subscriptions[0];
  if (accessPlan?.selection) {
    const projected = selectedForPlan(restaurant.categories.flatMap(row=>row.menuItems),accessPlan.selection,"items",accessPlan.plan.maxMenuItems);
    const allowed = new Set(projected.map(item=>item.id));
    for (const category of restaurant.categories) category.menuItems = category.menuItems.filter(item=>allowed.has(item.id));
    restaurant.categories = restaurant.categories.filter(row=>row.menuItems.length);
  }
  const stockProjection = await inventoryAvailability(restaurant.id, restaurant.timezone, restaurant.currency);
  const operations = restaurantOperations(restaurant.operationsSettings), availability = orderingAvailability(operations, restaurant.timezone);

  const requestedLanguages = platformSetting?.enableMultiLanguage ? enabledMenuLanguages(restaurant.menuLanguages, restaurant.menuSecondaryLanguage) : [];
  const [orderingFeature, paymentFeature, smsState, languageFeature] = await Promise.all([
    getRestaurantPlanFeatureState(prisma, restaurant.id, "ordering"),
    getRestaurantPlanFeatureState(prisma, restaurant.id, "payments"),
    getSMSGlobalState(restaurant.id),
    requestedLanguages.length ? getRestaurantPlanFeatureState(prisma, restaurant.id, "multiLanguage") : null,
  ]);
  const languages = languageFeature?.enabled ? requestedLanguages : [];
  const language = languages[0];
  const orderingEnabled = restaurant.orderingMode === "ORDER_ACTIVE" && platformSetting?.enableOrdering !== false &&
    orderingFeature.enabled && availability.available;
  const takeawaySlots = restaurant.takeawayEnabled && orderingEnabled
    ? (await publicTakeawaySlots(restaurant.id)).filter(slot => !takeawayOnClosedDate(slot, operations.closedDates))
    : [];
  const today = restaurant.menuBanners.length ? localClock(new Date(), restaurant.timezone).date : "";
  const categorySlugs = new Map(restaurant.categories.map(({ id, slug }) => [id, slug]));
  const banners = restaurant.menuBanners.flatMap(({ id, title, imageUrl, categoryId, destinationUrl, startDate, endDate }) => {
    if ((startDate && startDate > today) || (endDate && endDate < today)) return [];
    const categorySlug = categoryId ? categorySlugs.get(categoryId) : undefined;
    return categoryId && !categorySlug ? [] : [{ id, title, imageUrl, categorySlug, destinationUrl }];
  });

  return {
    id: restaurant.id,
    name: restaurant.name,
    slug: restaurant.slug,
    description: restaurant.description,
    logoUrl: restaurant.logoUrl,
    coverUrl: restaurant.coverUrl,
    entryVideoUrl: restaurant.menuMedia[0] ? menuMediaUrl(restaurant.menuMedia[0].id, "VIDEO") : undefined,
    publicPageUrl: restaurant.publicPage?.isPublished ? publicRestaurantPagePath(restaurant.slug) : undefined,
    reservationUrl: reservationSettings(restaurant.reservationSettings).enabled || restaurant.reservationEvents.length ? reservationPath(restaurant.slug) : undefined,
    banners,
    phone: restaurant.phone,
    address: restaurant.address,
    orderingHours: operations.hoursEnabled ? operations.weekly : undefined,
    currency: restaurant.currency,
    locale: restaurant.locale,
    menuSecondaryLanguage: language,
    menuLanguages: languages,
    timezone: restaurant.timezone,
    orderingEnabled,
    selectedTables:selectionIds(accessPlan?.selection,"tables"),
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
    categories: restaurant.categories.map(({ menuTranslations: categoryTranslations, ...category }) => {
      const translations = publishedMenuTextsByLanguage(categoryTranslations, languages, sourceMenuTexts(category));
      return {
        ...category,
        translations,
        translated: language ? translations[language] : undefined,
        menuItems: category.menuItems.map(({ menuTranslations, media, ...item }) => {
          const { stockIssue, stockAvailable, stockUnavailableOptionIds, ...view } = stockProjection(item);
          const availableNow = itemAvailableAt(operations, item.id, restaurant.timezone);
          const groups = readModifierGroups(view.modifierGroups);
          const translations = publishedMenuTextsByLanguage(menuTranslations, languages, sourceMenuTexts({ ...item, modifierGroups: groups }));
          return {
            ...view,
            imageUrl: view.imageUrl ?? view.galleryImageUrls[0] ?? null,
            media: Object.fromEntries(media.map(asset => [asset.kind, menuMediaUrl(asset.id, asset.kind)])),
            isAvailable: item.isAvailable && stockAvailable && availableNow,
            availabilityIssue: stockIssue ?? (availableNow ? undefined : "schedule"),
            stockUnavailableOptionIds: stockUnavailableOptionIds.length ? stockUnavailableOptionIds : undefined,
            foodInfo: readFoodInfo(view.foodInfo),
            modifierGroups: groups,
            translations,
            translated: language ? translations[language] : undefined,
          };
        }),
      };
    }),
  };
}

async function getPublicMenuUrl(restaurantSlug: string, catalogPath?: string) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "127.0.0.1:3101";
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");

  const origin = `${protocol}://${host}`;
  return catalogPath ? new URL(catalogPath, origin).href : buildPublicOrderUrl(origin, restaurantSlug);
}

function fontFaceCss(fontName: string, fontUrl: string) {
  const safeFontName = fontName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

  return `@font-face{font-family:"${safeFontName}";src:url("${fontUrl}") format("woff2");font-display:swap;font-style:normal;font-weight:100 900;}`;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<PublicMenuParams>;
  searchParams?: Promise<PublicMenuSearch>;
}): Promise<Metadata> {
  noStore();
  const [{ restaurantSlug, menuSlug }, query = {}] = await Promise.all([params, searchParams]);
  const [platform, identity] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.restaurant.findFirst({ where: publicRestaurantWhere(restaurantSlug), select: { name: true, description: true } }),
  ]);
  const restaurant = publicMenuEnabled(platform) ? identity : null;
  const installable = restaurant && menuSlug === "main" && !query.table && !query.menu && query.display !== "tv";

  return {
    title: restaurant ? `${restaurant.name} - Menu` : "Menu not found",
    description: restaurant?.description ?? "Public restaurant menu",
    ...(installable ? {
      manifest: `/m/${encodeURIComponent(restaurantSlug)}/app.webmanifest`,
      appleWebApp: { capable: true, title: restaurant.name },
    } : {}),
  };
}

export default async function PublicMenuPage({
  params,
  searchParams,
}: {
  params: Promise<PublicMenuParams>;
  searchParams: Promise<PublicMenuSearch>;
}) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const loaded = await getPublicMenu(resolvedParams.restaurantSlug);
  if (!loaded) notFound();
  const {selectedTables,...restaurant}=loaded;
  if (resolvedSearchParams.kiosk !== undefined) {
    const id = resolvedSearchParams.kiosk;
    if (typeof id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) notFound();
    const device = await activeKiosk(prisma, restaurant.id, id);
    if (!device) notFound();
    if (restaurant.slug !== resolvedParams.restaurantSlug) redirect(kioskPath(restaurant.slug, id));
    const gatewayReady = device.allowOnline && restaurant.paymentsEnabled && await paymentProviderIsConfigured(restaurant.id);
    const payments = kioskPaymentChoices(device, restaurant.paymentMode ?? "BOTH", gatewayReady);
    return <SelfServiceKiosk restaurant={restaurant} device={device} payments={payments} />;
  }
  const requestedMenu = resolvedSearchParams.menu === undefined ? null : namedMenuSlug.safeParse(resolvedSearchParams.menu);
  if (requestedMenu && !requestedMenu.success) notFound();
  const catalog = requestedMenu?.success ? await prisma.restaurantMenu.findFirst({
    where: { restaurantId: restaurant.id, slug: requestedMenu.data, isPublished: true },
    select: { id: true, slug: true, name: true, categoryIds: true, days: true, opensAt: true, closesAt: true },
  }) : null;
  if (requestedMenu && !catalog) notFound();
  const catalogPath = catalog ? namedMenuPath(restaurant.slug, catalog.slug) : undefined;
  if (catalog) {
    if (!namedMenuAvailable(catalog, restaurant.timezone)) {
      const activeTable = typeof resolvedSearchParams.table === "string" ? resolvedSearchParams.table : undefined;
      return <main className="mx-auto max-w-xl space-y-4 px-5 py-14" dir="rtl">
        <h1 className="text-2xl font-bold">{catalog.name}</h1>
        <p>این منو در زمان دیگری در دسترس است.</p>
        <Link href={buildPublicOrderPath(restaurant.slug, activeTable)} className="inline-flex min-h-11 items-center underline">مشاهدهٔ منوی اصلی</Link>
      </main>;
    }
    const selected = new Set(catalog.categoryIds);
    restaurant.catalogName = catalog.name;
    restaurant.catalogId = catalog.id;
    restaurant.categories = restaurant.categories.filter(category => selected.has(category.id));
    const visibleSlugs = new Set(restaurant.categories.map(category => category.slug));
    restaurant.banners = restaurant.banners?.filter(banner => !banner.categorySlug || visibleSlugs.has(banner.categorySlug));
  }
  if (resolvedSearchParams.display === "tv") {
    if (restaurant.slug !== resolvedParams.restaurantSlug || resolvedParams.menuSlug !== "main") {
      redirect(`${catalogPath ?? buildPublicOrderPath(restaurant.slug)}?display=tv`);
    }
    const categories = restaurant.categories.map(category => ({
      id: category.id,
      name: category.name,
      items: category.menuItems.filter(item => item.isAvailable).map(({ id, name, imageUrl, priceInCents }) => ({
        id, name, imageUrl, priceInCents,
      })),
    })).filter(category => category.items.length > 0);
    return <TvMenu name={restaurant.catalogName ?? restaurant.name} currency={restaurant.currency} locale={restaurant.locale} categories={categories} />;
  }
  const requestedLanguage = secondaryMenuLanguage(resolvedSearchParams.lang);
  const language = requestedLanguage && restaurant.menuLanguages?.includes(requestedLanguage) ? requestedLanguage : undefined;

  const theme = resolvePublicMenuTheme(restaurant.themeSetting);
  const tableQuery = typeof resolvedSearchParams.table === "string" ? resolvedSearchParams.table : "";
  const tableToken = (resolvedParams.menuSlug === "main" ? tableQuery : resolvedParams.menuSlug).trim();
  const tableWhere = { ...(selectedTables?{id:{in:selectedTables}}:{}), restaurantId: restaurant.id, status: "ACTIVE", publicToken: tableToken } satisfies Prisma.TableWhereInput;
  if (restaurant.slug !== resolvedParams.restaurantSlug) {
    const originalTable = tableToken ? await prisma.table.findFirst({ where: tableWhere, select: { publicToken: true } }) : null;
    const path = catalogPath ?? buildPublicOrderPath(restaurant.slug, originalTable?.publicToken);
    const query = new URLSearchParams();
    if (catalogPath && originalTable) query.set("table", originalTable.publicToken);
    if (resolvedSearchParams.skipTable === "1") query.set("skipTable", "1");
    if (resolvedSearchParams.src === "qr") query.set("src", "qr");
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
          fromMenuQr={resolvedSearchParams.src === "qr"}
          initialLanguage={language}
          catalogPath={catalogPath}
          restaurant={restaurant}
          tables={tables}
          theme={theme}
        />
      </>
    );
  }

  const publicUrl = await getPublicMenuUrl(restaurant.slug, catalogPath);
  const tableScope = tableToken ? createHash("sha256").update(tableToken).digest("hex") : "";
  const checkoutScope = catalog ? `${tableScope}:catalog:${catalog.id}` : tableScope;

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
        analyticsQr={resolvedSearchParams.src === "qr"}
        analyticsTableToken={table?.code}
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
