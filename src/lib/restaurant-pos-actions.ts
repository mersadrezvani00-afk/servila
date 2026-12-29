import "server-only";

import {deviceIdentity} from "./device-jobs";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import type { RestaurantAccess } from "@/lib/tenant";
import type { ActionResult } from "@/lib/action-result";
import { AppError } from "@/lib/errors";
import { modifierCartLineSchema, modifierLineKey } from "@/lib/menu-modifiers";
import { priceModifierOrder } from "@/lib/menu-modifier-orders";
import { normalizeCustomerPhone } from "@/lib/loyalty";
import { prepareCustomerDiscount, attachCustomerReward, getCustomerClubData, claimCustomerReward } from "@/lib/customer-club";
import { consumeCustomerOtp, requestCustomerOtp, customerError } from "@/lib/customer-auth";
import { verifiedPosCustomer } from "@/lib/pos-customer-auth";
import { settleZeroLoyaltyOrder } from "@/lib/customer-loyalty-settlement";
import type { CustomerAccountData } from "@/lib/customer-account-options";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { publishScopedRealtimeEvent } from "@/lib/realtime";
import { scheduleNotification } from "@/lib/sms/notification-service";
import { requireKitchenAccess, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { reserveOrderInventory } from "@/lib/inventory";
import { assertOrderOperations, operationError } from "@/lib/restaurant-operations";
import { quoteDelivery } from "@/lib/restaurant-operation-options";
import { parseDeliveryPoint } from "@/lib/delivery-geo";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { orderCurrencyNeedsReview } from "@/lib/order-payment-summary";

type CreatePosOrderData = {
  orderId: string;
  orderNumber: number;
  paymentMethod: "UNPAID" | "CASH" | "CARD";
  paymentRequired?: boolean;
};

const posPaymentMethods = ["UNPAID", "CASH", "CARD"] as const;

function recordedPosMethod(payment?: { provider: string; status: string; providerPaymentId: string | null }): CreatePosOrderData["paymentMethod"] {
  if (payment?.status === "SUCCEEDED" && payment.provider === "MANUAL" && payment.providerPaymentId?.startsWith("pos:loyalty:")) {
    const method = payment.providerPaymentId.split(":")[2];
    if (method === "UNPAID" || method === "CASH" || method === "CARD") return method;
  }
  return payment?.status === "SUCCEEDED" && (payment.provider === "CASH" || payment.provider === "CARD") ? payment.provider : "UNPAID";
}

const cartLineSchema = modifierCartLineSchema;

const posOrderSchema = z
  .object({
    restaurantSlug: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
    idempotencyKey: z.guid(),
    tableId: z.union([z.literal(""), z.string().cuid()]),
    customerName: z.string().trim().max(80),
    customerRewardId: z.union([z.literal(""), z.string().cuid()]).default(""),
    customerVerificationToken: z.union([z.literal(""), z.string().regex(/^[a-f0-9]{64}$/)]).default(""),
    customerPhone: z.string().trim().max(20).regex(/^(?:|09\d{9}|\+989\d{9}|989\d{9})$/),
    note: z.string().trim().max(500),
    fulfillmentType: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]),
    deliveryAddress: z.string().trim().max(300),
    deliveryZoneId: z.guid().or(z.literal("")).default(""),
    deliveryPoint: z.string().max(150).refine(point => Boolean(parseDeliveryPoint(point))).optional(),
    deliveryPostalCode: z.string().regex(/^(?:|\d{10})$/).default(""),
    paymentMethod: z.enum(posPaymentMethods),
    cart: z.array(cartLineSchema).min(1).max(50),
  })
  .superRefine((value, context) => {
    if (new Set(value.cart.map((line) => modifierLineKey(line.id, line.selections))).size !== value.cart.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate menu items are not allowed.",
        path: ["cart"],
      });
    }
  });

function readText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function readCart(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

export async function createPosOrder(
  formData: FormData,
  authorizedAccess?: RestaurantAccess,
  offlineCash?: { capturedAt: string; amountInCents: number; currency: string; shiftId: string },
  channelFingerprint?:string,
  channelToken?:string,
): Promise<ActionResult<CreatePosOrderData>> {
  const parsed = posOrderSchema.safeParse({
    restaurantSlug: readText(formData, "restaurantSlug"),
    idempotencyKey: readText(formData, "idempotencyKey"),
    tableId: readText(formData, "tableId"),
    customerName: readText(formData, "customerName"),
    customerRewardId: readText(formData, "customerRewardId"),
    customerVerificationToken: readText(formData, "customerVerificationToken"),
    customerPhone: readText(formData, "customerPhone"),
    note: readText(formData, "note"),
    fulfillmentType: readText(formData, "fulfillmentType") || "DINE_IN",
    deliveryAddress: readText(formData, "deliveryAddress"),
    deliveryZoneId: readText(formData, "deliveryZoneId"),
    deliveryPoint: readText(formData, "deliveryPoint") || undefined,
    deliveryPostalCode: readText(formData, "deliveryPostalCode").replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))),
    paymentMethod: readText(formData, "paymentMethod") || "UNPAID",
    cart: readCart(readText(formData, "cart")),
  });

  if (!parsed.success) {
    return {
      success: false,
      message: "اطلاعات سفارش کامل یا معتبر نیست.",
      errorCode: "INVALID_INPUT",
    };
  }

  const access = authorizedAccess ?? await requireKitchenAccess(parsed.data.restaurantSlug);
  if (access.restaurant.slug !== parsed.data.restaurantSlug) return { success: false, message: "دسترسی به این رستوران مجاز نیست.", errorCode: "FORBIDDEN" };
  if (access.isSuperAdmin && !authorizedAccess) await requireAdminCrossTenantAccess("Create or settle restaurant POS order", access.restaurant.id);

  if (access.role === "KITCHEN_STAFF" && parsed.data.paymentMethod !== "UNPAID") {
    return { success: false, message: "شما مجوز ثبت پرداخت ندارید.", errorCode: "FORBIDDEN" };
  }
  if (access.role === "KITCHEN_STAFF" && parsed.data.customerRewardId) return { success: false, message: "شما مجوز استفاده از پاداش مشتری ندارید." };
  const offlineFingerprint = offlineCash
    ? `offline:${createHash("sha256").update(JSON.stringify([access.user.id, parsed.data, offlineCash])).digest("hex")}`
    : channelFingerprint??null;
  function assertOfflineReplay(prior: string | null) {
    if(channelFingerprint && prior!==channelFingerprint) throw operationError("این شمارهٔ مرجع قبلاً با اقلام دیگری ثبت شده است.");
    if (offlineFingerprint && prior !== offlineFingerprint) throw operationError("شناسهٔ صندوق آفلاین با اطلاعات دریافت قبلی مطابقت ندارد.");
  }

  try {
    await assertStaffPermission(access, "pos");
    if (parsed.data.paymentMethod !== "UNPAID") await assertStaffPermission(access, "payments");
    if (parsed.data.customerRewardId) await assertStaffPermission(access, "discounts");
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");

    const findExistingOrder = () =>
      prisma.order.findUnique({
        where: {
          restaurantId_idempotencyKey: {
            restaurantId: access.restaurant.id,
            idempotencyKey: parsed.data.idempotencyKey,
          },
        },
        select: {
          id: true,
          orderNumber: true,
          totalInCents: true,
          idempotencyPayloadHash: true,
          restaurantId: true,
          tableId: true,
          status: true,
          updatedAt: true,
          payments: {
            where: { providerPaymentId: { startsWith: "pos:" } },
            select: { provider: true, status: true, providerPaymentId: true },
            take: 1,
          },
        },
      });

    let createdOrder:
      | {
          created: boolean;
          id: string;
          orderNumber: number;
          restaurantId: string;
          tableId: string | null;
          status: "NEW";
          updatedAt: Date;
          paymentMethod: CreatePosOrderData["paymentMethod"];
          paymentRequired: boolean;
        }
      | undefined;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        createdOrder = await prisma.$transaction(
          async (transaction) => {
            if(channelToken){
              const link=await deviceIdentity(transaction,channelToken);
              if(link.kind!=="CHANNEL"||link.restaurantId!==access.restaurant.id||link.ownerId!==access.user.id||!channelFingerprint?.startsWith("channel:"+link.id+":"))throw operationError("این اتصال معتبر نیست.");
            }
            const existing = await transaction.order.findUnique({
              where: {
                restaurantId_idempotencyKey: {
                  restaurantId: access.restaurant.id,
                  idempotencyKey: parsed.data.idempotencyKey,
                },
              },
              select: {
                id: true,
                orderNumber: true,
                totalInCents: true,
                idempotencyPayloadHash: true,
                restaurantId: true,
                tableId: true,
                status: true,
                updatedAt: true,
                payments: {
                  where: { providerPaymentId: { startsWith: "pos:" } },
                  select: { provider: true, status: true, providerPaymentId: true },
                  take: 1,
                },
              },
            });

            if (existing) {
              assertOfflineReplay(existing.idempotencyPayloadHash);
              return {
                created: false,
                ...existing,
                status: "NEW" as const,
                paymentMethod: recordedPosMethod(existing.payments[0]),
                paymentRequired: existing.totalInCents > 0,
              };
            }

            await assertStaffPermission(access, "pos", transaction);
            if (parsed.data.paymentMethod !== "UNPAID") await assertStaffPermission(access, "payments", transaction);
            if (parsed.data.customerRewardId) await assertStaffPermission(access, "discounts", transaction);
            const { settings: operations } = await assertOrderOperations(transaction, access.restaurant.id, parsed.data.cart.map(item => item.id), new Date(), false);
            const table = parsed.data.tableId && parsed.data.fulfillmentType === "DINE_IN"
              ? await transaction.table.findFirst({
                  where: {
                    id: parsed.data.tableId,
                    restaurantId: access.restaurant.id,
                    status: "ACTIVE",
                  },
                  select: { id: true },
                })
              : null;

            if (parsed.data.tableId && parsed.data.fulfillmentType === "DINE_IN" && !table) {
              throw new Error("POS_TABLE_INVALID");
            }

            const { subtotalInCents, orderItems, pricingLines } = await priceModifierOrder(transaction, access.restaurant.id, parsed.data.cart,table?.id);

            if (subtotalInCents <= 0) {
              throw new Error("POS_TOTAL_INVALID");
            }

            const restaurant = await transaction.restaurant.findUniqueOrThrow({
              where: { id: access.restaurant.id },
              select: { currency: true, takeawayEnabled: true, deliveryEnabled: true, customerAccountEnabled: true },
            });
            if (parsed.data.fulfillmentType === "TAKEAWAY" && !restaurant.takeawayEnabled) {
              throw new Error("POS_TAKEAWAY_DISABLED");
            }
            if (parsed.data.fulfillmentType === "DELIVERY") {
              if (!restaurant.deliveryEnabled) throw new Error("POS_DELIVERY_DISABLED");
              if (!parsed.data.customerPhone || parsed.data.deliveryAddress.length < 5) {
                throw new Error("POS_DELIVERY_DETAILS_REQUIRED");
              }
            }

            const lastOrder = await transaction.order.findFirst({
              where: { restaurantId: access.restaurant.id },
              orderBy: { orderNumber: "desc" },
              select: { orderNumber: true },
            });

            const customerPhone = normalizeCustomerPhone(parsed.data.customerPhone);
            const customer = restaurant.customerAccountEnabled && customerPhone ? await transaction.customerAccount.findFirst({ where: { restaurantId: access.restaurant.id, phone: customerPhone, isActive: true }, select: { id: true } }) : null;
            if (parsed.data.customerRewardId) {
              const verified = await verifiedPosCustomer({ restaurantId: access.restaurant.id, actorUserId: access.user.id, phone: parsed.data.customerPhone, token: parsed.data.customerVerificationToken }, transaction);
              if (verified.id !== customer?.id) throw customerError("تخفیف و شمارهٔ تأییدشده با حساب مشتری مطابقت ندارند.", 403);
            }
            const discountInCents = await prepareCustomerDiscount(transaction, { restaurantId: access.restaurant.id, customerId: customer?.id ?? null, rewardId: parsed.data.customerRewardId, currency: restaurant.currency, subtotal: subtotalInCents, pricingLines });
            let delivery; try { delivery = quoteDelivery(operations, { fulfillmentType: parsed.data.fulfillmentType, zoneId: parsed.data.deliveryZoneId, postalCode: parsed.data.deliveryPostalCode, point: parseDeliveryPoint(parsed.data.deliveryPoint), subtotal: subtotalInCents, discount: discountInCents }); } catch (error) { throw operationError(error instanceof Error ? error.message : "محدودهٔ ارسال معتبر نیست."); }
            const totalInCents = subtotalInCents - discountInCents + delivery.fee;
            if (totalInCents > 2_147_483_647) throw operationError("مبلغ سفارش از سقف مجاز بیشتر است.");
            if (offlineCash) {
              if (parsed.data.paymentMethod !== "CASH" || totalInCents !== offlineCash.amountInCents || restaurant.currency !== offlineCash.currency) {
                throw operationError("مبلغ یا واحد پول با دریافت آفلاین یکسان نیست. مورد را در صندوق بررسی کنید.");
              }
              const shift = await transaction.$queryRaw<{ id: string }[]>`SELECT id FROM "PosShift" WHERE id=${offlineCash.shiftId} AND "restaurantId"=${access.restaurant.id}
                AND currency=${offlineCash.currency} AND status='OPEN' FOR UPDATE`;
              if (!shift.length) throw operationError("شیفت دریافت آفلاین بسته شده است. مبلغ را با مدیر صندوق بررسی کنید.");
            }
            const order = await transaction.order.create({
              data: {
                currency: restaurant.currency,
                restaurantId: access.restaurant.id,
                idempotencyKey: parsed.data.idempotencyKey,
                idempotencyPayloadHash: offlineFingerprint,
                tableId: table?.id ?? null,
                status: "NEW",
                orderNumber: (lastOrder?.orderNumber ?? 0) + 1,
                customerName: parsed.data.customerName || null,
                customerPhone: parsed.data.customerPhone || null,
                customerAccountId: customer?.id ?? null,
                discountInCents,
                note: parsed.data.note || null,
                fulfillmentType: parsed.data.fulfillmentType,
                deliveryAddress: parsed.data.fulfillmentType === "DELIVERY" ? parsed.data.deliveryAddress : null,
                deliveryFeeInCents: delivery.fee,
                deliveryZoneSnapshot: delivery.snapshot,
                deliveryStatus: parsed.data.fulfillmentType === "DELIVERY" ? "WAITING" : null,
                subtotalInCents,
                taxInCents: 0,
                serviceInCents: delivery.fee,
                totalInCents,
                items: {
                  create: orderItems,
                },
              },
              select: {
                id: true,
                orderNumber: true,
                restaurantId: true,
                tableId: true,
                status: true,
                updatedAt: true,
              },
            });

            await reserveOrderInventory(transaction, access.restaurant.id, order.id);
            await attachCustomerReward(transaction, access.restaurant.id, parsed.data.customerRewardId, order.id);
            const payment = totalInCents === 0 ? await settleZeroLoyaltyOrder(transaction, { restaurantId: access.restaurant.id, orderId: order.id, currency: restaurant.currency, source: "POS", method: parsed.data.paymentMethod, actorUserId: access.user.id }) : await transaction.payment.create({
              data: {
                restaurantId: access.restaurant.id,
                orderId: order.id,
                providerPaymentId: `pos:${order.id}`,
                provider: parsed.data.paymentMethod === "UNPAID" ? "MANUAL" : parsed.data.paymentMethod,
                status: parsed.data.paymentMethod === "UNPAID" ? "PENDING" : "SUCCEEDED",
                paidAt: parsed.data.paymentMethod === "UNPAID" ? null : new Date(),
                amountInCents: totalInCents,
                currency: restaurant.currency,
              },
            });

            await transaction.auditLog.create({
              data: {
                action: totalInCents === 0 ? "pos.loyalty_redeemed" : parsed.data.paymentMethod === "UNPAID" ? "pos.payment_pending" : "pos.payment_recorded",
                actorUserId: access.user.id,
                entityType: "Payment",
                entityId: payment.id,
                restaurantId: access.restaurant.id,
                metadata: { orderId: order.id, method: parsed.data.paymentMethod, ...(offlineCash ? { offlineCash } : {}) },
              },
            });

            return { created: true, ...order, status: "NEW" as const, paymentMethod: parsed.data.paymentMethod, paymentRequired: totalInCents > 0 };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        break;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
          if (error.code === "P2002") {
            const existing = await findExistingOrder();
            if (existing) {
              assertOfflineReplay(existing.idempotencyPayloadHash);
              createdOrder = {
                created: false,
                ...existing,
                status: "NEW",
                paymentMethod: recordedPosMethod(existing.payments[0]),
                paymentRequired: existing.totalInCents > 0,
              };
              break;
            }
          }

          if (attempt < 3 && (error.code === "P2002" || error.code === "P2034")) {
            continue;
          }
        }
        throw error;
      }
    }

    if (!createdOrder) {
      throw new Error("POS_ORDER_CREATE_FAILED");
    }

    if (createdOrder.created) {
      revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/overview`);
      revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/orders`);
      revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/pos`);
      revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/analytics`);
      revalidatePath(`/kitchen/${parsed.data.restaurantSlug}`);

      try {
        await publishScopedRealtimeEvent({
          entity: "order",
          type: "order.created",
          restaurantId: createdOrder.restaurantId,
          entityId: createdOrder.id,
          payload: {
            orderId: createdOrder.id,
            tableId: createdOrder.tableId,
            status: createdOrder.status,
          },
          timestamp: createdOrder.updatedAt,
        });
      } catch (error) {
        console.error("[pos-order:realtime]", error);
      }

      scheduleNotification({
        entityId: createdOrder.id,
        restaurantId: createdOrder.restaurantId,
        type: "ORDER_CREATED",
      });
    }

    return {
      success: true,
      message: `سفارش شماره ${createdOrder.orderNumber} با موفقیت ثبت شد.`,
      data: {
        orderId: createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        paymentMethod: createdOrder.paymentMethod,
        paymentRequired: createdOrder.paymentRequired,
      },
    };
  } catch (error) {
    if (error instanceof AppError && (error.code.startsWith("ORD_") || error.code === "SYS_403")) return { success: false, message: error.message, errorCode: error.code };
    if (error instanceof AppError && error.code.startsWith("CUS_")) return { success: false, message: error.message, errorCode: error.code };
    if (error instanceof AppError && error.code === "SUB_403") {
      return {
        success: false,
        message: "این قابلیت در پلن فعلی شما فعال نیست.",
        errorCode: "PLAN_FEATURE_DISABLED",
      };
    }

    if (error instanceof Error) {
      const knownMessages: Record<string, string> = {
        POS_TABLE_INVALID: "میز انتخاب‌شده معتبر یا فعال نیست.",
        POS_ITEM_UNAVAILABLE: "یک یا چند آیتم سفارش دیگر در دسترس نیست.",
        POS_TOTAL_INVALID: "محاسبه مبلغ سفارش انجام نشد.",
        POS_TAKEAWAY_DISABLED: "بیرون‌بر برای این رستوران فعال نیست.",
        POS_DELIVERY_DISABLED: "ارسال برای این رستوران فعال نیست.",
        POS_DELIVERY_DETAILS_REQUIRED: "برای ارسال، شمارهٔ موبایل و نشانی معتبر لازم است.",
      };
      const message = knownMessages[error.message];
      if (message) {
        return { success: false, message, errorCode: "ORDER_REJECTED" };
      }
    }

    console.error("[create-pos-order]", error);
    return {
      success: false,
      message: "ثبت سفارش انجام نشد. دوباره تلاش کنید.",
      errorCode: "UNEXPECTED_ERROR",
    };
  }
}

export async function lookupPosCustomer(slug: string, phoneInput: string, verificationToken = ""): Promise<ActionResult<CustomerAccountData>> {
  const access = await requireKitchenAccess(slug);
  try {
    await assertStaffPermission(access, "discounts");
    if (access.role === "KITCHEN_STAFF") throw customerError("شما مجوز مشاهدهٔ حساب مشتری ندارید.", 403);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    const restaurant = await prisma.restaurant.findFirst({ where: { id: access.restaurant.id, customerAccountEnabled: true }, select: { id: true, currency: true, loyaltySettings: true } });
    if (!restaurant) throw customerError("باشگاه مشتریان رستوران فعال نیست.");
    const customer = await verifiedPosCustomer({ restaurantId: restaurant.id, actorUserId: access.user.id, phone: phoneInput, token: verificationToken });
    return { success: true, message: "موبایل مشتری تأیید شد.", data: await getCustomerClubData(restaurant, customer) };
  } catch (error) { return { success: false, message: error instanceof AppError ? error.message : "دریافت حساب مشتری انجام نشد." }; }
}

export async function claimPosCustomerOffer(slug: string, phone: string, verificationToken: string, code: string): Promise<ActionResult<CustomerAccountData>> {
  const access = await requireKitchenAccess(slug);
  try {
    await assertStaffPermission(access, "discounts");
    if (access.role === "KITCHEN_STAFF") throw customerError("شما مجوز دریافت پاداش مشتری ندارید.", 403);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    if (!z.string().trim().min(1).max(40).safeParse(code).success) throw customerError("کد تخفیف معتبر وارد کنید.");
    const restaurant = await prisma.restaurant.findFirst({ where: { id: access.restaurant.id, status: "ACTIVE", customerAccountEnabled: true }, select: { id: true, currency: true, loyaltySettings: true } });
    if (!restaurant) throw customerError("باشگاه مشتریان رستوران فعال نیست.");
    const customer = await verifiedPosCustomer({ restaurantId: restaurant.id, actorUserId: access.user.id, phone, token: verificationToken });
    await claimCustomerReward(restaurant, customer, "COUPON", code.trim());
    return { success: true, message: "پیشنهاد به حساب اضافه شد؛ آن را از فهرست پاداش انتخاب کنید.", data: await getCustomerClubData(restaurant, customer) };
  } catch (error) { return { success: false, message: error instanceof AppError ? error.message : "دریافت پیشنهاد انجام نشد." }; }
}

export async function requestPosCustomerOtp(slug: string, phone: string): Promise<ActionResult<{ challengeId: string; retryAfterSeconds: number }>> {
  const access = await requireKitchenAccess(slug);
  try {
    await assertStaffPermission(access, "discounts");
    if (access.role === "KITCHEN_STAFF") throw customerError("شما مجوز تأیید موبایل مشتری ندارید.", 403);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    const data = await requestCustomerOtp(slug, phone, `pos:${access.user.id}`);
    return { success: true, message: "کد تأیید برای مشتری ارسال شد.", data };
  } catch (error) { return { success: false, message: error instanceof AppError ? error.message : "ارسال کد انجام نشد." }; }
}

export async function verifyPosCustomerOtp(slug: string, challengeId: string, code: string): Promise<ActionResult<{ token: string; expiresAt: string }>> {
  const access = await requireKitchenAccess(slug);
  try {
    await assertStaffPermission(access, "discounts");
    if (access.role === "KITCHEN_STAFF") throw customerError("شما مجوز تأیید موبایل مشتری ندارید.", 403);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    if (!/^c[a-f0-9]{32}$/.test(challengeId) || !/^\d{6}$/.test(code)) throw customerError("کد ۶ رقمی معتبر وارد کنید.");
    const grant = await consumeCustomerOtp(slug, challengeId, code, { purpose: "POS", actorUserId: access.user.id });
    return { success: true, message: "شمارهٔ مشتری تأیید شد.", data: { token: grant.token, expiresAt: grant.expiresAt.toISOString() } };
  } catch (error) { return { success: false, message: error instanceof AppError ? error.message : "تأیید کد انجام نشد." }; }
}

export async function registerPosCustomer(slug: string, phoneInput: string, nameInput: string): Promise<ActionResult> {
  const access = await requireKitchenAccess(slug);
  try {
    await assertStaffPermission(access, "pos");
    if (access.role === "KITCHEN_STAFF") throw customerError("شما مجوز ثبت مشتری ندارید.", 403);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    const phone = normalizeCustomerPhone(phoneInput);
    const name = nameInput.trim();
    if (!phone || name.length < 2 || name.length > 80) throw customerError("نام و شمارهٔ موبایل معتبر وارد کنید.");
    await prisma.$transaction(async (tx) => {
      if (!await tx.restaurant.findFirst({ where: { id: access.restaurant.id, customerAccountEnabled: true, status: "ACTIVE" }, select: { id: true } })) throw customerError("باشگاه مشتریان رستوران فعال نیست.");
      const result = await tx.customerAccount.createMany({ data: [{ restaurantId: access.restaurant.id, phone, name, marketingConsent: false, phoneVerifiedAt: null }], skipDuplicates: true });
      if (result.count) await tx.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "customer.pos_registered", entityType: "Restaurant", entityId: access.restaurant.id, metadata: { source: "POS", phoneVerified: false, marketingConsent: false } } });
    });
    revalidatePath(`/dashboard/${slug}/customers`);
    return { success: true, message: "شماره در باشگاه ثبت است؛ مشاهدهٔ پرونده و پاداش همچنان نیاز به تأیید پیامکی دارد." };
  } catch (error) { return { success: false, message: error instanceof AppError ? error.message : "ثبت مشتری انجام نشد." }; }
}

type SettlePosPaymentData = { orderNumber: number; paymentMethod: "CASH" | "CARD" };

export async function settlePosPayment(
  formData: FormData,
): Promise<ActionResult<SettlePosPaymentData>> {
  const parsed = z.object({
    restaurantSlug: z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
    orderId: z.string().cuid(),
    paymentMethod: z.enum(["CASH", "CARD"]),
  }).safeParse({
    restaurantSlug: readText(formData, "restaurantSlug"),
    orderId: readText(formData, "orderId"),
    paymentMethod: readText(formData, "paymentMethod"),
  });

  if (!parsed.success) {
    return { success: false, message: "اطلاعات تسویه معتبر نیست.", errorCode: "INVALID_INPUT" };
  }

  const access = await requireKitchenAccess(parsed.data.restaurantSlug);
  if (access.role === "KITCHEN_STAFF") {
    return { success: false, message: "شما مجوز ثبت تسویه ندارید.", errorCode: "FORBIDDEN" };
  }
  try {
    await assertStaffPermission(access, "payments");
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    const result = await prisma.$transaction(async (transaction) => {
      await assertStaffPermission(access, "payments", transaction);
      await transaction.$queryRaw`SELECT id FROM orders WHERE id=${parsed.data.orderId} AND "restaurantId"=${access.restaurant.id} FOR UPDATE`;
      if(await transaction.deviceJob.findUnique({where:{pendingOrderId:parsed.data.orderId},select:{id:true}}))throw new Error("POS_TERMINAL_PENDING");
      const order = await transaction.order.findFirst({
        where: { id: parsed.data.orderId, restaurantId: access.restaurant.id },
        select: {
          orderNumber: true,
          status: true,
          currency: true,
          billParts: { select: { id: true }, take: 1 },
          payments: {
            where: { restaurantId: access.restaurant.id, status: { in: ["PENDING", "SUCCEEDED", "REFUNDED"] } },
            select: { status: true, currency: true },
          },
        },
      });
      const payment = await transaction.payment.findFirst({
        where: {
          orderId: parsed.data.orderId,
          restaurantId: access.restaurant.id,
          providerPaymentId: `pos:${parsed.data.orderId}`,
        },
        select: { id: true, provider: true, status: true, currency: true },
      });

      if (!order || !payment) throw new Error("POS_PAYMENT_NOT_FOUND");
      if (order.billParts.length) throw new Error("POS_PAYMENT_NOT_PENDING");
      if (payment.currency !== order.currency || orderCurrencyNeedsReview(order)) throw new Error("POS_PAYMENT_CURRENCY_UNVERIFIED");
      if (payment.status === "SUCCEEDED" && (payment.provider === "CASH" || payment.provider === "CARD")) {
        return { orderNumber: order.orderNumber, paymentMethod: payment.provider, changed: false };
      }
      if (order.status === "CANCELLED" || order.status === "REJECTED") {
        throw new Error("POS_ORDER_CLOSED");
      }
      if (order.payments.some(receipt => receipt.status === "SUCCEEDED" || receipt.status === "REFUNDED") || payment.status !== "PENDING" || payment.provider !== "MANUAL") {
        throw new Error("POS_PAYMENT_NOT_PENDING");
      }

      const updated = await transaction.payment.updateMany({
        where: {
          id: payment.id,
          orderId: parsed.data.orderId,
          restaurantId: access.restaurant.id,
          provider: "MANUAL",
          status: "PENDING",
          providerPaymentId: `pos:${parsed.data.orderId}`,
        },
        data: {
          provider: parsed.data.paymentMethod,
          status: "SUCCEEDED",
          paidAt: new Date(),
        },
      });
      if (updated.count !== 1) throw new Error("POS_PAYMENT_NOT_PENDING");

      await transaction.auditLog.create({
        data: {
          action: "pos.payment_settled",
          actorUserId: access.user.id,
          entityType: "Payment",
          entityId: payment.id,
          restaurantId: access.restaurant.id,
          metadata: { orderId: parsed.data.orderId, method: parsed.data.paymentMethod },
        },
      });
      return { orderNumber: order.orderNumber, paymentMethod: parsed.data.paymentMethod, changed: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.changed) {
      revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/overview`);
      revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/pos`);
      revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/orders`);
      revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/analytics`);
    }
    return {
      success: true,
      message: result.changed ? "تسویه سفارش ثبت شد." : "این سفارش قبلاً تسویه شده است.",
      data: { orderNumber: result.orderNumber, paymentMethod: result.paymentMethod },
    };
  } catch (error) {
    if (error instanceof AppError && error.code === "SUB_403") {
      return { success: false, message: "این قابلیت در پلن فعلی شما فعال نیست.", errorCode: "PLAN_FEATURE_DISABLED" };
    }
    if (error instanceof Error) {
      const messages: Record<string, string> = {
        POS_TERMINAL_PENDING: "ابتدا نتیجهٔ کارت‌خوان را در تجهیزات صندوق تطبیق دهید.",
        POS_PAYMENT_NOT_FOUND: "پرداخت POS برای این سفارش پیدا نشد.",
        POS_ORDER_CLOSED: "سفارش لغو یا رد شده قابل تسویه نیست.",
        POS_PAYMENT_NOT_PENDING: "این سفارش دیگر در انتظار پرداخت نیست.",
        POS_PAYMENT_CURRENCY_UNVERIFIED: "واحد پول صورتحساب نیازمند بررسی است.",
      };
      if (messages[error.message]) {
        return { success: false, message: messages[error.message], errorCode: "PAYMENT_REJECTED" };
      }
    }
    console.error("[settle-pos-payment]", error);
    return { success: false, message: "ثبت تسویه انجام نشد. دوباره تلاش کنید.", errorCode: "UNEXPECTED_ERROR" };
  }
}
