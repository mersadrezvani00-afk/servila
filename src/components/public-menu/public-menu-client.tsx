"use client";
/* eslint-disable @next/next/no-img-element */

import type { CSSProperties, FormEvent, ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  ArrowLeft,
  ArrowUp,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  Clock3,
  Coffee,
  Eye,
  Heart,
  Info,
  Loader2,
  MapPin,
  MessageSquare,
  Minus,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
  UtensilsCrossed,
  Wifi,
  WifiOff,
  X,
  UserRound,
} from "lucide-react";

import { BrandLogo } from "@/components/branding/brand-logo";
import {
  createTableOrder,
  recoverTableOrder,
  type CreateTableOrderState,
} from "@/app/m/[restaurantSlug]/[menuSlug]/actions";
import { StartOrderPaymentButton } from "@/components/payments/start-payment-button";
import { formatTakeawayWindow } from "@/lib/takeaway-options";
import { MenuItemCard } from "@/components/public-menu/menu-item-card";
import { MenuLanguageSelect, useGuestMenuLanguage } from "@/components/public-menu/menu-language-select";
import { ItemModifierDialog } from "@/components/menu/item-modifier-dialog";
import { FoodInfoDisclosure } from "@/components/menu/food-info-disclosure";
import { DeliveryZoneFields } from "@/components/menu/delivery-zone-fields";
import { defaultRestaurantOperations, quoteDelivery } from "@/lib/restaurant-operation-options";
import { parseDeliveryPoint, type GeoPoint } from "@/lib/delivery-geo";
import { makeModifierCartLine, mergeModifierCartLine, modifierStartingPrice, reviewModifierCart, type ModifierCartLine, type ModifierSelection } from "@/lib/menu-modifiers";
import { useCustomerAccount } from "@/components/public-menu/customer-account-panel";
import { rewardDiscount, rewardDescription } from "@/lib/customer-account-options";
import { getPublicMenuBackgroundStyle, getPublicMenuColors, getPublicMenuPrimaryText } from "@/lib/theme-options";
import { useToast } from "@/components/ui/toast-provider";
import { formatLocalizedNumber } from "@/lib/localization";
import { menuCopy, menuMoney, menuUrlInLanguage } from "@/lib/guest-menu-copy";
import { enabledMenuLanguages, menuLanguages, type MenuLanguage } from "@/lib/menu-translations";
import { checkoutPhoneError } from "@/lib/mobile-phone";
import { matchesFoodInfo } from "@/lib/menu-food-info";
import {
  clearSubmittedCart,
  newPublicCheckoutKey,
  publicCheckoutForm,
  publicCheckoutGuestId,
  readPublicCheckout,
  storePublicCheckout,
  type CheckoutFields,
  type CheckoutRecord,
  type PendingCheckout,
} from "@/lib/public-checkout-attempt";
import {
  normalizeMenuSearch,
  type PublicMenuItem,
  type PublicMenuTheme,
  type PublicRestaurantMenu,
  withAlpha,
} from "@/lib/public-menu";
import styles from "./public-menu.module.css";
import { MenuVideo } from "./menu-media";
import { useMenuFavorites } from "./use-menu-favorites";
import { useMenuAnalytics } from "./use-menu-analytics";

type PublicMenuClientProps = {
  analyticsQr?: boolean;
  analyticsTableToken?: string;
  checkoutScope?: string;
  initialLanguage?: MenuLanguage;
  restaurant: PublicRestaurantMenu;
  publicUrl: string;
  theme: PublicMenuTheme;
  table: {
    id: string;
    name: string;
    code: string;
    sessionId: string;
  } | null;
};

type CartLine = ModifierCartLine;

type WaiterRequestType =
  | "CALL_WAITER"
  | "ADD_ORDER_HELP"
  | "ISSUE"
  | "PAYMENT_REQUEST";

type WaiterRequestStatus =
  | { type: "idle"; message?: string }
  | { type: "success"; message: string }
  | { type: "error"; message: string };

const waiterRequestOptions: Array<{
  value: WaiterRequestType;
  label: string;
}> = [
  { value: "CALL_WAITER", label: "فراخوان گارسون" },
  { value: "ADD_ORDER_HELP", label: "کمک برای سفارش" },
  { value: "ISSUE", label: "مشکل یا درخواست دیگر" },
  { value: "PAYMENT_REQUEST", label: "درخواست صورتحساب" },
];

const createTableOrderInitialState: CreateTableOrderState = {
  success: false,
  message: "",
};

function availabilityMessage(item: PublicMenuItem) {
  switch (item.availabilityIssue) {
    case "inventory": return "موجودی این غذا کافی نیست.";
    case "required-options": return "موجودی گزینه‌های لازم برای سفارش کافی نیست.";
    case "schedule": return "این غذا در ساعت فعلی سرو نمی‌شود.";
    default: return "این غذا فعلاً قابل سفارش نیست.";
  }
}

function orderMessage(state: CreateTableOrderState, language: MenuLanguage) {
  if (language === "fa" || !state.message) return state.message;
  if (state.success) return menuCopy(language, state.data?.canStartOnlinePayment
    ? "برای تأیید سفارش، پرداخت آنلاین را ادامه دهید."
    : "سفارش ثبت شد. آخرین وضعیت را در پیگیری ببینید.");
  if (state.errorCode === "ORD_250") return menuCopy(language, "این بازه دیگر قابل رزرو نیست.");
  if (state.errorCode === "ORDER_ATTEMPT_NOT_FOUND") return menuCopy(language, "این سفارش هنوز پیدا نشده است.");
  if (state.errorCode === "ORD_220" || state.errorCode === "IDEMPOTENCY_KEY_CONFLICT") return menuCopy(language, "سبد یا موجودی تغییر کرده است. سفارش را بررسی کنید.");
  return menuCopy(language, "ثبت سفارش تأیید نشد. دوباره تلاش کنید.");
}

function cartOptionsLabel(line: CartLine, item: PublicMenuItem | undefined, language: MenuLanguage) {
  const selections = line.selections.map(({ groupId, optionId }) => {
    const group = item?.modifierGroups?.find(group => group.id === groupId);
    const option = group?.options.find(option => option.id === optionId);
    if (!group || !option) return null;
    const translated = item?.translated?.groups?.[groupId];
    return `${translated?.name ?? group.name}: ${translated?.options?.[optionId] ?? option.name}`;
  });
  return selections.every(Boolean) ? selections.join(language === "en" ? ", " : "، ") : line.summary;
}

export function PublicMenuClient({
  analyticsQr = false,
  analyticsTableToken,
  checkoutScope,
  initialLanguage,
  restaurant,
  publicUrl,
  theme,
  table,
}: PublicMenuClientProps) {
  const { emit: trackMenu, getVisitId } = useMenuAnalytics(restaurant.id, restaurant.slug, analyticsQr, analyticsTableToken);
  const router = useRouter();
  const availableLanguages = enabledMenuLanguages(restaurant.menuLanguages, restaurant.menuSecondaryLanguage);
  const { language, select: selectLanguage } = useGuestMenuLanguage(availableLanguages, initialLanguage);
  const copy = useCallback((message: string) => menuCopy(language, message), [language]);
  const locale = language === "fa" ? restaurant.locale : menuLanguages[language].locale;
  const dateLocale = menuLanguages[language].locale;
  const [menuRefreshing, startMenuRefresh] = useTransition();
  const [query, setQuery] = useState("");
  const [foodLabel, setFoodLabel] = useState("");
  const [declaredAbsence, setDeclaredAbsence] = useState("");
  const [foodFiltersOpen, setFoodFiltersOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState("all");
  const [alternativeId, setAlternativeId] = useState<string | null>(null);
  const [draftCart, setCart] = useState<unknown[]>([]);
  const [modifierItem, setModifierItem] = useState<{ itemId: string; lineKey?: string; selections?: ModifierSelection[] } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [systemPrefersDark, setSystemPrefersDark] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [note, setNote] = useState("");
  const [fulfillmentType, setFulfillmentType] = useState<"DINE_IN" | "TAKEAWAY" | "DELIVERY">(
    !table && restaurant.orderMode === "TABLE"
      ? restaurant.takeawayEnabled ? "TAKEAWAY" : restaurant.deliveryEnabled ? "DELIVERY" : "DINE_IN"
      : "DINE_IN",
  );
  const [takeawaySlotId, setTakeawaySlotId] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryZoneId, setDeliveryZoneId] = useState(""), [deliveryPostalCode, setDeliveryPostalCode] = useState("");
  const [deliveryPoint, setDeliveryPoint] = useState<GeoPoint>();
  const { data: account, loading: accountLoading, error: accountError, refresh: refreshAccount } = useCustomerAccount(restaurant.slug, restaurant.customerAccountEnabled === true);
  const favorites = useMenuFavorites(restaurant.id, account?.customer?.id, !accountLoading && (!accountError || Boolean(account)));
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const showFavorites = favoritesOnly && favorites.ready;
  const [rewardId, setRewardId] = useState("");
  const [checkout, setCheckout] = useState<CheckoutRecord | null>(null);
  const [restoredCheckout, setRestoredCheckout] = useState<CheckoutRecord | null>(null);
  const [checkoutStorageUnavailable, setCheckoutStorageUnavailable] = useState(false);
  const [checkoutRequest, setCheckoutRequest] = useState<"place" | "recover" | null>(null);
  const checkoutInFlight = useRef(false);
  const mounted = useRef(false);
  const isPending = checkoutRequest !== null;
  const pendingCheckout = checkout?.status === "pending" ? checkout : null;
  const checkoutLocked = !hydrated || isPending || pendingCheckout !== null;
  useEffect(() => {
    if (!hydrated || pendingCheckout?.fields || !account?.customer) return;
    setCustomerName((current) => current || account.customer?.name || "");
    setCustomerPhone(account.customer.phone);
    const address = account.addresses.find((entry) => entry.isDefault);
    if (address) setDeliveryAddress((current) => current || address.address);
  }, [account, hydrated, pendingCheckout]);
  const [cartOpen, setCartOpen] = useState(false);
  const [waiterPanelOpen, setWaiterPanelOpen] = useState(false);
  const [waiterRequestType, setWaiterRequestType] =
    useState<WaiterRequestType>("CALL_WAITER");
  const [waiterMessage, setWaiterMessage] = useState("");
  const [waiterRequestStatus, setWaiterRequestStatus] =
    useState<WaiterRequestStatus>({ type: "idle" });
  const [isSendingWaiterRequest, setIsSendingWaiterRequest] = useState(false);
  const [isWaiterRequestCoolingDown, setIsWaiterRequestCoolingDown] =
    useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [hybridMode, setHybridMode] = useState<"table" | "open">(
    table ? "table" : "open",
  );
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "ONLINE" | "WALLET">(
    restaurant.paymentMode === "ONLINE_ONLY" ? "ONLINE" : "CASH",
  );
  const [orderState, setOrderState] = useState(createTableOrderInitialState);
  const toast = useToast();

  const formatMoney = useMemo(
    () => (valueInMinorUnits: number) => menuMoney(valueInMinorUnits, restaurant.currency, language, restaurant.locale),
    [restaurant.currency, restaurant.locale, language],
  );

  function formatItemPrice(item: PublicMenuItem) {
    const price = formatMoney(modifierStartingPrice(item.priceInCents, item.modifierGroups));
    return item.modifierGroups?.length ? `${copy("از")} ${price}` : price;
  }

  const storageKey = `menu-cart:${restaurant.slug}:${table?.code ?? "walk-in"}${restaurant.catalogId ? `:catalog:${restaurant.catalogId}` : ""}`;
  const checkoutStorageKey = `menu-checkout:${restaurant.id}:${checkoutScope ?? table?.code ?? ""}`;
  const allItemsById = useMemo(() => new Map(restaurant.categories.flatMap(category => category.menuItems).map(item => [item.id, item])), [restaurant.categories]);
  const availableItemsById = useMemo(() => new Map([...allItemsById].filter(([, item]) => item.isAvailable)), [allItemsById]);
  const reviewedCart = useMemo(() => reviewModifierCart(draftCart, allItemsById), [allItemsById, draftCart]);
  const cart = pendingCheckout?.cart ?? reviewedCart.lines;
  const cartChanges = pendingCheckout ? [] : reviewedCart.changes;
  const cartNeedsReview = cartChanges.length > 0;
  const cartEditLocked = checkoutLocked || cartNeedsReview;
  const menuCategories = useMemo(() => {
    const displayText = <T extends { name: string; description: string | null; translated?: PublicMenuItem["translated"]; translations?: PublicMenuItem["translations"] }>(entry: T) => {
      const translated = language === "fa" ? undefined : entry.translations?.[language] ?? (restaurant.menuSecondaryLanguage === language ? entry.translated : undefined);
      return { ...entry, translated, name: translated?.name ?? entry.name, description: translated?.description ?? entry.description };
    };
    return restaurant.categories.map(category => ({ ...displayText(category), menuItems: category.menuItems.map(displayText) }));
  }, [language, restaurant.categories, restaurant.menuSecondaryLanguage]);
  const displayedItems = useMemo(() => new Map(menuCategories.flatMap(category => category.menuItems).map(item => [item.id, item])), [menuCategories]);
  const searchIndex = useMemo(() => new Map([...displayedItems].map(([id, item]) => {
    const original = allItemsById.get(id);
    return [id, [item.name, item.description, original?.name, original?.description, item.translated?.name, item.translated?.description]
      .map(text => normalizeMenuSearch(text ?? ""))];
  })), [allItemsById, displayedItems]);
  const foodOptions = useMemo(() => {
    const unique = (select: (item: PublicMenuItem) => string[] | undefined) => new Map([...allItemsById.values()]
      .flatMap(item => select(item) ?? [])
      .map(term => [normalizeMenuSearch(term), term] as const));
    return { labels: unique(item => item.foodInfo?.labels), absences: unique(item => item.foodInfo?.doesNotContain) };
  }, [allItemsById]);
  const activeFoodLabel = foodOptions.labels.has(foodLabel) ? foodLabel : "";
  const activeAbsence = foodOptions.absences.has(declaredAbsence) ? declaredAbsence : "";
  const foodFiltered = Boolean(activeFoodLabel || activeAbsence);
  const openedModifierItem = modifierItem ? displayedItems.get(modifierItem.itemId) : undefined;
  const refreshMenu = useCallback(() => startMenuRefresh(() => router.refresh()), [router]);

  useEffect(() => {
    if (!alternativeId) return;
    const item = document.getElementById(`menu-item-${alternativeId}`);
    item?.focus({ preventScroll: true });
    item?.scrollIntoView({ block: "start" });
    setAlternativeId(null);
  }, [alternativeId]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (hydrated) return;
    const saved = readPublicCheckout(checkoutStorageKey);
    if (saved) {
      setCheckout(saved);
      setRestoredCheckout(saved);
      setCartOpen(true);
      if (saved.status === "pending") {
        const fields = saved.fields;
        if (fields) {
          setCustomerName(fields.customerName);
          setCustomerPhone(fields.customerPhone);
          setRewardId(fields.customerRewardId);
          setNote(fields.note);
          setDeliveryAddress(fields.deliveryAddress);
          setDeliveryZoneId(fields.deliveryZoneId);
          setDeliveryPoint(parseDeliveryPoint(fields.deliveryPoint));
          setDeliveryPostalCode(fields.deliveryPostalCode);
        }
        setFulfillmentType(saved.fulfillmentType);
        setTakeawaySlotId(saved.takeawaySlotId ?? "");
        setPaymentMethod(saved.paymentMethod);
        if (saved.fulfillmentType === "DINE_IN") setHybridMode(saved.tableCode ? "table" : "open");
      }
    }
    try {
      const stored = window.localStorage.getItem(saved?.status === "pending" ? saved.cartStorageKey : storageKey);
      if (stored) {
        const snapshot = JSON.parse(stored);
        if (Array.isArray(snapshot)) setCart(snapshot.slice(0, 50));
      }
    } catch {
      // Local storage is a progressive enhancement.
    } finally {
      setHydrated(true);
    }
  }, [hydrated, checkoutStorageKey, storageKey]);

  useEffect(() => {
    if (cartNeedsReview) setCartOpen(true);
  }, [cartNeedsReview]);

  const runCheckout = useCallback(async (record: CheckoutRecord, request: "place" | "recover") => {
    if (checkoutInFlight.current) return;
    checkoutInFlight.current = true;
    setCheckoutRequest(request);
    setOrderState(createTableOrderInitialState);
    try {
      const context = {
        idempotencyKey: record.idempotencyKey,
        tableCode: record.tableCode,
        tableSessionId: record.tableSessionId,
        fulfillmentType: record.fulfillmentType,
        takeawaySlotId: record.takeawaySlotId,
      };
      const recovery = { ...context, restaurantSlug: restaurant.slug };
      let result: CreateTableOrderState;
      if (request === "place" && record.status === "pending" && record.fields) {
        const form = publicCheckoutForm(record, restaurant.slug, record.fields);
        const visitId = getVisitId();
        if (visitId) form.set("menuVisitId", visitId);
        if (restaurant.catalogId) form.set("catalogId", restaurant.catalogId);
        const guestId = publicCheckoutGuestId(restaurant.id);
        if (guestId) form.set("guestId", guestId);
        result = await createTableOrder(createTableOrderInitialState, form);
      } else {
        result = await recoverTableOrder(recovery);
      }
      if (result.errorCode === "IDEMPOTENCY_KEY_CONFLICT") {
        // A reopened tab may have collected different contact details while the original request was in flight.
        const original = await recoverTableOrder(recovery);
        result = original.success ? original : { ...result, retryable: true };
      }
      if (!mounted.current) return;
      setOrderState(result);

      if (result.success && result.data) {
        if (record.status === "pending") {
          clearSubmittedCart(record);
          setCart([]);
          setRewardId("");
          setCustomerName("");
          setPhoneTouched(false);
          setNote("");
          setTakeawaySlotId("");
          void refreshAccount();
          if (request === "place" && result.data.created) toast.success(orderMessage(result, language));
        }
        const confirmed = {
          ...context,
          status: "confirmed" as const,
        };
        storePublicCheckout(checkoutStorageKey, confirmed, record.idempotencyKey);
        setCheckout(confirmed);
      } else {
        const notFound = result.errorCode === "ORDER_ATTEMPT_NOT_FOUND";
        if (result.retryable === false || (notFound && record.status === "confirmed")) {
          storePublicCheckout(checkoutStorageKey, null, record.idempotencyKey);
          setCheckout(null);
        }
        if (!notFound && result.errorCode !== "INVALID_PHONE") toast.error(orderMessage(result, language));
        if (["ORD_210", "ORD_211", "ORD_220", "ORD_250"].includes(result.errorCode ?? "")) refreshMenu();
      }
    } catch {
      if (!mounted.current) return;
      setOrderState({
        success: false,
        message: "ارتباط قطع شد. پس از وصل شدن، نتیجهٔ همین سفارش را بررسی کنید.",
      });
    } finally {
      checkoutInFlight.current = false;
      if (mounted.current) setCheckoutRequest(null);
    }
  }, [checkoutStorageKey, getVisitId, refreshAccount, refreshMenu, restaurant.catalogId, restaurant.id, restaurant.slug, toast, language]);

  useEffect(() => {
    if (!restoredCheckout || !isOnline) return;
    setRestoredCheckout(null);
    void runCheckout(restoredCheckout, "recover");
  }, [isOnline, restoredCheckout, runCheckout]);

  useEffect(() => {
    if (theme.colorMode !== "auto") return;
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemPrefersDark(mediaQuery.matches);
    sync();
    mediaQuery.addEventListener("change", sync);
    return () => mediaQuery.removeEventListener("change", sync);
  }, [theme.colorMode]);

  useEffect(() => {
    const sync = () => setIsOnline(window.navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const preferDark =
    theme.colorMode === "dark" ||
    (theme.colorMode === "auto" && systemPrefersDark);
  const density = theme.layoutDensity ?? "default";
  const spacing = density === "compact" ? 12 : density === "spacious" ? 24 : 18;
  const radius =
    theme.radiusStyle === "pill" ? "2rem" : theme.borderRadius;
  const buttonRadius =
    theme.radiusStyle === "pill" ? "999px" : theme.borderRadius;
  const { background: effectiveBackground, text: effectiveText, surface, dark } = getPublicMenuColors(theme, preferDark);
  const primaryText = getPublicMenuPrimaryText(theme);
  const elevatedSurface = `color-mix(in srgb, ${surface} 90%, ${effectiveText} 10%)`;
  const mutedText = `color-mix(in srgb, ${effectiveText} 72%, transparent)`;
  const border = `color-mix(in srgb, ${theme.primaryColor} 18%, transparent)`;
  const subtleBorder = `color-mix(in srgb, ${effectiveText} 10%, transparent)`;
  const shadow = `0 22px 65px ${dark ? "rgb(0 0 0 / 0.28)" : withAlpha(theme.textColor, "12")}`;
  const pageStyle = {
    ...getPublicMenuBackgroundStyle(theme.backgroundPattern, theme.primaryColor),
    "--menu-accent": theme.primaryColor,
    "--menu-bg": effectiveBackground,
    "--menu-border": border,
    "--menu-control-radius": buttonRadius,
    "--menu-field": `color-mix(in srgb, ${surface} 45%, ${effectiveBackground})`,
    "--menu-item-gap": `${Math.max(6, spacing / 2)}px`,
    "--menu-muted": mutedText,
    "--menu-price": `color-mix(in srgb, ${theme.primaryColor} 42%, ${effectiveText})`,
    "--menu-primary-text": primaryText,
    "--menu-radius": radius,
    "--menu-section-gap": `${spacing + 6}px`,
    "--menu-surface": surface,
    "--menu-text": effectiveText,
    backgroundColor: effectiveBackground,
    color: effectiveText,
    colorScheme: dark ? "dark" : "light",
    fontFamily: theme.fontFamily,
  } as CSSProperties;
  const panelStyle: CSSProperties = {
    backgroundColor: surface,
    borderColor: border,
    borderRadius: radius,
  };
  const fieldStyle: CSSProperties = {
    backgroundColor: effectiveBackground,
    borderColor: subtleBorder,
    borderRadius: buttonRadius,
    color: effectiveText,
    textAlign: "start",
  };
  const primaryButtonStyle: CSSProperties = {
    backgroundColor: theme.primaryColor,
    borderRadius: buttonRadius,
    color: primaryText,
  };

  const effectiveTable =
    fulfillmentType !== "DINE_IN" || (restaurant.orderMode === "HYBRID" && hybridMode === "open") ? null : table;
  const normalizedQuery = normalizeMenuSearch(query);
  const filteredCategories = useMemo(() => {
    return menuCategories
      .map((category) => ({
        ...category,
        menuItems: category.menuItems.filter(item => (!showFavorites || favorites.ids.has(item.id)) && matchesFoodInfo(item.foodInfo, activeFoodLabel, activeAbsence) &&
          (!normalizedQuery || searchIndex.get(item.id)?.some(term => term.includes(normalizedQuery)))),
      }))
      .filter((category) => category.menuItems.length > 0);
  }, [normalizedQuery, menuCategories, searchIndex, activeFoodLabel, activeAbsence, showFavorites, favorites.ids]);
  const visibleCategories = useMemo(() => activeCategory === "all"
    ? filteredCategories : filteredCategories.filter(category => category.slug === activeCategory),
  [activeCategory, filteredCategories]);
  const featuredItems = activeCategory === "all" && !normalizedQuery && !foodFiltered && !showFavorites
    ? menuCategories.flatMap(category => category.menuItems
      .filter(item => item.isFeatured && item.isAvailable && item.imageUrl)
      .map(item => ({ item, category }))).slice(0, 2)
    : [];
  const featuredCategory = featuredItems.every(entry => entry.category.id === featuredItems[0]?.category.id)
    ? featuredItems[0]?.category
    : undefined;
  const hasPublishedItems = restaurant.categories.some(
    (category) => category.menuItems.length > 0,
  );
  const cartTotal = cart.reduce(
    (sum, line) => sum + line.priceInCents * line.quantity,
    0,
  );
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      const viewed = entries.filter(entry => entry.intersectionRatio >= 0.5 && !document.hidden);
      const ids = viewed.map(entry => entry.target.id.slice("menu-item-".length));
      for (const { target } of viewed) observer.unobserve(target);
      for (let index = 0; index < ids.length; index += 30) void trackMenu({ items: ids.slice(index, index + 30) });
    }, { threshold: 0.5 });
    document.querySelectorAll("article.menu-item-card[id^='menu-item-']").forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [visibleCategories, trackMenu]);
  const selectedReward = account?.rewards.find((reward) => reward.id === rewardId && reward.status === "ISSUED" && new Date(reward.expiresAt) > new Date());
  const rewardPricingLines = cart.map((line) => ({ menuItemId: line.id, quantity: line.quantity, unitPriceInCents: line.priceInCents, basePriceInCents: availableItemsById.get(line.id)?.priceInCents ?? 0 }));
  const discount = selectedReward ? rewardDiscount(selectedReward, cartTotal, rewardPricingLines) : 0;
  let deliveryFee = 0, deliveryError = "";
  try { deliveryFee = quoteDelivery({ ...defaultRestaurantOperations(), deliveryZones: restaurant.deliveryZones ?? [] }, { fulfillmentType, zoneId: deliveryZoneId, postalCode: deliveryPostalCode, point: deliveryPoint, subtotal: cartTotal, discount }).fee; }
  catch (error) { deliveryError = error instanceof Error ? error.message : "محدودهٔ ارسال را بررسی کنید."; }
  const payableTotal = cartTotal - discount + deliveryFee;
  const walletAmount = account?.currentWalletBalance ?? 0;
  const walletReady = Boolean(account?.customer && walletAmount >= payableTotal && payableTotal > 0);
  const paymentOptions = [
    ...(restaurant.paymentMode !== "CASH_ONLY" ? [{ label: copy("پرداخت آنلاین"), value: "ONLINE" as const }] : []),
    ...(restaurant.paymentMode !== "ONLINE_ONLY" ? [{ label: copy("پرداخت نقدی"), value: "CASH" as const }] : []),
    ...(walletReady || paymentMethod === "WALLET" ? [{ label: copy("کیف پول"), value: "WALLET" as const }] : []),
  ];
  const accountHref = `/m/${restaurant.slug}/account?returnTo=${encodeURIComponent(menuUrlInLanguage(`/m/${restaurant.slug}/${table?.code ?? "main"}${table ? "" : "?skipTable=1"}`, language))}`;
  const needsTableQr = restaurant.orderingEnabled && restaurant.orderMode === "TABLE" && !table;
  const canOrder = restaurant.orderingEnabled && (!needsTableQr || fulfillmentType !== "DINE_IN");
  const checkoutStarted = cartCount > 0 && canOrder;
  useEffect(() => { if (checkoutStarted) void trackMenu({ checkout: true }); }, [checkoutStarted, trackMenu]);
  const showCart = canOrder || checkout !== null || orderState.success || cartNeedsReview;
  const showMobileCart = showCart && Boolean(cartCount > 0 || checkout || orderState.success || cartNeedsReview);
  const showFoodFilters = foodOptions.labels.size > 0 || foodOptions.absences.size > 0;
  const { address, phone, orderingHours } = restaurant;
  const hasOrderingHours = Boolean(orderingHours?.length);
  const description = restaurant.description?.trim();
  const descriptionBreak = description?.search(/\r?\n|[.!?؟](?=\s)/u) ?? -1;
  const descriptionIntro = descriptionBreak < 0 ? description : description?.slice(0, descriptionBreak + 1).trimEnd();
  const hasRestaurantInfo = Boolean(address || phone || hasOrderingHours || description);
  const orderingUnavailableReason = restaurant.orderingMode === "ORDER_ACTIVE" ? restaurant.orderingUnavailableReason : undefined;
  const showDraft = !orderState.success || cartCount > 0 || cartNeedsReview;
  const needsCheckoutDetails = Boolean(pendingCheckout && !pendingCheckout.fields &&
    orderState.errorCode === "ORDER_ATTEMPT_NOT_FOUND");
  const pickupSlot = restaurant.takeawaySlots?.find(slot => slot.id === takeawaySlotId);
  const pickupUnavailable = fulfillmentType === "TAKEAWAY" && Boolean(takeawaySlotId) && !pickupSlot?.remaining;
  const phoneRequired = restaurant.smsEnabled || fulfillmentType === "DELIVERY";
  const phoneError = orderState.errorCode === "INVALID_PHONE" ? orderState.message
    : phoneTouched ? checkoutPhoneError(customerPhone, phoneRequired) : "";
  const canPlaceOrder =
    canOrder &&
    !cartNeedsReview &&
    (!checkoutLocked || needsCheckoutDetails) &&
    cart.length > 0 &&
    isOnline &&
    !deliveryError &&
    (!pickupUnavailable || Boolean(pendingCheckout)) &&
    !isPending &&
    (!phoneRequired || Boolean(customerPhone.trim())) &&
    (fulfillmentType !== "DELIVERY" || deliveryAddress.trim().length >= 5) &&
    (!rewardId || Boolean(selectedReward && discount > 0)) &&
    (paymentMethod !== "WALLET" || walletReady) &&
    (payableTotal === 0 || paymentMethod !== "ONLINE" || restaurant.paymentsEnabled);

  function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPlaceOrder || checkoutInFlight.current) return;
    const form = new FormData(event.currentTarget);
    const text = (field: string) => String(form.get(field) ?? "");
    if (checkoutPhoneError(text("customerPhone"), phoneRequired)) {
      setPhoneTouched(true);
      event.currentTarget.querySelector<HTMLInputElement>("#customerPhone")?.focus();
      return;
    }
    const fields: CheckoutFields = {
      customerName: text("customerName"),
      customerPhone: text("customerPhone"),
      customerRewardId: rewardId,
      note: text("note"),
      deliveryAddress: text("deliveryAddress"),
      deliveryZoneId: text("deliveryZoneId"),
      deliveryPoint: text("deliveryPoint") || undefined,
      deliveryPostalCode: text("deliveryPostalCode"),
    };
    const attempt: PendingCheckout = pendingCheckout ? { ...pendingCheckout, fields } : {
      status: "pending",
      idempotencyKey: newPublicCheckoutKey(),
      cartStorageKey: storageKey,
      cart,
      tableCode: effectiveTable?.code ?? "",
      tableSessionId: effectiveTable?.sessionId ?? "",
      fulfillmentType,
      takeawaySlotId: fulfillmentType === "TAKEAWAY" && takeawaySlotId ? takeawaySlotId : undefined,
      paymentMethod,
      fields,
    };
    writeDraftCart(attempt.cart, attempt.cartStorageKey);
    setCheckoutStorageUnavailable(!storePublicCheckout(checkoutStorageKey, attempt, attempt.idempotencyKey));
    setCheckout(attempt);
    void runCheckout(attempt, "place");
  }

  function writeDraftCart(lines: CartLine[], key = storageKey) {
    try { window.localStorage.setItem(key, JSON.stringify(lines)); } catch { /* Storage is optional. */ }
  }

  function editDraftCart(lines: CartLine[]) {
    setCart(lines);
    writeDraftCart(lines);
  }

  function addToCart(item: PublicMenuItem) {
    if (
      cartEditLocked ||
      !canOrder ||
      !item.isAvailable ||
      !availableItemsById.has(item.id)
    ) {
      return;
    }
    if (item.modifierGroups?.length) { setModifierItem({ itemId: item.id }); return; }
    confirmModifierLine(makeModifierCartLine(item));
  }

  function confirmModifierLine(selected: CartLine) {
    if (cartEditLocked || !canOrder) return;
    const item = availableItemsById.get(selected.id);
    if (!item) return;
    try {
      const officialLine = makeModifierCartLine(item, selected.selections, selected.quantity);
      editDraftCart(mergeModifierCartLine(cart, officialLine, modifierItem?.lineKey));
      setModifierItem(null);
    } catch (error) { toast.error(error instanceof Error ? error.message : "انتخاب‌ها ثبت نشد."); }
  }

  function increaseLine(lineId: string) {
    if (cartEditLocked) return;
    editDraftCart(
      cart.map((line) =>
        line.key === lineId
          ? { ...line, quantity: Math.min(line.quantity + 1, 99) }
          : line,
      ),
    );
  }

  function decreaseLine(lineId: string) {
    if (cartEditLocked) return;
    editDraftCart(
      cart
        .map((line) =>
          line.key === lineId
            ? { ...line, quantity: line.quantity - 1 }
            : line,
        )
        .filter((line) => line.quantity > 0),
    );
  }

  function removeLine(lineId: string) {
    if (cartEditLocked) return;
    editDraftCart(cart.filter((line) => line.key !== lineId));
  }

  function selectCategory(slug: string) {
    setActiveCategory(slug);
    if (slug !== "all") {
      window.requestAnimationFrame(() => {
        document
          .getElementById(`category-${slug}`)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  async function shareMenu() {
    const shareUrl = menuUrlInLanguage(publicUrl, language);
    try {
      if (navigator.share) {
        await navigator.share({ title: restaurant.name, url: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        toast.success("لینک منو کپی شد.");
      }
    } catch {
      // Closing the native share dialog is not an error.
    }
  }

  async function submitWaiterRequest() {
    if (
      !effectiveTable ||
      isSendingWaiterRequest ||
      isWaiterRequestCoolingDown
    ) {
      return;
    }
    setIsSendingWaiterRequest(true);
    setWaiterRequestStatus({ type: "idle" });
    try {
      const response = await fetch(
        `/api/public/${restaurant.slug}/waiter-requests`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tableId: effectiveTable.id,
            tableToken: effectiveTable.code,
            tableSessionId: effectiveTable.sessionId,
            type: waiterRequestType,
            message: waiterMessage,
          }),
        },
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        merged?: boolean;
      } | null;
      if (!response.ok) {
        throw new Error(payload?.error ?? "درخواست ارسال نشد.");
      }
      const message = payload?.merged
        ? "درخواست قبلی میز شما به‌روزرسانی شد."
        : "درخواست شما برای کارکنان رستوران ارسال شد.";
      setWaiterRequestStatus({ type: "success", message });
      toast.success(message);
      setWaiterMessage("");
      setIsWaiterRequestCoolingDown(true);
      window.setTimeout(() => setIsWaiterRequestCoolingDown(false), 30_000);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "درخواست ارسال نشد.";
      setWaiterRequestStatus({ type: "error", message });
      toast.error(message);
    } finally {
      setIsSendingWaiterRequest(false);
    }
  }

  return (
    <main
      className="min-h-screen"
      id="public-menu-top"
      data-card-style={theme.cardStyle ?? "carded"}
      data-color-mode={theme.colorMode ?? "light"}
      data-layout-density={density}
      dir={menuLanguages[language].direction}
      lang={language}
      style={pageStyle}
    >
      {!isOnline ? (
        <div
          className="sticky top-0 z-[70] flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium"
          style={{
            backgroundColor: theme.accentColor,
            color: effectiveBackground,
          }}
        >
          <WifiOff className="size-4" />
          {copy("اتصال اینترنت قطع است؛ ثبت سفارش تا برقراری اتصال غیرفعال شده.")}
        </div>
      ) : null}

      <header className={styles.masthead} data-has-cover={Boolean(restaurant.coverUrl)}>
        {restaurant.coverUrl ? (
          <div aria-hidden="true" className={styles.coverLayer}>
            <img alt="" className={styles.cover} src={restaurant.coverUrl} />
          </div>
        ) : null}
        <div className={`${styles.shell} ${styles.heroInner}`}>
          <div className={styles.mastbar} dir="rtl">
            <div className={styles.brand}>
              {restaurant.logoUrl ? <img alt="" src={restaurant.logoUrl} /> : <UtensilsCrossed aria-hidden="true" className="size-4" />}
            </div>
            <div
              className={styles.heroTools}
              data-has-extras={Boolean(availableLanguages.length || restaurant.customerAccountEnabled)}
              dir={menuLanguages[language].direction}
            >
              {availableLanguages.length ? (
                <MenuLanguageSelect languages={availableLanguages} value={language} onChange={selectLanguage} style={fieldStyle} />
              ) : null}
              {restaurant.customerAccountEnabled ? (
                <Link href={accountHref} className={styles.heroButton}>
                  <UserRound aria-hidden="true" className="size-4" />
                  {account?.customer ? copy("حساب من") : copy("ورود / عضویت")}
                </Link>
              ) : null}
              <button aria-label={copy("اشتراک‌گذاری منو")} className={styles.heroButton} onClick={shareMenu} type="button">
                <Share2 aria-hidden="true" className="size-4" />
                <span className={styles.shareLabel}>{copy("اشتراک‌گذاری منو")}</span>
              </button>
            </div>
          </div>
          <div className={styles.heroCaption}>
            {effectiveTable ? (
              <div className="mb-1 flex flex-wrap gap-2">
                <span className={styles.heroChip}><Wifi aria-hidden="true" className="size-3" />{copy("جلسه فعال")}</span>
                <span className={styles.heroChip}><UtensilsCrossed aria-hidden="true" className="size-3" />{copy("میز")} · <bdi>{effectiveTable.name}</bdi></span>
              </div>
            ) : canOrder ? (
              <span className={styles.heroChip}><Coffee aria-hidden="true" className="size-3" />{copy("سفارش بدون میز")}</span>
            ) : null}
            <h1 className={styles.heroTitle}><bdi>{restaurant.name}</bdi></h1>
            {restaurant.catalogName ? <p className="font-semibold" dir="auto">{restaurant.catalogName}</p> : null}
            {descriptionIntro ? <p className={styles.heroDescription}><bdi>{descriptionIntro}</bdi></p> : null}
          </div>
          <div className={styles.heroMeta}>
              {restaurant.reservationUrl ? <RestaurantHeaderLink href={restaurant.reservationUrl} icon={<Clock3 aria-hidden="true" className="size-4" />} label={copy("رزرو میز و رویداد")} /> : null}
              <RestaurantHeaderLink href={`/m/${restaurant.slug}/reviews`} icon={<MessageSquare aria-hidden="true" className="size-4" />} label={copy("نظر مشتریان")} />
              {restaurant.publicPageUrl ? <RestaurantHeaderLink href={restaurant.publicPageUrl} icon={<Info aria-hidden="true" className="size-4" />} label={copy("معرفی مجموعه")} /> : null}
              {orderingHours?.length ? (
                <RestaurantHeaderLink href="#public-menu-hours" icon={<Clock3 aria-hidden="true" className="size-4" />} label={copy("ساعات سفارش‌گیری")}>
                  {orderingHours.length <= 2 ? <OrderingHours windows={orderingHours} language={language} /> : null}
                </RestaurantHeaderLink>
              ) : null}
              {address ? (
                <RestaurantHeaderLink href="#public-menu-address" icon={<MapPin aria-hidden="true" className="size-4" />} label={copy("نشانی رستوران")}>
                  <bdi className={styles.heroAddress}>{address}</bdi>
                </RestaurantHeaderLink>
              ) : phone ? (
                <RestaurantHeaderLink href="#public-menu-phone" icon={<Phone aria-hidden="true" className="size-4" />} label={copy("تلفن")}>
                  <bdi dir="ltr">{phone}</bdi>
                </RestaurantHeaderLink>
              ) : null}
              {!address && !phone && !hasOrderingHours && description ? (
                <RestaurantHeaderLink href="#public-menu-info" icon={<Info aria-hidden="true" className="size-4" />} label={copy("اطلاعات رستوران")} />
              ) : null}
          </div>
        </div>
      </header>

      {restaurant.entryVideoUrl && !table ? <div className={`${styles.shell} pt-4`}>
        <div className="max-w-xl"><MenuVideo key={restaurant.entryVideoUrl} src={restaurant.entryVideoUrl} poster={restaurant.coverUrl} label={copy("ویدیوی معرفی مجموعه")} language={language} /></div>
      </div> : null}

      {restaurant.banners?.length ? (
        <section className={`${styles.shell} pt-5`} aria-label={copy("پیشنهادهای مجموعه")}>
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3">
            {restaurant.banners.map(({ id, title, imageUrl, destinationUrl, categorySlug }) => {
              const className = "block h-full w-full overflow-hidden rounded-xl border text-start focus-visible:outline-2 focus-visible:outline-offset-2";
              const style = { backgroundColor: surface, borderColor: border, color: effectiveText };
              const content = <>{imageUrl ? <img alt="" src={imageUrl} className="aspect-[3/1] w-full object-cover" /> : null}<span className="flex min-h-11 items-center px-4 py-2 font-semibold wrap-anywhere" dir="auto">{title}</span></>;
              return <li key={id}>
                {categorySlug ? <button type="button" style={style} className={className} onClick={() => { setQuery(""); setFoodLabel(""); setDeclaredAbsence(""); selectCategory(categorySlug); }}>{content}</button>
                  : destinationUrl ? <a href={destinationUrl} rel="noreferrer" style={style} className={className}>{content}</a>
                  : <div style={style} className={className}>{content}</div>}
              </li>;
            })}
          </ul>
        </section>
      ) : null}

      {restaurant.orderMode === "HYBRID" ? (
        <div className={`${styles.shell} pt-4`}>
          <div
            className="grid max-w-sm grid-cols-2 border p-1"
            style={panelStyle}
          >
            <button
              className="flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold transition"
              disabled={!table || checkoutLocked}
              onClick={() => setHybridMode("table")}
              style={{
                backgroundColor:
                  hybridMode === "table" ? theme.primaryColor : "transparent",
                borderRadius: buttonRadius,
                color:
                  hybridMode === "table" ? effectiveBackground : mutedText,
                opacity: table ? 1 : 0.45,
              }}
              title={table ? undefined : copy("برای این حالت ابتدا باید میز انتخاب شود.")}
              type="button"
            >
              <UtensilsCrossed className="size-4" />
              {copy("با میز")}
            </button>
            <button
              className="flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold transition"
              disabled={checkoutLocked}
              onClick={() => setHybridMode("open")}
              style={{
                backgroundColor:
                  hybridMode === "open" ? theme.primaryColor : "transparent",
                borderRadius: buttonRadius,
                color:
                  hybridMode === "open" ? effectiveBackground : mutedText,
              }}
              type="button"
            >
              <Coffee className="size-4" />
              {copy("بدون میز")}
            </button>
          </div>
        </div>
      ) : null}

      <div
        className={`${styles.shell} ${styles.menuLayout} grid items-start${showCart ? " lg:grid-cols-[minmax(0,1fr)_360px]" : ""}`}
        style={{ gap: spacing * 1.5 }}
      >
        <div className="min-w-0">
          <div
            className={styles.toolbar}
            data-compact-status={!restaurant.orderingEnabled && !orderingUnavailableReason}
            data-filters-open={showFoodFilters && foodFiltersOpen}
          >
            {!restaurant.orderingEnabled ? (
              <div className={styles.status}>
                <Eye aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-bold">{copy(orderingUnavailableReason ? "سفارش‌گیری فعلاً در دسترس نیست" : "این منو فقط برای مشاهده است")}</p>
                  {orderingUnavailableReason ? <p style={{ color: mutedText }}>{orderingUnavailableReason}</p> : null}
                </div>
              </div>
            ) : needsTableQr ? (
              <div className={styles.status}>
                <QrCode aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <p>{copy("برای سفارش در محل، کد QR روی میز خود را اسکن کنید.")}</p>
              </div>
            ) : null}
            <div className={`${styles.toolbarControls} flex items-center gap-2`}>
              <div className="relative min-w-0 flex-1">
                <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" style={{ color: mutedText }} />
                <input
                  aria-label={copy("جست‌وجوی منو")}
                  className={styles.searchField}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={copy("جست‌وجوی غذا یا نوشیدنی...")}
                  type="search"
                  value={query}
                />
              </div>
              {showFoodFilters ? (
                <button
                  aria-controls="public-menu-food-filters"
                  aria-expanded={foodFiltersOpen}
                  aria-label={copy("فیلتر غذا")}
                  className={styles.toolbarButton}
                  data-filtered={foodFiltered}
                  onClick={() => setFoodFiltersOpen(open => !open)}
                  type="button"
                >
                  <SlidersHorizontal aria-hidden="true" className="size-4" />
                  <span className={styles.filterLabel}>{copy("فیلتر غذا")}</span>
                </button>
              ) : null}
              <button
                aria-label={copy("تازه کردن موجودی منو")}
                className={`${styles.toolbarButton} ${styles.iconButton} disabled:opacity-50`}
                disabled={!isOnline || menuRefreshing}
                onClick={refreshMenu}
                title={copy("تازه کردن موجودی منو")}
                type="button"
              >
                {menuRefreshing ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <RefreshCw aria-hidden="true" className="size-4" />}
              </button>
            </div>
            <button
              aria-pressed={showFavorites}
              className={`${styles.toolbarButton} min-h-11 justify-self-start disabled:opacity-50`}
              data-filtered={showFavorites}
              disabled={!favorites.ready}
              onClick={() => { setFavoritesOnly(!showFavorites); selectCategory("all"); }}
              type="button"
            >
              <Heart aria-hidden="true" className="size-4" fill={showFavorites ? "currentColor" : "none"} />
              {copy("علاقه‌مندی‌ها")}
            </button>
            {showFoodFilters ? (
              <div className={styles.filterPanel} hidden={!foodFiltersOpen} id="public-menu-food-filters">
                {foodOptions.labels.size ? <label className="grid gap-1 text-xs font-medium" htmlFor="menu-food-label">{copy("برچسب غذای پایه")}
                  <select id="menu-food-label" className="min-h-11 w-full min-w-0 border px-2" style={fieldStyle} value={activeFoodLabel} onChange={event => setFoodLabel(event.target.value)}>
                    <option value="">{copy("همهٔ برچسب‌ها")}</option>{[...foodOptions.labels].map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label> : null}
                {foodOptions.absences.size ? <label className="grid gap-1 text-xs font-medium" htmlFor="menu-food-absence">{copy("نبود اعلام‌شده در غذای پایه")}
                  <select id="menu-food-absence" className="min-h-11 w-full min-w-0 border px-2" style={fieldStyle} value={activeAbsence} onChange={event => setDeclaredAbsence(event.target.value)}>
                    <option value="">{copy("همهٔ موارد")}</option>{[...foodOptions.absences].map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label> : null}
              </div>
            ) : null}
            <nav aria-label={copy("دسته‌بندی‌های منو")} className={styles.categoryNav}>
              <CategoryButton active={activeCategory === "all"} label={copy("همه")} onClick={() => selectCategory("all")} />
              {menuCategories.map(category => (
                <CategoryButton
                  active={activeCategory === category.slug}
                  key={category.id}
                  label={category.name}
                  onClick={() => selectCategory(category.slug)}
                />
              ))}
            </nav>
            {language !== "fa" ? <p className="col-span-full mt-1 text-xs" style={{ color: mutedText }}>{copy("متن‌هایی که ترجمه ندارند به فارسی نمایش داده می‌شوند.")}</p> : null}
          </div>

          {featuredItems.length > 0 ? (
            <section aria-labelledby="public-menu-featured" className={styles.spotlight}>
              <div className={styles.sectionHeading}>
                <h2 className={styles.sectionTitle} id="public-menu-featured">{copy("پیشنهادهای ویژه")}</h2>
                <a className={styles.sectionLink} href={featuredCategory ? `#category-${featuredCategory.slug}` : "#public-menu-catalog"}>
                  <bdi>{featuredCategory?.name ?? copy("مشاهدهٔ منو")}</bdi>
                  <ArrowLeft aria-hidden="true" className="size-3.5 ltr:rotate-180" />
                </a>
              </div>
              <div className={styles.spotlightCards} data-single={featuredItems.length === 1}>
                {featuredItems.map(({ item }) => (
                  <a className={styles.spotlightCard} href={`#menu-item-${item.id}`} key={item.id}>
                    <img alt="" decoding="async" src={item.imageUrl ?? undefined} />
                    <div className={styles.spotlightCaption}>
                      <strong dir="auto" lang={item.translated?.name ? language : "fa"}>{item.name}</strong>
                      <span>{formatItemPrice(item)}</span>
                    </div>
                  </a>
                ))}
              </div>
            </section>
          ) : null}

          <div className={`${styles.catalog}${showCart ? "" : ` ${styles.catalogGrid}`}`} id="public-menu-catalog" tabIndex={-1}>
            {visibleCategories.length > 0 ? (
              visibleCategories.map((category) => {
                const alternative = category.menuItems.find(item => item.isAvailable) ?? (foodFiltered ? undefined :
                  restaurant.categories.find(entry => entry.id === category.id)?.menuItems.find(item => item.isAvailable));
                return (
                <section
                  className={styles.category}
                  id={`category-${category.slug}`}
                  key={category.id}
                  tabIndex={-1}
                >
                  <div className={styles.sectionHeading}>
                    <div className="min-w-0">
                      <h2 className={styles.sectionTitle} dir="auto" lang={category.translated?.name ? language : "fa"}>
                        {category.name}
                      </h2>
                      {category.description ? (
                        <p
                          className="mt-1 text-sm"
                          dir="auto"
                          lang={category.translated?.description ? language : "fa"}
                          style={{ color: mutedText }}
                        >
                          {category.description}
                        </p>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-[0.6875rem]" style={{ color: mutedText }}>
                      {formatLocalizedNumber(category.menuItems.length, {
                        locale,
                      })}{" "}
                      {language === "en" && category.menuItems.length === 1 ? "item" : copy("مورد")}
                    </span>
                  </div>
                  <div className={`${styles.items}${theme.cardStyle === "simple" ? "" : ` ${styles.multiItemRows}`}`}>
                    {category.menuItems.map((item) => {
                      const line = cart.find((entry) => entry.id === item.id);
                      const canCustomize = canOrder && item.isAvailable;
                      return (
                        <MenuItemCard
                          anchorId={`menu-item-${item.id}`}
                          item={item}
                          language={language}
                          cardStyle={theme.cardStyle}
                          key={item.id}
                          price={formatItemPrice(item)}
                          details={<>
                            {item.preparationMinutes ? <p className="text-xs leading-6" style={{ color: mutedText }}>
                              {copy("آماده‌سازی تقریبی")} · {formatLocalizedNumber(item.preparationMinutes, { locale })} {copy("دقیقه")}
                            </p> : null}
                            <FoodInfoDisclosure info={item.foodInfo} language={language} mutedColor={mutedText} />
                          </>}
                          availability={!item.isAvailable ? (
                            <div className="mt-2 text-xs leading-5" style={{ color: mutedText }}>
                              <p className="font-semibold">{copy(availabilityMessage(item))}</p>
                              {alternative ? <button className="min-h-11 text-start underline underline-offset-4" onClick={() => { setQuery(""); setActiveCategory(category.slug); setAlternativeId(alternative.id); }} style={{ color: theme.primaryColor }} type="button">{copy("پیشنهاد موجود")} · <bdi>{displayedItems.get(alternative.id)?.name ?? alternative.name}</bdi></button> : null}
                            </div>
                          ) : undefined}
                          appearance={{
                            surface,
                            text: effectiveText,
                            mutedText,
                            primary: theme.primaryColor,
                            accent: theme.accentColor,
                            border,
                            radius,
                            spacing,
                          }}
                        >
                              {item.modifierGroups?.length ? (
                                <button
                                  className={`inline-flex min-h-11 items-center gap-1 text-xs font-bold disabled:opacity-50 ${canCustomize ? "px-3" : "hover:underline"}`}
                                  disabled={cartEditLocked}
                                  onClick={() => setModifierItem({ itemId: item.id })}
                                  style={canCustomize ? primaryButtonStyle : { color: "var(--menu-price)" }}
                                  type="button"
                                >
                                  {canCustomize ? <Plus aria-hidden="true" className="size-4" /> : null}
                                  {copy(canCustomize ? "انتخاب گزینه‌ها" : "مشاهده گزینه‌ها")}
                                  {!canCustomize ? <ChevronLeft aria-hidden="true" className="size-3.5 ltr:rotate-180" /> : null}
                                </button>
                              ) : !canOrder ? null : line ? (
                                <div
                                  className="flex items-center gap-1 border p-1"
                                  style={{
                                    backgroundColor: effectiveBackground,
                                    borderColor: border,
                                    borderRadius: buttonRadius,
                                  }}
                                >
                                  <StepperButton
                                    disabled={cartEditLocked}
                                    label={copy("کاهش تعداد")}
                                    onClick={() => decreaseLine(item.id)}
                                    primaryColor={theme.primaryColor}
                                    radius={buttonRadius}
                                  >
                                    <Minus className="size-3.5" />
                                  </StepperButton>
                                  <span className="min-w-7 text-center text-sm font-bold">
                                    {formatLocalizedNumber(line.quantity, {
                                      locale,
                                    })}
                                  </span>
                                  <StepperButton
                                    disabled={cartEditLocked}
                                    label={copy("افزایش تعداد")}
                                    onClick={() => increaseLine(item.id)}
                                    primaryColor={theme.primaryColor}
                                    radius={buttonRadius}
                                  >
                                    <Plus className="size-3.5" />
                                  </StepperButton>
                                </div>
                              ) : (
                                <button
                                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-50"
                                  disabled={cartEditLocked || !item.isAvailable}
                                  onClick={() => addToCart(item)}
                                  style={primaryButtonStyle}
                                  type="button"
                                >
                                  <Plus className="size-4" />
                                  {copy("افزودن")}
                                </button>
                              )}
                              <button
                                aria-label={`${copy("ذخیره در علاقه‌مندی‌ها")} · ${item.name}`}
                                aria-pressed={favorites.ids.has(item.id)}
                                className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-current/5 disabled:opacity-50"
                                disabled={!favorites.ready}
                                onClick={() => favorites.toggle(item.id)}
                                style={{ color: favorites.ids.has(item.id) ? theme.primaryColor : mutedText }}
                                type="button"
                              >
                                <Heart aria-hidden="true" className="size-4" fill={favorites.ids.has(item.id) ? "currentColor" : "none"} />
                              </button>
                        </MenuItemCard>
                      );
                    })}
                  </div>
                </section>
                );
              })
            ) : (
              <section
                className="border px-6 py-14 text-center"
                style={panelStyle}
              >
                <ShoppingBag
                  className="mx-auto size-9"
                  style={{ color: theme.primaryColor }}
                />
                <h2 className="mt-4 text-lg font-bold">
                  {showFavorites ? copy("علاقه‌مندی مطابق فیلتر پیدا نشد") : activeCategory !== "all" && !normalizedQuery && !foodFiltered
                    ? copy("این دسته‌بندی هنوز آیتمی ندارد")
                    : hasPublishedItems
                      ? copy("موردی پیدا نشد")
                      : copy("منو هنوز آماده نیست")}
                </h2>
                <p className="mt-2 text-sm" style={{ color: mutedText }}>
                  {showFavorites ? copy("فیلترها را تغییر دهید یا با دکمهٔ قلب آیتمی را ذخیره کنید.") : activeCategory !== "all" && !normalizedQuery && !foodFiltered
                    ? copy("دسته دیگری را انتخاب کنید یا کمی بعد دوباره بررسی کنید.")
                    : hasPublishedItems
                      ? copy("عبارت جست‌وجو، دسته یا فیلتر غذایی را تغییر دهید.")
                      : copy("آیتم‌های منو به‌زودی در این بخش نمایش داده می‌شوند.")}
                </p>
              </section>
            )}
          </div>
        </div>

        {showCart ? (
        <aside
          aria-label={copy("سبد سفارش")}
          className={`fixed inset-x-0 bottom-0 z-[60] max-h-[88vh] overflow-y-auto border-t p-4 transition duration-200 lg:sticky lg:inset-auto lg:top-3 lg:z-20 lg:block lg:max-h-[calc(100vh-1.5rem)] lg:border ${
            cartOpen
              ? "translate-y-0"
              : "pointer-events-none translate-y-full lg:pointer-events-auto lg:translate-y-0"
          }`}
          style={{
            ...panelStyle,
            borderRadius: radius,
            boxShadow: shadow,
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ShoppingCart
                  className="size-5"
                  style={{ color: theme.primaryColor }}
                />
                <h2 className="text-lg font-black">{copy("سبد سفارش")}</h2>
              </div>
              <p className="mt-1 text-xs" style={{ color: mutedText }}>
                {effectiveTable
                  ? `${copy("سفارش برای")} ${effectiveTable.name}`
                  : copy("سفارش بدون میز")}
              </p>
            </div>
            <button
              aria-label={copy("بستن سبد")}
              className="grid size-9 place-items-center border lg:hidden"
              onClick={() => setCartOpen(false)}
              style={{
                backgroundColor: effectiveBackground,
                borderColor: subtleBorder,
                borderRadius: buttonRadius,
                color: effectiveText,
              }}
              type="button"
            >
              <X className="size-4" />
            </button>
          </div>

          {orderState.success && orderState.data ? (
            <div
              className="mt-4 border p-4 text-sm"
              role="status"
              style={{ backgroundColor: elevatedSurface, borderColor: border, borderRadius: radius }}
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0" style={{ color: theme.primaryColor }} />
                <div>
                  <p className="font-bold">{orderMessage(orderState, language)}</p>
                  <p className="mt-1 text-xs" style={{ color: mutedText }}>
                    {copy("سفارش")} #{formatLocalizedNumber(orderState.data.orderNumber, { locale })} · {copy(orderState.data.tableName)}
                  </p>
                  {orderState.data.pickup ? <p className="mt-2 text-sm">{copy("بازهٔ دریافت")} · {formatTakeawayWindow(orderState.data.pickup, dateLocale)}</p> : null}
                  {orderState.data.trackingHref ? <Link className="mt-2 inline-flex min-h-11 items-center underline" href={orderState.data.trackingHref} referrerPolicy="no-referrer">{copy("پیگیری وضعیت سفارش")}</Link> : null}
                </div>
              </div>
              {restaurant.paymentsEnabled && orderState.data.canStartOnlinePayment &&
              orderState.data.paymentMethod === "ONLINE" ? (
                <div className="mt-4">
                  <StartOrderPaymentButton
                    key={orderState.data.orderId}
                    label={copy("پرداخت آنلاین با زرین‌پال")}
                    appearance={{ backgroundColor: theme.primaryColor, color: effectiveBackground, radius: buttonRadius }}
                    autoStart={orderState.data.created}
                    orderId={orderState.data.orderId}
                    restaurantSlug={restaurant.slug}
                    tableSessionId={orderState.data.tableSessionId ?? undefined}
                  />
                </div>
              ) : null}
            </div>
          ) : checkout || (orderState.message && orderState.errorCode !== "INVALID_PHONE") ? (
            <div className="mt-4 space-y-3 border p-4 text-sm" style={{ borderColor: subtleBorder, borderRadius: radius }}>
              <p role="status" className="leading-6">
                {checkoutRequest === "recover" ? copy("در حال بررسی نتیجهٔ سفارش…") :
                  checkoutRequest === "place" ? copy("در حال ثبت سفارش…") :
                  orderMessage(orderState, language) || copy("نتیجهٔ ثبت این سفارش هنوز مشخص نیست.")}
              </p>
              {checkoutStorageUnavailable && pendingCheckout ? <p className="text-xs leading-6">{copy("مرورگر ذخیرهٔ این تلاش را انجام نداد. برای پیگیری، همین صفحه را باز نگه دارید.")}</p> : null}
              {needsCheckoutDetails ? <p className="text-xs leading-6">{copy("برای فرستادن دوبارهٔ همین سفارش، اطلاعات لازم را در سبد وارد کنید.")}</p> : null}
              {checkout && !isPending ? (
                <div className="flex flex-wrap gap-3">
                  <button className="min-h-11 text-xs font-semibold underline disabled:opacity-50" disabled={!isOnline} onClick={() => void runCheckout(checkout, "recover")} type="button">
                    {copy("بررسی نتیجهٔ سفارش")}
                  </button>
                  {pendingCheckout?.fields ? (
                    <button className="min-h-11 px-3 text-xs font-semibold disabled:opacity-50" disabled={!isOnline} onClick={() => void runCheckout(pendingCheckout, "place")} style={primaryButtonStyle} type="button">
                      {copy("تلاش دوباره برای همین سفارش")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {showDraft ? <>
          <div className="mt-5 space-y-3">
            {cartChanges.map(change => {
              if (change.kind !== "removed") return null;
              const display = displayedItems.get(change.id);
              const reason = change.reason === "options" ? "انتخاب‌های قبلی دیگر معتبر نیستند. آیتم را دوباره از منو انتخاب کنید."
                : display ? availabilityMessage(display) : "این آیتم دیگر در منو موجود نیست.";
              return (
                <div className="rounded-lg border px-3 py-2 text-xs leading-6" key={change.sourceKey} style={{ borderColor: theme.accentColor }}>
                  <p className="font-bold" dir="auto">{display?.name || change.name || copy("آیتم ذخیره‌شده")}</p>
                  {change.summary ? <p dir="auto" style={{ color: mutedText }}>{change.summary}</p> : null}
                  <p>{copy("از سبد حذف شد")} · {copy(reason)}</p>
                </div>
              );
            })}
            {cart.length > 0 ? (
              cart.map((line) => {
                const display = displayedItems.get(line.id);
                const lineName = display?.name ?? line.name;
                const summary = language === "fa" ? line.summary : cartOptionsLabel(line, display, language);
                const lineChanges = cartChanges.flatMap(change => change.kind === "updated" && change.lineKey === line.key ? [change] : []);
                return (
                <div
                  className="flex items-center justify-between gap-3 border-b pb-3"
                  key={line.key}
                  style={{ borderColor: subtleBorder }}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold" dir="auto" lang={display?.translated?.name ? language : "fa"}>{lineName}</p>
                    {summary ? <p className="mt-1 break-words text-xs leading-6" dir="auto" style={{ color: mutedText }}>{summary}</p> : null}
                    {availableItemsById.get(line.id)?.modifierGroups?.length ? <button className="min-h-11 text-xs underline" disabled={cartEditLocked} type="button" style={{ color: theme.primaryColor }} onClick={() => setModifierItem({ itemId: line.id, lineKey: line.key, selections: line.selections })}>{copy("تغییر انتخاب‌ها")}</button> : null}
                    {!lineChanges.some(change => change.previousPrice !== undefined) ? <p className="mt-1 text-xs" style={{ color: mutedText }}>
                      {formatMoney(line.priceInCents)}
                    </p> : null}
                    {lineChanges.map(change => (
                      <div className="mt-1 space-y-1 text-xs leading-5" key={change.sourceKey}>
                        {change.optionsRemoved ? <p>{copy("گزینهٔ ناموجود حذف شد.")}{change.previousSummary ? <span dir="auto"> {copy("انتخاب قبلی")} · {change.previousSummary}</span> : null}</p> : null}
                        {change.previousPrice !== undefined ? (
                          <p className="flex flex-wrap gap-x-3">
                            <span className="whitespace-nowrap">{copy("قیمت قبلی")} <s>{formatMoney(change.previousPrice)}</s></span>
                            <span className="whitespace-nowrap">{copy("قیمت فعلی")} <strong>{formatMoney(change.currentPrice)}</strong></span>
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <StepperButton
                      disabled={cartEditLocked}
                      label={copy("کاهش تعداد")}
                      onClick={() => decreaseLine(line.key)}
                      primaryColor={theme.primaryColor}
                      radius={buttonRadius}
                    >
                      <Minus className="size-3.5" />
                    </StepperButton>
                    <span className="min-w-6 text-center text-sm font-bold">
                      {formatLocalizedNumber(line.quantity, {
                        locale,
                      })}
                    </span>
                    <StepperButton
                      disabled={cartEditLocked}
                      label={copy("افزایش تعداد")}
                      onClick={() => increaseLine(line.key)}
                      primaryColor={theme.primaryColor}
                      radius={buttonRadius}
                    >
                      <Plus className="size-3.5" />
                    </StepperButton>
                    <button
                      aria-label={`${copy("حذف")} ${lineName}`}
                      className="grid size-8 place-items-center disabled:opacity-50"
                      disabled={cartEditLocked}
                      onClick={() => removeLine(line.key)}
                      style={{ color: theme.accentColor }}
                      type="button"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
                );
              })
            ) : !cartNeedsReview ? (
              <div
                className="border border-dashed px-4 py-8 text-center"
                style={{
                  borderColor: border,
                  borderRadius: radius,
                  color: mutedText,
                }}
              >
                <ShoppingBag className="mx-auto size-7" />
                <p className="mt-2 text-sm">{copy("سبد سفارش شما خالی است.")}</p>
              </div>
            ) : null}
          </div>
          {cartNeedsReview ? (
            <div className="mt-4 space-y-2" role="status">
              <p className="text-xs font-semibold">{copy("پیش از ثبت، تغییرات سبد را تأیید کنید.")}</p>
              <button className="min-h-11 w-full px-3 text-sm font-semibold" onClick={() => editDraftCart(reviewedCart.lines)} style={primaryButtonStyle} type="button">
                {copy("تأیید تغییرات سبد")}
              </button>
            </div>
          ) : null}

          <div
            className="my-5 flex items-end justify-between border-y py-4"
            style={{ borderColor: subtleBorder }}
          >
            <div>
              <p className="text-xs" style={{ color: mutedText }}>
                {copy("مبلغ قابل پرداخت")}
              </p>
              <p className="mt-1 text-xl font-black">
                {formatMoney(payableTotal)}
              </p>
            </div>
            <span className="text-xs" style={{ color: mutedText }}>
              {formatLocalizedNumber(cartCount, {
                locale,
              })}{" "}
              {language === "en" && cartCount === 1 ? "item" : copy("آیتم")}
            </span>
          </div>

          {canOrder || pendingCheckout ? <form onSubmit={submitCheckout} className="space-y-4">
            <fieldset className="space-y-4" disabled={checkoutLocked && !needsCheckoutDetails}>
            {account?.customer && account.rewards.some((reward) => reward.status === "ISSUED" && new Date(reward.expiresAt) > new Date()) ? <div className="space-y-2"><label className="block text-xs font-semibold" htmlFor="customerRewardId">{copy("پاداش‌های حساب من")}</label><select id="customerRewardId" className="min-h-11 w-full border px-3 text-sm" style={fieldStyle} value={rewardId} onChange={(event) => setRewardId(event.target.value)}><option value="">{copy("بدون پاداش")}</option>{account.rewards.filter((reward) => reward.status === "ISSUED" && new Date(reward.expiresAt) > new Date()).map((reward) => <option key={reward.id} value={reward.id}>{reward.title} · حداقل خرید {formatMoney(reward.minSpendInCents)}</option>)}</select>{selectedReward ? <p className="text-xs leading-6" style={{ color: mutedText }}>{rewardDescription(selectedReward, formatMoney)}</p> : null}{rewardId && !discount ? <p role="status" className="text-xs leading-6" style={{ color: mutedText }}>{selectedReward?.kind === "FREE_ITEM" ? "آیتم هدیه باید در سبد موجود باشد و حداقل خرید رعایت شود." : "حداقل خرید و اعتبار پاداش را بررسی یا بدون پاداش سفارش دهید."}</p> : null}{discount > 0 ? <p className="text-xs" style={{ color: theme.primaryColor }}>تخفیف: {formatMoney(discount)} · قابل پرداخت: {formatMoney(payableTotal)}{payableTotal === 0 ? " · نیازی به پرداخت نیست" : ""}</p> : null}</div> : null}
            {(restaurant.takeawayEnabled || restaurant.deliveryEnabled) ? (
              <fieldset disabled={pendingCheckout !== null}>
                <legend className="mb-2 text-xs font-semibold">{copy("نوع تحویل سفارش")}</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {([
                    ...(!needsTableQr ? [{ value: "DINE_IN" as const, label: copy("سرو در محل") }] : []),
                    ...(restaurant.takeawayEnabled ? [{ value: "TAKEAWAY" as const, label: copy("بیرون‌بر") }] : []),
                    ...(restaurant.deliveryEnabled ? [{ value: "DELIVERY" as const, label: copy("ارسال") }] : []),
                  ] as const).map((option) => (
                    <label className="flex min-h-11 cursor-pointer items-center justify-center border px-2 text-center text-xs font-bold" key={option.value} style={{ borderColor: fulfillmentType === option.value ? theme.primaryColor : subtleBorder, borderRadius: buttonRadius, backgroundColor: fulfillmentType === option.value ? withAlpha(theme.primaryColor, "18") : effectiveBackground }}>
                      <input checked={fulfillmentType === option.value} className="sr-only" onChange={() => setFulfillmentType(option.value)} type="radio" />
                      {option.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            {fulfillmentType === "TAKEAWAY" && (Boolean(restaurant.takeawaySlots?.length) || takeawaySlotId) ? (
              <div className="space-y-2">
                <label className="block text-xs font-semibold" htmlFor="takeawaySlot">{copy("بازهٔ دریافت بیرون‌بر")}</label>
                <select className="min-h-11 w-full border px-3 text-sm" style={fieldStyle} id="takeawaySlot"
                  value={takeawaySlotId} disabled={pendingCheckout !== null} onChange={event => setTakeawaySlotId(event.target.value)}>
                  <option value="">{copy("دریافت در اولین فرصت")}</option>
                  {takeawaySlotId && !pickupSlot ? <option value={takeawaySlotId} disabled>{copy("بازهٔ انتخابی در دسترس نیست")}</option> : null}
                  {restaurant.takeawaySlots?.map(slot =>
                    <option key={slot.id} value={slot.id} disabled={slot.remaining === 0}>
                      {formatTakeawayWindow(slot, dateLocale)} · {slot.remaining > 0 ? `${formatLocalizedNumber(slot.remaining, { locale })} ${copy("جای خالی")}` : copy("تکمیل ظرفیت")}
                    </option>)}
                </select>
                {pickupUnavailable && !pendingCheckout ? <p className="text-xs leading-6" role="status">{copy("بازهٔ دیگری انتخاب کنید.")}</p> : null}
              </div>
            ) : null}

            {payableTotal > 0 && paymentOptions.length > 1 ? (
              <fieldset disabled={pendingCheckout !== null}>
                <legend className="mb-2 text-xs font-semibold">
                  {copy("روش پرداخت")}
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  {paymentOptions.map((option) => (
                    <label
                      className="cursor-pointer border p-3 text-center text-xs font-bold transition"
                      key={option.value}
                      style={{
                        backgroundColor:
                          paymentMethod === option.value
                            ? withAlpha(theme.primaryColor, "18")
                            : effectiveBackground,
                        borderColor:
                          paymentMethod === option.value
                            ? theme.primaryColor
                            : subtleBorder,
                        borderRadius: buttonRadius,
                        color:
                          paymentMethod === option.value
                            ? theme.primaryColor
                            : effectiveText,
                      }}
                    >
                      <input
                        checked={paymentMethod === option.value}
                        className="sr-only"
                        onChange={() => setPaymentMethod(option.value)}
                        type="radio"
                        value={option.value}
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <div>
              <label
                className="mb-1.5 block text-xs font-semibold"
                htmlFor="customerName"
              >
                {copy("نام شما")} <span style={{ color: mutedText }}>{copy("(اختیاری)")}</span>
              </label>
              <input
                className="h-11 w-full border px-3 text-sm outline-none focus:ring-2"
                id="customerName"
                name="customerName"
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder={copy("برای صدا زدن سفارش")}
                style={{ ...fieldStyle, outlineColor: theme.primaryColor }}
                value={customerName}
              />
            </div>
            <div>
                <label
                  className="mb-1.5 block text-xs font-semibold"
                  htmlFor="customerPhone"
                >
                  {copy("شماره موبایل")}
                  {phoneRequired ? <span style={{ color: theme.primaryColor }}> *</span> : <span style={{ color: mutedText }}> {copy("(اختیاری)")}</span>}
                </label>
                <div className="relative">
                  <Phone
                    className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
                    style={{ color: mutedText }}
                  />
                  <input
                    aria-describedby={phoneError ? "customerPhone-error customerPhone-hint" : "customerPhone-hint"}
                    aria-invalid={Boolean(phoneError)}
                    autoComplete="tel"
                    className="h-11 w-full border px-10 text-sm outline-none focus:ring-2"
                    dir="ltr"
                    id="customerPhone"
                    inputMode="tel"
                    maxLength={20}
                    name="customerPhone"
                    onBlur={() => setPhoneTouched(true)}
                    onChange={(event) => {
                      setCustomerPhone(event.target.value);
                      if (orderState.errorCode === "INVALID_PHONE") setOrderState(createTableOrderInitialState);
                    }}
                    onInvalid={() => setPhoneTouched(true)}
                    placeholder="09123456789"
                    required={phoneRequired}
                    style={{
                      ...fieldStyle,
                      borderColor: phoneError ? theme.accentColor : fieldStyle.borderColor,
                      outlineColor: theme.primaryColor,
                    }}
                    type="tel"
                    value={customerPhone}
                    readOnly={Boolean(account?.customer)}
                  />
                </div>
                {phoneError ? <p className="mt-1.5 text-xs font-semibold leading-5" id="customerPhone-error" role="alert">{copy(phoneError)}</p> : null}
                <p
                  className="mt-1.5 text-[11px] leading-5"
                  id="customerPhone-hint"
                  style={{ color: mutedText }}
                >
                  {restaurant.smsEnabled ? copy("وضعیت سفارش از طریق پیامک اطلاع‌رسانی می‌شود.") : fulfillmentType === "DELIVERY" ? copy("برای هماهنگی ارسال، شمارهٔ موبایل لازم است.") : copy("در صورت تمایل، برای شناسایی خریدهای بعدی در باشگاه مشتریان وارد کنید؛ پیام تبلیغاتی خودکار ارسال نمی‌شود.")}
                </p>
            </div>
            {fulfillmentType === "DELIVERY" ? (
              <div>
                <label className="mb-1.5 block text-xs font-semibold" htmlFor="deliveryAddress">{copy("نشانی تحویل")} <span style={{ color: theme.primaryColor }}>*</span></label>
                {account?.customer && account.addresses.length ? <select aria-label={copy("انتخاب آدرس ذخیره‌شده")} className="mb-2 min-h-11 w-full border px-3 text-sm" style={fieldStyle} value={account.addresses.find((entry) => entry.address === deliveryAddress)?.id ?? ""} onChange={(event) => { const address = account.addresses.find((entry) => entry.id === event.target.value); setDeliveryAddress(address?.address ?? ""); setDeliveryPoint(undefined); }}><option value="">{copy("آدرس جدید")}</option>{account.addresses.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}</select> : null}
                <textarea className="min-h-20 w-full border px-3 py-2 text-sm outline-none focus:ring-2" id="deliveryAddress" maxLength={300} minLength={5} name="deliveryAddress" onChange={(event) => setDeliveryAddress(event.target.value)} placeholder={copy("نشانی دقیق، پلاک و واحد")} required style={{ ...fieldStyle, outlineColor: theme.primaryColor }} value={deliveryAddress} />
                <DeliveryZoneFields zones={restaurant.deliveryZones ?? []} zoneId={deliveryZoneId} postalCode={deliveryPostalCode} point={deliveryPoint} onPointChange={setDeliveryPoint} onZoneChange={setDeliveryZoneId} onPostalChange={setDeliveryPostalCode} currency={restaurant.currency} language={language} fieldStyle={fieldStyle} />
                {deliveryError ? <p className="text-xs leading-6" role="status" style={{ color: theme.accentColor }}>{language === "fa" ? deliveryError : copy("محدوده و نشانی ارسال را بررسی کنید.")}</p> : null}
                {deliveryFee > 0 ? <p className="text-sm">{copy("هزینهٔ ارسال منظور شده")} · {formatMoney(deliveryFee)}</p> : null}
                {restaurant.customerAccountEnabled ? <Link className="mt-2 inline-block py-2 text-xs underline" style={{ color: theme.primaryColor }} href={accountHref}>{account?.customer ? copy("مدیریت و ذخیرهٔ آدرس‌ها در حساب من") : copy("برای ذخیرهٔ آدرس وارد شوید (اختیاری)")}</Link> : null}
              </div>
            ) : null}
            <div>
              <label
                className="mb-1.5 block text-xs font-semibold"
                htmlFor="note"
              >
                {copy("توضیحات سفارش")} <span style={{ color: mutedText }}>{copy("(اختیاری)")}</span>
              </label>
              <textarea
                className="min-h-20 w-full resize-none border px-3 py-2 text-sm outline-none focus:ring-2"
                id="note"
                name="note"
                onChange={(event) => setNote(event.target.value)}
                placeholder={copy("آلرژی، نوع پخت یا توضیحات دیگر")}
                style={{ ...fieldStyle, outlineColor: theme.primaryColor }}
                value={note}
              />
            </div>
            </fieldset>

            {!canOrder ? (
              <p
                className="border px-3 py-2 text-xs"
                style={{
                  backgroundColor: withAlpha(theme.accentColor, "12"),
                  borderColor: withAlpha(theme.accentColor, "28"),
                  borderRadius: buttonRadius,
                  color: theme.accentColor,
                }}
              >
                {copy("برای سرو در محل باید یک میز معتبر انتخاب شود. می‌توانید بیرون‌بر یا ارسال را انتخاب کنید.")}
              </p>
            ) : null}
            {payableTotal > 0 && paymentMethod === "ONLINE" && !restaurant.paymentsEnabled ? (
              <p
                className="border px-3 py-2 text-xs"
                style={{
                  backgroundColor: withAlpha(theme.accentColor, "12"),
                  borderColor: withAlpha(theme.accentColor, "28"),
                  borderRadius: buttonRadius,
                  color: theme.accentColor,
                }}
              >
                {copy("پرداخت آنلاین در حال حاضر در دسترس نیست.")}
              </p>
            ) : null}
            {!pendingCheckout || needsCheckoutDetails ? <button
              className="flex h-12 w-full items-center justify-center gap-2 px-4 font-bold transition hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!canPlaceOrder}
              style={primaryButtonStyle}
              type="submit"
            >
              <ShoppingBag className="size-4" />
              {needsCheckoutDetails ? copy("تلاش دوباره برای همین سفارش") : orderState.success ? copy("ثبت سفارش جدید") : copy("ثبت سفارش")}
            </button> : null}
          </form> : null}
          </> : null}
        </aside>
        ) : null}
      </div>

      <div className={`${styles.shell}${showMobileCart || effectiveTable ? " pb-28 lg:pb-16" : ""}`}>
        {hasRestaurantInfo ? <RestaurantInfo restaurant={restaurant} language={language} /> : null}
        <footer className={styles.footer}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span>{copy("منوی دیجیتال با")}</span>
            <span className={styles.brand}><BrandLogo language={language === "en" ? "en" : "fa"} /></span>
          </div>
          <a className={styles.sectionLink} href="#public-menu-top">
            {copy("بالای منو")}
            <ArrowUp aria-hidden="true" className="size-3.5" />
          </a>
        </footer>
      </div>

      {showMobileCart ? (
        <button
          className="fixed inset-x-4 bottom-4 z-50 flex h-14 items-center justify-between px-5 font-bold shadow-2xl transition hover:scale-[1.01] lg:hidden"
          onClick={() => setCartOpen(true)}
          style={primaryButtonStyle}
          type="button"
        >
          <span className="flex items-center gap-2">
            <ShoppingCart className="size-5" />
            {cartNeedsReview ? copy("بررسی سبد") : cartCount > 0 ? copy("مشاهده سبد") : copy("وضعیت سفارش")}
            {cartCount > 0 ? <span
              className="grid min-w-6 place-items-center rounded-full px-1.5 py-0.5 text-xs"
              style={{
                backgroundColor: effectiveBackground,
                color: theme.primaryColor,
              }}
            >
              {formatLocalizedNumber(cartCount, {
                locale,
              })}
            </span> : null}
          </span>
          {cartCount > 0 ? <span>{formatMoney(payableTotal)}</span> : null}
        </button>
      ) : null}

      {effectiveTable ? (
        <div
          className={`fixed left-4 z-40 ${
            cartCount > 0 ? "bottom-20 lg:bottom-4" : "bottom-4"
          }`}
        >
          {!waiterPanelOpen ? (
            <button
              className="flex h-12 items-center gap-2 border px-4 text-sm font-bold shadow-lg backdrop-blur transition hover:scale-105"
              onClick={() => setWaiterPanelOpen(true)}
              style={{
                backgroundColor: surface,
                borderColor: border,
                borderRadius: buttonRadius,
                color: effectiveText,
              }}
              type="button"
            >
              <BellRing
                className="size-4"
                style={{ color: theme.primaryColor }}
              />
              {copy("گارسون")}
            </button>
          ) : (
            <div
              className="w-[calc(100vw-2rem)] max-w-sm border p-4 shadow-2xl"
              style={panelStyle}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-bold">{copy("درخواست گارسون")}</p>
                  <p className="mt-1 text-xs" style={{ color: mutedText }}>
                    {effectiveTable.name}
                  </p>
                </div>
                <button
                  aria-label={copy("بستن")}
                  onClick={() => setWaiterPanelOpen(false)}
                  style={{ color: mutedText }}
                  type="button"
                >
                  <X className="size-4" />
                </button>
              </div>
              <select
                className="mt-4 h-11 w-full border px-3 text-sm outline-none"
                onChange={(event) =>
                  setWaiterRequestType(
                    event.target.value as WaiterRequestType,
                  )
                }
                style={fieldStyle}
                value={waiterRequestType}
              >
                {waiterRequestOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <div className="relative mt-3">
                <MessageSquare
                  className="pointer-events-none absolute left-3 top-3 size-4"
                  style={{ color: mutedText }}
                />
                <textarea
                  className="min-h-20 w-full border px-3 py-2 pl-9 text-sm outline-none"
                  maxLength={400}
                  onChange={(event) => setWaiterMessage(event.target.value)}
                  placeholder={copy("پیام اختیاری")}
                  style={fieldStyle}
                  value={waiterMessage}
                />
              </div>
              {waiterRequestStatus.type !== "idle" ? (
                <p
                  className="mt-3 text-xs"
                  style={{
                    color:
                      waiterRequestStatus.type === "error"
                        ? theme.accentColor
                        : theme.primaryColor,
                  }}
                >
                  {copy(waiterRequestStatus.message)}
                </p>
              ) : null}
              <button
                className="mt-4 flex h-11 w-full items-center justify-center gap-2 px-4 text-sm font-bold disabled:opacity-50"
                disabled={
                  isSendingWaiterRequest || isWaiterRequestCoolingDown
                }
                onClick={submitWaiterRequest}
                style={primaryButtonStyle}
                type="button"
              >
                {isSendingWaiterRequest ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <BellRing className="size-4" />
                )}
                {isSendingWaiterRequest
                  ? copy("در حال ارسال...")
                  : isWaiterRequestCoolingDown
                    ? copy("درخواست ارسال شد")
                    : copy("ارسال درخواست")}
              </button>
            </div>
          )}
        </div>
      ) : null}

      {showCart && cartOpen ? (
        <button
          aria-label={copy("بستن سبد")}
          className="fixed inset-0 z-[55] lg:hidden"
          onClick={() => setCartOpen(false)}
          style={{
            backgroundColor: `color-mix(in srgb, ${effectiveText} 38%, transparent)`,
          }}
          type="button"
        />
      ) : null}
      {modifierItem && openedModifierItem ? <ItemModifierDialog
        key={modifierItem.lineKey ?? openedModifierItem.id}
        item={openedModifierItem} initialSelections={modifierItem.selections}
        language={language}
        stockUnavailableOptionIds={openedModifierItem.stockUnavailableOptionIds}
        unavailableMessage={openedModifierItem.isAvailable ? undefined : copy(availabilityMessage(openedModifierItem))}
        onRefresh={isOnline ? refreshMenu : undefined}
        refreshing={menuRefreshing}
        showFoodInfo
        menuImageUrl={openedModifierItem.imageUrl}
        confirmLabel={modifierItem.lineKey ? copy("ذخیره انتخاب‌ها") : copy("افزودن به سفارش")}
        formatMoney={formatMoney} onClose={() => setModifierItem(null)}
        onConfirm={canOrder && !cartEditLocked && openedModifierItem.isAvailable ? confirmModifierLine : undefined}
        appearance={{ surface, text: effectiveText, mutedText, border, primary: theme.primaryColor, primaryText, radius, fontFamily: theme.fontFamily }}
      /> : null}
    </main>
  );
}

function CategoryButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-pressed={active}
      className={styles.categoryButton}
      onClick={onClick}
      type="button"
    >
      <bdi>{label}</bdi>
    </button>
  );
}

function RestaurantHeaderLink({ children, href, icon, label }: { children?: ReactNode; href: string; icon: ReactNode; label: string }) {
  return (
    <a className={styles.heroLink} href={href}>
      <span className={styles.heroMetaIcon}>{icon}</span>
      <div className={styles.heroMetaCopy}>
        <strong>{label}</strong>
        {children}
      </div>
    </a>
  );
}

function OrderingHours({ windows, language }: { windows: NonNullable<PublicRestaurantMenu["orderingHours"]>; language: MenuLanguage }) {
  const { locale } = menuLanguages[language];
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const dayList = new Intl.ListFormat(locale, { type: "conjunction" });
  const clock = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2, useGrouping: false });
  const formatTime = (time: string) => time.replace(/\d{2}/g, digits => clock.format(Number(digits)));

  return (
    <ul className={styles.orderingHours}>
      {windows.map(({ days, start, end }, index) => {
        const labels = days.map(day => weekday.format(new Date(Date.UTC(2024, 0, 7 + day))));
        const consecutive = labels.length > 2 && days.slice(1).every((day, i) => day === (days[i] + 1) % 7);
        const dayLabel = consecutive
          ? `${labels[0]} ${menuCopy(language, "تا")} ${labels.at(-1)}`
          : dayList.format(labels);
        return (
          <li key={`${start}-${end}-${index}`}>
            <span>{dayLabel}</span>
            <bdi dir="ltr" className="whitespace-nowrap">{formatTime(start)}–{formatTime(end)}</bdi>
          </li>
        );
      })}
    </ul>
  );
}

function RestaurantInfo({ restaurant, language }: { restaurant: PublicRestaurantMenu; language: MenuLanguage }) {
  const { address, description, orderingHours, phone } = restaurant;
  const copy = (message: string) => menuCopy(language, message);

  return (
    <section aria-labelledby="public-menu-info-title" className={styles.contact} id="public-menu-info" tabIndex={-1}>
      <h2 className="text-sm font-extrabold" id="public-menu-info-title">{copy("اطلاعات رستوران")}</h2>
      {description ? <p className={styles.contactDescription} dir="auto">{description}</p> : null}
      {address || phone || orderingHours?.length ? (
        <dl className={styles.contactList}>
          {orderingHours?.length ? (
            <div className={styles.contactTarget} id="public-menu-hours" tabIndex={-1}>
              <dt><Clock3 aria-hidden="true" className="size-4" />{copy("ساعات سفارش‌گیری")}</dt>
              <dd><OrderingHours windows={orderingHours} language={language} /></dd>
            </div>
          ) : null}
          {address ? (
            <div className={styles.contactTarget} id="public-menu-address" tabIndex={-1}>
              <dt><MapPin aria-hidden="true" className="size-4" />{copy("نشانی رستوران")}</dt>
              <dd><bdi>{address}</bdi></dd>
            </div>
          ) : null}
          {phone ? (
            <div className={styles.contactTarget} id="public-menu-phone" tabIndex={-1}>
              <dt><Phone aria-hidden="true" className="size-4" />{copy("تلفن")}</dt>
              <dd><bdi dir="ltr">{phone}</bdi></dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </section>
  );
}

function StepperButton({
  children,
  disabled,
  label,
  onClick,
  primaryColor,
  radius,
}: {
  children: ReactNode;
  disabled: boolean;
  label: string;
  onClick: () => void;
  primaryColor: string;
  radius: string;
}) {
  return (
    <button
      aria-label={label}
      className="grid size-8 place-items-center transition enabled:hover:scale-110 disabled:opacity-50"
      disabled={disabled}
      onClick={onClick}
      style={{ borderRadius: radius, color: primaryColor }}
      type="button"
    >
      {children}
    </button>
  );
}
