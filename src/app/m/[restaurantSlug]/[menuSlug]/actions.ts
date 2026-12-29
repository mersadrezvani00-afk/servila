"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { modifierCartLineSchema } from "@/lib/menu-modifiers";
import { priceModifierOrder } from "@/lib/menu-modifier-orders";
import { activeMenuVisit } from "@/lib/menu-analytics";
import { walletEntry } from "@/lib/customer-wallet";
import { parseDeliveryPoint } from "@/lib/delivery-geo";
import { activeKiosk, kioskPaymentChoices } from "@/lib/restaurant-kiosk";
import { paymentProviderIsConfigured } from "@/lib/payments/provider-registry";
import { reserveOrderInventory } from "@/lib/inventory";
import { assertOrderOperations, operationError } from "@/lib/restaurant-operations";
import { quoteDelivery } from "@/lib/restaurant-operation-options";
import { slotUnavailable, takeawayWindow, takeawayWindowSelect } from "@/lib/takeaway-slots";
import type { TakeawayWindow } from "@/lib/takeaway-options";
import { createdOrderTrackingHref } from "@/lib/customer-orders";
import { getCustomerSession } from "@/lib/customer-auth";
import { prepareCustomerDiscount, attachCustomerReward } from "@/lib/customer-club";
import { settleZeroLoyaltyOrder } from "@/lib/customer-loyalty-settlement";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { publishScopedRealtimeEvent } from "@/lib/realtime";
import { scheduleNotification } from "@/lib/sms/notification-service";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { closeExpiredTableSessions, tableSessionTimeoutDate } from "@/lib/table-sessions";
import { qrCashIntentKey } from "@/lib/qr-cash-bill";
import { checkoutPhoneFormatMessage, checkoutPhoneRequiredMessage, isCheckoutPhone, toLatinDigits } from "@/lib/mobile-phone";
import { normalizeCustomerPhone } from "@/lib/loyalty";
import { onlineOrderDeadline, onlineOrderWindowEnded } from "@/lib/payments/order-hold";
import type { CheckoutContext } from "@/lib/public-checkout-attempt";
import { restaurantDomainScopeHeader } from "@/lib/restaurant-domain";
import { namedMenuAvailable } from "@/lib/restaurant-menus";

export type CreateTableOrderState = {
  success: boolean;
  message: string;
  data?: {
    orderId: string;
    orderNumber: number;
    paymentMethod: "CASH" | "ONLINE" | "WALLET";
    paymentRequired?: boolean;
    canStartOnlinePayment?: boolean;
    onlinePaymentExpired?: boolean;
    tableName: string;
    tableSessionId?: string | null;
    trackingHref?: string | null;
    pickup?: TakeawayWindow | null;
    created?: boolean;
  };
  errorCode?: string;
  retryable?: boolean;
};

function toString(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim() : "";
}

const orderDenialMessages = new Map<string, string>([
  ["Restaurant is not available.", "رستوران در حال حاضر در دسترس نیست. کمی بعد منو را دوباره باز کنید."],
  ["Ordering is not available for this restaurant.", "سفارش‌گیری برای این رستوران در دسترس نیست. زمان فعالیت را در منو بررسی کنید."],
  ["Selected payment method is not available.", "روش پرداخت انتخاب‌شده در دسترس نیست. روش‌های فعلی پرداخت را در سبد بررسی کنید."],
  ["Table is required for this restaurant.", "برای ثبت سفارش، کد QR میز را اسکن کنید."],
  ["Table QR code is invalid or inactive.", "کد QR میز معتبر یا فعال نیست. کد روی میز را دوباره اسکن کنید یا از گارسون کمک بگیرید."],
  ["Table session is invalid or expired.", "نشست میز پایان یافته یا معتبر نیست. کد QR همین میز را دوباره اسکن کنید."],
  ["One or more items are unavailable.", "یک یا چند آیتم سفارش در دسترس نیست. منو را تازه کنید و سبد را بررسی کنید."],
  ["Unable to calculate order total.", "محاسبهٔ مبلغ سفارش انجام نشد. تعداد و انتخاب‌های سبد را بررسی کنید."],
  ["Takeaway is not available for this restaurant.", "سفارش بیرون‌بر در حال حاضر در دسترس نیست. نوع تحویل را در سبد عوض کنید."],
  ["Delivery is not available for this restaurant.", "ارسال در حال حاضر در دسترس نیست. نوع تحویل را در سبد عوض کنید."],
  ["Delivery address is required.", "برای ارسال سفارش، نشانی تحویل را در سبد کامل کنید."],
]);

const orderIdentitySchema = z.object({
  restaurantSlug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
  idempotencyKey: z.string().trim().pipe(z.guid()),
});

const checkoutScopeSchema = orderIdentitySchema.extend({
  tableCode: z.string().trim().max(80).regex(/^[a-z0-9-]*$/i).default(""),
  tableSessionId: z.union([z.literal(""), z.string().trim().cuid()]).default(""),
  fulfillmentType: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]).default("DINE_IN"),
  takeawaySlotId: z.string().cuid().optional(),
});

const publicOrderSchema = checkoutScopeSchema.extend({
  catalogId: z.string().cuid().optional(),
  kioskId: z.uuid().optional(),
  customerName: z.string().trim().max(80).optional(),
  customerRewardId: z.union([z.literal(""), z.string().cuid()]).default(""),
  customerPhone: z
    .string()
    .trim()
    .max(20)
    .refine(isCheckoutPhone)
    .transform(toLatinDigits)
    .optional(),
  note: z.string().trim().max(500).optional(),
  paymentMethod: z.enum(["CASH", "ONLINE", "WALLET"]).default("CASH"),
  deliveryAddress: z.string().trim().max(300).optional(),
  deliveryZoneId: z.guid().or(z.literal("")).default(""),
  deliveryPostalCode: z.string().regex(/^(?:|\d{10})$/).default(""),
  deliveryPoint: z.string().max(150).refine(point => Boolean(parseDeliveryPoint(point))).optional(),
  cart: z.array(modifierCartLineSchema).min(1).max(50),
});

type PublicOrderInput = z.infer<typeof publicOrderSchema>;

function parseCart(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

function checkoutFingerprint(input: PublicOrderInput) {
  const payload = { ...input, restaurantSlug: undefined, idempotencyKey: undefined };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

const existingOrderSelect = {
  id: true, restaurantId: true, tableId: true, tableSessionId: true, status: true, orderNumber: true,
  totalInCents: true, currency: true, updatedAt: true, idempotencyPayloadHash: true,
  kioskId: true,
  fulfillmentType: true,
  takeawaySlotId: true, kitchenReleaseAt: true, takeawaySlot: { select: takeawayWindowSelect },
  onlinePaymentExpiresAt: true, onlinePaymentExpiredAt: true,
  table: { select: { name: true, publicToken: true } },
  payments: {
    where: { OR: [
      { provider: { in: ["CASH", "WALLET"] } }, { providerPaymentId: { startsWith: "loyalty:public:" } }, { provider: "ZARINPAL", status: "SUCCEEDED" },
    ] },
    select: { provider: true, providerPaymentId: true, status: true },
  },
} satisfies Prisma.OrderSelect;

type ExistingCheckoutOrder = Prisma.OrderGetPayload<{ select: typeof existingOrderSelect }>;

function findExistingOrder(restaurantSlug: string, idempotencyKey: string) {
  return prisma.order.findFirst({
    where: { idempotencyKey, restaurant: { slug: restaurantSlug, status: "ACTIVE" } },
    select: existingOrderSelect,
  });
}

class CheckoutPayloadConflict extends Error {}
class CheckoutPhoneError extends Error {}

function matchesCheckoutScope(order: ExistingCheckoutOrder, scope: Omit<CheckoutContext, "idempotencyKey">) {
  return order.fulfillmentType === scope.fulfillmentType &&
    (order.takeawaySlotId ?? undefined) === scope.takeawaySlotId &&
    (order.tableSessionId ?? "") === scope.tableSessionId && (order.table?.publicToken ?? "") === scope.tableCode;
}

function replayExistingOrder(order: ExistingCheckoutOrder, input: PublicOrderInput, fingerprint: string) {
  // Orders created before the migration retain their original key and fulfillment scope.
  const matches = order.idempotencyPayloadHash
    ? order.idempotencyPayloadHash === fingerprint
    : matchesCheckoutScope(order, {
      tableCode: input.fulfillmentType === "DINE_IN" ? input.tableCode : "",
      tableSessionId: input.fulfillmentType === "DINE_IN" ? input.tableSessionId : "",
      fulfillmentType: input.fulfillmentType,
      takeawaySlotId: input.takeawaySlotId,
    });
  if (!matches) throw new CheckoutPayloadConflict();
  return existingOrderResult(order);
}

function existingOrderResult(order: ExistingCheckoutOrder) {
  const paymentMethod = order.payments.some(payment => payment.provider === "WALLET") ? "WALLET" as const : order.payments.some(payment =>
    payment.provider === "CASH" || payment.providerPaymentId?.startsWith("loyalty:public:CASH:"),
  ) ? "CASH" as const : "ONLINE" as const;
  const onlinePaymentExpired = Boolean(order.onlinePaymentExpiredAt ||
    (order.status === "AWAITING_PAYMENT" && onlineOrderWindowEnded(order)));
  return {
    created: false,
    orderNumber: order.orderNumber,
    paymentMethod,
    paymentRequired: order.totalInCents > 0,
    canStartOnlinePayment: paymentMethod === "ONLINE" && Boolean(order.currency) && order.totalInCents > 0 &&
      !order.payments.some(payment => payment.status === "SUCCEEDED") &&
      !["CANCELLED", "REJECTED"].includes(order.status) && !onlinePaymentExpired,
    onlinePaymentExpired,
    onlinePaymentConfirmed: order.payments.some(payment => payment.provider === "ZARINPAL" && payment.status === "SUCCEEDED"),
    pickup: order.takeawaySlot ? takeawayWindow(order.takeawaySlot) : null,
    tableSessionId: order.tableSessionId,
    event: {
      id: order.id,
      restaurantId: order.restaurantId,
      tableId: order.tableId,
      status: order.status,
      updatedAt: order.updatedAt,
      kitchenReleaseAt: order.kitchenReleaseAt,
    },
    table: {
      name: order.table?.name ?? "بدون میز",
    },
  };
}

async function createOrderWithRetry(params: PublicOrderInput, fingerprint: string, visitId: string | null) {
  const smsRestaurant = await prisma.restaurant.findUnique({
    where: { slug: params.restaurantSlug },
    select: { id: true },
  });
  const smsState = smsRestaurant
    ? await getSMSGlobalState(smsRestaurant.id)
    : null;
  const customerAccount = smsRestaurant && !params.kioskId ? await getCustomerSession(smsRestaurant.id) : null;
  const submittedPhone = customerAccount?.phone ?? params.customerPhone;
  const customerPhone = submittedPhone ? normalizeCustomerPhone(submittedPhone) ?? submittedPhone : undefined;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (transaction) => {
          const now = new Date();
          const platformSetting = await transaction.platformSetting.findUnique({
            where: { key: "platform" },
            select: {
              enableOrdering: true,
              enablePayments: true,
              enablePublicMenus: true,
              maintenanceMode: true,
            },
          });
          const restaurant = await transaction.restaurant.findFirst({
            where: { slug: params.restaurantSlug, status: "ACTIVE" },
            select: {
              id: true,
              timezone: true,
              currency: true,
              orderMode: true,
              orderingMode: true,
              paymentMode: true,
              takeawayEnabled: true,
              deliveryEnabled: true,
              customerAccountEnabled: true,
            },
          });

          if (!restaurant || platformSetting?.maintenanceMode || platformSetting?.enablePublicMenus === false) {
            throw new Error("Restaurant is not available.");
          }

          const existingOrder = await transaction.order.findUnique({
            where: {
              restaurantId_idempotencyKey: {
                restaurantId: restaurant.id,
                idempotencyKey: params.idempotencyKey,
              },
            },
            select: existingOrderSelect,
          });

          if (existingOrder) return replayExistingOrder(existingOrder, params, fingerprint);
          await assertRestaurantPlanFeature(transaction, restaurant.id, "ordering");
          if (params.catalogId) {
            const catalog = await transaction.restaurantMenu.findFirst({ where: { id: params.catalogId, restaurantId: restaurant.id, isPublished: true } });
            if (!catalog || !namedMenuAvailable(catalog, restaurant.timezone, now)) throw operationError("این منو در حال حاضر برای سفارش در دسترس نیست.");
            const itemIds = [...new Set(params.cart.map(item => item.id))];
            const matches = await transaction.menuItem.count({ where: {
              id: { in: itemIds }, restaurantId: restaurant.id, categoryId: { in: catalog.categoryIds }, category: { isActive: true },
            } });
            if (matches !== itemIds.length) throw operationError("زمان‌بندی یا آیتم‌های این منو تغییر کرده‌اند. سبد را تازه کنید.");
          }
          if (params.takeawaySlotId && params.fulfillmentType !== "TAKEAWAY") {
            throw slotUnavailable("بازهٔ دریافت برای سفارش بیرون‌بر است.");
          }
          const { settings: operations, pickup } = await assertOrderOperations(transaction, restaurant.id, params.cart.map(item => item.id), now, true, params.takeawaySlotId);

          if (
            restaurant.orderingMode !== "ORDER_ACTIVE" ||
            platformSetting?.enableOrdering === false
          ) {
            throw new Error("Ordering is not available for this restaurant.");
          }
          if (params.paymentMethod !== "WALLET" && (
            (restaurant.paymentMode === "ONLINE_ONLY" &&
              params.paymentMethod !== "ONLINE") ||
            (restaurant.paymentMode === "CASH_ONLY" &&
              params.paymentMethod !== "CASH")
          )) {
            throw new Error("Selected payment method is not available.");
          }
          const kiosk = params.kioskId ? await activeKiosk(transaction, restaurant.id, params.kioskId) : null;
          if (params.kioskId) {
            if (!kiosk || params.paymentMethod === "WALLET" || params.fulfillmentType !== "DINE_IN" || params.tableCode || params.tableSessionId || params.customerRewardId) {
              throw operationError("نشست کیوسک در دسترس نیست.");
            }
            const choices = kioskPaymentChoices(kiosk, restaurant.paymentMode, platformSetting?.enablePayments !== false);
            if (params.paymentMethod === "CASH" ? !choices.cash : !choices.online) throw operationError("این روش پرداخت برای کیوسک فعال نیست.");
            if (params.paymentMethod === "ONLINE" && !(await paymentProviderIsConfigured(restaurant.id))) throw operationError("درگاه دستگاه در دسترس نیست.");
          }
          if (smsState?.fullyEnabled && !customerPhone && !kiosk) {
            throw new CheckoutPhoneError(checkoutPhoneRequiredMessage);
          }
          if (params.fulfillmentType === "TAKEAWAY" && !restaurant.takeawayEnabled) {
            throw new Error("Takeaway is not available for this restaurant.");
          }
          if (params.fulfillmentType === "DELIVERY") {
            if (!restaurant.deliveryEnabled) throw new Error("Delivery is not available for this restaurant.");
            if (!customerPhone) throw new CheckoutPhoneError(checkoutPhoneRequiredMessage);
            if (!params.deliveryAddress || params.deliveryAddress.length < 5) {
              throw new Error("Delivery address is required.");
            }
          }

          const hasTableInput = Boolean(
            params.fulfillmentType === "DINE_IN" && (params.tableCode || params.tableSessionId),
          );
          if (params.fulfillmentType === "DINE_IN" && restaurant.orderMode === "TABLE" && !hasTableInput && !kiosk) {
            throw new Error("Table is required for this restaurant.");
          }
          if (hasTableInput && (!params.tableCode || !params.tableSessionId)) {
            throw new Error("Table session is invalid or expired.");
          }

          const table = hasTableInput
            ? await transaction.table.findFirst({
                where: {
                  restaurantId: restaurant.id,
                  publicToken: params.tableCode ?? "",
                  status: "ACTIVE",
                },
                select: {
                  id: true,
                  name: true,
                },
              })
            : null;

          if (hasTableInput && !table) {
            throw new Error("Table QR code is invalid or inactive.");
          }

          await closeExpiredTableSessions(transaction, restaurant.id, now);

          const tableSession = table
            ? await transaction.tableSession.findFirst({
                where: {
                  id: params.tableSessionId ?? "",
                  restaurantId: restaurant.id,
                  tableId: table.id,
                  status: "ACTIVE",
                  lastActivityAt: { gte: tableSessionTimeoutDate(now) },
                },
                select: { id: true },
              })
            : null;

          if (table && !tableSession) {
            throw new Error("Table session is invalid or expired.");
          }

          if (table && tableSession) {
            await transaction.tableSession.updateMany({
              where: {
                id: tableSession.id,
                restaurantId: restaurant.id,
                tableId: table.id,
                status: "ACTIVE",
              },
              data: { lastActivityAt: now },
            });
          }

          const { subtotalInCents, orderItems, pricingLines } = await priceModifierOrder(transaction, restaurant.id, params.cart,table?.id);

          if (subtotalInCents <= 0) {
            throw new Error("Unable to calculate order total.");
          }

          const lastOrder = await transaction.order.findFirst({
            where: { restaurantId: restaurant.id },
            orderBy: { orderNumber: "desc" },
            select: { orderNumber: true },
          });

          const orderNumber = (lastOrder?.orderNumber ?? 0) + 1;
          const customerAccountId = restaurant.customerAccountEnabled ? customerAccount?.id ?? null : null;
          const discountInCents = await prepareCustomerDiscount(transaction, { restaurantId: restaurant.id, customerId: customerAccountId, rewardId: params.customerRewardId, currency: restaurant.currency, subtotal: subtotalInCents, pricingLines });
          let delivery; try { delivery = quoteDelivery(operations, { fulfillmentType: params.fulfillmentType, zoneId: params.deliveryZoneId, postalCode: params.deliveryPostalCode, point: parseDeliveryPoint(params.deliveryPoint), subtotal: subtotalInCents, discount: discountInCents }); } catch (error) { throw operationError(error instanceof Error ? error.message : "محدودهٔ ارسال معتبر نیست."); }
          const totalInCents = subtotalInCents - discountInCents + delivery.fee;
          if (totalInCents > 2_147_483_647) throw operationError("مبلغ سفارش از سقف مجاز بیشتر است.");
          if (params.paymentMethod === "WALLET" && (!customerAccountId || totalInCents <= 0)) throw operationError("پرداخت از کیف پول به حساب فعال و مبلغ معتبر نیاز دارد.");
          const awaitingPayment = totalInCents > 0 && params.paymentMethod === "ONLINE";
          if (awaitingPayment) await assertRestaurantPlanFeature(transaction, restaurant.id, "payments");
          const paymentDeadline = onlineOrderDeadline(now);
          const menuVisit = await activeMenuVisit(transaction, visitId, restaurant.id, restaurant.timezone, now);

          const order = await transaction.order.create({
            data: {
              restaurantId: restaurant.id,
              menuVisitId: menuVisit?.id,
              kioskId: kiosk?.id,
              idempotencyKey: params.idempotencyKey,
              idempotencyPayloadHash: fingerprint,
              tableId: table?.id ?? null,
              tableSessionId: tableSession?.id ?? null,
              status: awaitingPayment ? "AWAITING_PAYMENT" : "NEW",
              onlinePaymentExpiresAt: awaitingPayment
                ? pickup && pickup.kitchenReleaseAt < paymentDeadline ? pickup.kitchenReleaseAt : paymentDeadline
                : null,
              orderNumber,
              customerName: params.customerName,
              customerPhone,
              customerAccountId,
              discountInCents,
              note: params.note,
              fulfillmentType: params.fulfillmentType,
              takeawaySlotId: pickup?.id,
              kitchenReleaseAt: pickup?.kitchenReleaseAt,
              deliveryAddress: params.fulfillmentType === "DELIVERY" ? params.deliveryAddress : null,
              deliveryFeeInCents: delivery.fee,
              deliveryZoneSnapshot: delivery.snapshot,
              deliveryStatus: params.fulfillmentType === "DELIVERY" && !awaitingPayment ? "WAITING" : null,
              subtotalInCents,
              taxInCents: 0,
              serviceInCents: delivery.fee,
              totalInCents,
              currency: restaurant.currency,
              items: {
                create: orderItems,
              },
              payments:
                totalInCents > 0 && params.paymentMethod === "CASH"
                  ? {
                      create: {
                        amountInCents: totalInCents,
                        currency: restaurant.currency,
                        provider: "CASH",
                        providerPaymentId: qrCashIntentKey(restaurant.id, params.idempotencyKey),
                        restaurantId: restaurant.id,
                        status: "PENDING",
                      },
                    }
                  : undefined,
            },
            select: {
              id: true,
              restaurantId: true,
              tableId: true,
              status: true,
              orderNumber: true,
              updatedAt: true,
            },
          });

          await reserveOrderInventory(transaction, restaurant.id, order.id, now, pickup?.startsAt);
          await attachCustomerReward(transaction, restaurant.id, params.customerRewardId, order.id);
          if (params.paymentMethod === "WALLET" && customerAccountId) {
            await walletEntry(transaction, { restaurantId: restaurant.id, customerId: customerAccountId, currency: restaurant.currency }, `order:${order.id}`, -totalInCents);
            await transaction.payment.create({ data: {
              restaurantId: restaurant.id, orderId: order.id, provider: "WALLET", providerPaymentId: `wallet:order:${order.id}`,
              amountInCents: totalInCents, currency: restaurant.currency, status: "SUCCEEDED", paidAt: now,
            } });
          }
          if (totalInCents === 0 && params.paymentMethod !== "WALLET") await settleZeroLoyaltyOrder(transaction, { restaurantId: restaurant.id, orderId: order.id, currency: restaurant.currency, source: "PUBLIC", method: params.paymentMethod });
          if (pickup && pickup.kitchenReleaseAt <= new Date()) throw slotUnavailable();
          return {
            created: true,
            orderNumber: order.orderNumber,
            paymentMethod: params.paymentMethod,
            paymentRequired: totalInCents > 0,
            canStartOnlinePayment: awaitingPayment,
            onlinePaymentExpired: false,
            onlinePaymentConfirmed: false,
            pickup: pickup ? takeawayWindow(pickup) : null,
            tableSessionId: tableSession?.id ?? null,
            event: {
              id: order.id,
              restaurantId: order.restaurantId,
              tableId: order.tableId,
              status: order.status,
              updatedAt: order.updatedAt,
              kitchenReleaseAt: pickup?.kitchenReleaseAt ?? null,
            },
            table: {
              name: table?.name ?? "بدون میز",
            },
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") {
          const existingOrder = await findExistingOrder(params.restaurantSlug, params.idempotencyKey);
          if (existingOrder) return replayExistingOrder(existingOrder, params, fingerprint);
        }

        if (attempt < 3 && (error.code === "P2002" || error.code === "P2034")) {
          continue;
        }
      }

      throw error;
    }
  }

  throw new Error("Unable to create order.");
}

function parseOrderForm(formData: FormData) {
  return publicOrderSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    catalogId: toString(formData.get("catalogId")) || undefined,
    tableCode: toString(formData.get("tableCode")),
    tableSessionId: toString(formData.get("tableSessionId")),
    idempotencyKey: toString(formData.get("idempotencyKey")),
    customerName: toString(formData.get("customerName")) || undefined,
    customerRewardId: toString(formData.get("customerRewardId")),
    customerPhone: toString(formData.get("customerPhone")) || undefined,
    kioskId: toString(formData.get("kioskId")) || undefined,
    note: toString(formData.get("note")) || undefined,
    paymentMethod: toString(formData.get("paymentMethod")) || "CASH",
    fulfillmentType: toString(formData.get("fulfillmentType")) || "DINE_IN",
    takeawaySlotId: toString(formData.get("takeawaySlotId")) || undefined,
    deliveryAddress: toString(formData.get("deliveryAddress")) || undefined,
    deliveryZoneId: toString(formData.get("deliveryZoneId")),
    deliveryPoint: toString(formData.get("deliveryPoint")) || undefined,
    deliveryPostalCode: toString(formData.get("deliveryPostalCode")).replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))),
    cart: parseCart(toString(formData.get("cart"))),
  });
}

const invalidOrderInput: CreateTableOrderState = {
  success: false,
  message: "اطلاعات میز یا سبد سفارش معتبر نیست.",
  errorCode: "INVALID_INPUT",
  retryable: false,
};

function invalidCheckoutPhone(message: string): CreateTableOrderState {
  return { success: false, message, errorCode: "INVALID_PHONE", retryable: false };
}

const checkoutConflict: CreateTableOrderState = {
  success: false,
  message: "اطلاعات این سفارش با تلاش قبلی متفاوت است. سبد را بررسی کنید.",
  errorCode: "IDEMPOTENCY_KEY_CONFLICT",
  retryable: false,
};

const orderRateLimited: CreateTableOrderState = {
  success: false,
  message: "تعداد درخواست‌های سفارش زیاد است. چند دقیقه صبر کنید و سپس دوباره تلاش کنید.",
  errorCode: "RATE_LIMITED",
};

export async function recoverTableOrder(
  input: CheckoutContext & { restaurantSlug: string },
): Promise<CreateTableOrderState> {
  const parsed = checkoutScopeSchema.safeParse(input);
  if (!parsed.success) return invalidOrderInput;
  const { restaurantSlug, idempotencyKey } = parsed.data;
  const requestHeaders = await headers();
  const domainScope = requestHeaders.get(restaurantDomainScopeHeader);
  if (domainScope && domainScope !== restaurantSlug) return invalidOrderInput;
  const ip = clientIpFromHeaders(requestHeaders);
  const limit = await checkRateLimit({
    identifier: `${ip === "unknown" ? idempotencyKey : ip}:${restaurantSlug}`,
    limit: 20,
    scope: "public-order-recovery",
    windowMs: 5 * 60 * 1_000,
  });
  if (!limit.allowed) return orderRateLimited;

  try {
    const order = await findExistingOrder(restaurantSlug, idempotencyKey);
    if (!order?.idempotencyPayloadHash || !matchesCheckoutScope(order, parsed.data)) {
      return {
        success: false,
        message: "هنوز نتیجه‌ای برای این تلاش پیدا نشد.",
        errorCode: "ORDER_ATTEMPT_NOT_FOUND",
      };
    }
    return await checkoutResponse(existingOrderResult(order), restaurantSlug);
  } catch (error) {
    console.error("[recover-table-order]", error);
    return { success: false, message: "نتیجهٔ سفارش در دسترس نیست. دوباره بررسی کنید.", errorCode: "UNEXPECTED_ERROR" };
  }
}

export async function createTableOrder(
  _previousState: CreateTableOrderState,
  formData: FormData,
): Promise<CreateTableOrderState> {
  const parsedInput = parseOrderForm(formData);
  if (!parsedInput.success) {
    return parsedInput.error.issues.some(issue => issue.path[0] === "customerPhone")
      ? invalidCheckoutPhone(checkoutPhoneFormatMessage)
      : invalidOrderInput;
  }
  const { restaurantSlug, tableCode, tableSessionId, fulfillmentType } = parsedInput.data;
  const requestHeaders = await headers();
  const domainScope = requestHeaders.get(restaurantDomainScopeHeader);
  if (domainScope && domainScope !== restaurantSlug) return invalidOrderInput;
  const ip = clientIpFromHeaders(requestHeaders);
  const guestId = z.guid().safeParse(toString(formData.get("guestId")));
  const tableOrder = fulfillmentType === "DINE_IN" && tableCode && tableSessionId;
  const session = tableOrder ? `table:${tableSessionId}`
    : guestId.success ? `guest:${guestId.data.toLowerCase()}` : ip === "unknown" ? `order:${parsedInput.data.idempotencyKey}` : `ip:${ip}`;
  const sessionLimit = await checkRateLimit({
    identifier: `${restaurantSlug}:${session}`,
    limit: 8,
    scope: "public-order-session",
    windowMs: 5 * 60 * 1_000,
  });
  if (!sessionLimit.allowed) return orderRateLimited;

  // Allow many active tables and guests behind one connection. Only requests
  // eligible at the table/guest level count against this shared ceiling.
  const networkLimit = ip === "unknown" ? { allowed: true } : await checkRateLimit({
    identifier: `${ip}:${restaurantSlug}`,
    limit: 120,
    scope: "public-order-network",
    windowMs: 10 * 60 * 1_000,
  });
  if (!networkLimit.allowed) return orderRateLimited;

  let createdOrder: Awaited<ReturnType<typeof createOrderWithRetry>>;
  try {
    const visitId = toString(formData.get("menuVisitId"));
    createdOrder = await createOrderWithRetry(parsedInput.data, checkoutFingerprint(parsedInput.data), /^visit-[a-f0-9]{32}$/.test(visitId) ? visitId : null);
  } catch (error) {
    if (error instanceof CheckoutPayloadConflict) return checkoutConflict;
    if (error instanceof CheckoutPhoneError) return invalidCheckoutPhone(error.message);
    if (error instanceof AppError && (error.code.startsWith("ORD_") || error.code.startsWith("CUS_"))) {
      return { success: false, message: error.message, errorCode: error.code, retryable: error.retryable === true };
    }
    if (error instanceof AppError && error.code === "SUB_403") {
      return {
        success: false,
        message: "این روش ثبت سفارش در دسترس نیست. روش دیگری را انتخاب کنید یا از کارکنان رستوران کمک بگیرید.",
        errorCode: "PLAN_FEATURE_DISABLED",
        retryable: false,
      };
    }

    const denialMessage = error instanceof Error ? orderDenialMessages.get(error.message) : undefined;
    if (denialMessage) {
      return {
        success: false,
        message: denialMessage,
        errorCode: "ORDER_REJECTED",
        retryable: false,
      };
    }

    console.error("[create-table-order]", error);
    return {
      success: false,
      message: "ثبت سفارش تأیید نشد. اتصال را بررسی کنید و همین سفارش را دوباره ارسال کنید.",
      errorCode: "UNEXPECTED_ERROR",
    };
  }

  if (createdOrder.created && createdOrder.event.status !== "AWAITING_PAYMENT") {
    revalidatePath(`/dashboard/${restaurantSlug}`);
    revalidatePath(`/kitchen/${restaurantSlug}`);
    await publishScopedRealtimeEvent({
      entity: "order",
      type: "order.created",
      restaurantId: createdOrder.event.restaurantId,
      entityId: createdOrder.event.id,
      payload: {
        orderId: createdOrder.event.id,
        tableId: createdOrder.event.tableId,
        status: createdOrder.event.status,
        kitchenReleaseAt: createdOrder.event.kitchenReleaseAt?.toISOString(),
      },
      timestamp: createdOrder.event.updatedAt,
    });
    scheduleNotification({
      entityId: createdOrder.event.id,
      restaurantId: createdOrder.event.restaurantId,
      type: "ORDER_CREATED",
    });
  }

  return checkoutResponse(createdOrder, restaurantSlug);
}

async function checkoutResponse(
  createdOrder: Awaited<ReturnType<typeof createOrderWithRetry>>,
  restaurantSlug: string,
): Promise<CreateTableOrderState> {
  const number = createdOrder.orderNumber.toLocaleString("fa-IR");
  let message = createdOrder.paymentRequired ? `سفارش شمارهٔ ${number} به آشپزخانه ارسال شد.` : `سفارش شمارهٔ ${number} با پاداش ثبت شد. این سفارش به پرداخت نیاز ندارد.`;
  if (createdOrder.pickup) message = `پیش‌سفارش شمارهٔ ${number} برای بازهٔ دریافت انتخابی ثبت شد.`;
  if (createdOrder.onlinePaymentConfirmed) message = "وجه سفارش تأیید شده است. آخرین وضعیت را در صفحهٔ پیگیری ببینید.";
  else if (createdOrder.onlinePaymentExpired) message = "مهلت پرداخت به پایان رسیده است. برای ثبت دوباره به منو برگردید.";
  else if (createdOrder.event.status === "AWAITING_PAYMENT") message = "سفارش برای پرداخت رزرو شد. آشپزخانه پس از تأیید پرداخت آن را دریافت می‌کند.";
  else if (createdOrder.event.status === "CANCELLED" || createdOrder.event.status === "REJECTED") message = `سفارش شمارهٔ ${number} لغو شده است.`;
  if (createdOrder.pickup && createdOrder.event.status === "AWAITING_PAYMENT" && !createdOrder.onlinePaymentExpired) {
    message = "بازهٔ دریافت تا مهلت پرداخت رزرو است. پس از تأیید پرداخت، آشپزخانه سفارش را در زمان آماده‌سازی می‌بیند.";
  }

  return {
    success: true,
    message,
    data: {
      orderId: createdOrder.event.id,
      orderNumber: createdOrder.orderNumber,
      paymentMethod: createdOrder.paymentMethod,
      paymentRequired: createdOrder.paymentRequired,
      canStartOnlinePayment: createdOrder.canStartOnlinePayment,
      onlinePaymentExpired: createdOrder.onlinePaymentExpired,
      tableName: createdOrder.table.name,
      tableSessionId: createdOrder.tableSessionId,
      trackingHref: await createdOrderTrackingHref(createdOrder.event.restaurantId, restaurantSlug, createdOrder.event.id),
      pickup: createdOrder.pickup,
      created: createdOrder.created,
    },
  };
}
