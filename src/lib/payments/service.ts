import { effectiveEnd, planEntitlementWhere } from "@/lib/subscriptions";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { BillingInterval, Prisma, type OrderPaymentReviewReason, type OrderStatus, type WalletPurchaseKind } from "@prisma/client";
import { confirmWalletPurchase } from "@/lib/customer-wallet";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import { paymentGatewayCallbackUrl, paymentResultAccessToken, verifyPaymentResultAccess } from "@/lib/payments/payment-links";
import { toZarinpalAmount } from "@/lib/payments/money";
import { PaymentProviderError } from "@/lib/payments/provider";
import {
  resolvePaymentProviderForRestaurant,
  resolvePaymentRuntimeForRestaurant,
} from "@/lib/payments/provider-registry";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { publishScopedRealtimeEvent } from "@/lib/realtime";
import { scheduleNotification } from "@/lib/sms/notification-service";
import { scopedPaymentWhere } from "@/lib/tenant-scope";
import { onlineOrderWindowEnded, releaseOnlineOrderHold, withPaymentTransaction } from "@/lib/payments/order-hold";
import { assignRefundFollowup } from "@/lib/order-cancellation";
import { tableSessionTimeoutDate } from "@/lib/table-sessions";

export type PaymentFlow = "order" | "subscription" | "reservation" | "wallet";
export { paymentResultAccessToken, verifyPaymentResultAccess } from "@/lib/payments/payment-links";

export type PaymentStartResult = {
  authority: string;
  paymentId: string;
  paymentUrl: string;
};

const SUBSCRIPTION_PAYMENT_INTENT_TTL_MS = 30 * 60 * 1000;

type ExistingPendingPayment = {
  id: string;
  providerPaymentId: string | null;
};

type OrderPaymentInput = { orderId: string; restaurantSlug: string; tableSessionId?: string } | { paymentId: string; accessToken: string };

export const orderPaymentContextSelect = {
  id: true, orderNumber: true, restaurantId: true, totalInCents: true, currency: true, status: true, fulfillmentType: true,
  onlinePaymentExpiresAt: true, onlinePaymentExpiredAt: true, tableId: true, tableSessionId: true,
  table: { select: { id: true, restaurantId: true, name: true, publicToken: true, status: true } },
  tableSession: { select: { restaurantId: true, tableId: true, status: true, lastActivityAt: true } },
  restaurant: { select: { name: true, orderMode: true, orderingMode: true, paymentMode: true, slug: true, status: true } },
} satisfies Prisma.OrderSelect;

type OrderPaymentContext = Prisma.OrderGetPayload<{ select: typeof orderPaymentContextSelect }>;
type RetryOrderPayment = {
  restaurantId: string; subscriptionId: string | null; provider: string; status: string;
  providerPaymentId?: string | null;
  amountInCents: number; currency: string; order: OrderPaymentContext | null;
};

export function canRetryOrderPayment(payment: RetryOrderPayment, now = new Date()) {
  const order = payment.order;
  const resumable = payment.status === "PENDING" && isAuthorityReady(payment.providerPaymentId ?? null);
  if (!order || payment.subscriptionId || payment.provider !== "ZARINPAL" || (!resumable && !["CANCELED", "FAILED"].includes(payment.status)) ||
    payment.restaurantId !== order.restaurantId || order.restaurant.status !== "ACTIVE" || order.restaurant.orderingMode !== "ORDER_ACTIVE" ||
    order.restaurant.paymentMode === "CASH_ONLY" || ["DRAFT", "CANCELLED", "REJECTED"].includes(order.status) || onlineOrderWindowEnded(order, now) ||
    order.totalInCents <= 0 || order.totalInCents !== payment.amountInCents || order.currency !== payment.currency) return false;

  if (!order.tableId) return !order.tableSessionId && (order.fulfillmentType !== "DINE_IN" || order.restaurant.orderMode !== "TABLE");
  if (order.table?.restaurantId !== order.restaurantId || order.table.status !== "ACTIVE") return false;
  return !order.tableSessionId || (order.tableSession?.restaurantId === order.restaurantId && order.tableSession.tableId === order.tableId &&
    order.tableSession.status === "ACTIVE" && order.tableSession.lastActivityAt >= tableSessionTimeoutDate(now));
}

function appOrigin() {
  const value =
    process.env.APP_URL?.trim() ||
    process.env.AUTH_URL?.trim() ||
    "http://127.0.0.1:3101";
  return value.replace(/\/+$/, "");
}

export function paymentResultUrl(paymentId: string, returnExpiry: number) {
  const access = paymentResultAccessToken(paymentId, new Date(), returnExpiry);
  return `${appOrigin()}/payments/result?${new URLSearchParams({ paymentId, access })}`;
}

function isAuthorityReady(value: string | null) {
  return Boolean(value && !value.startsWith("init:"));
}

export function canReconcileClosedOrderPayment(payment: {
  provider: string; providerPaymentId: string | null; status: string;
  order: { status: OrderStatus; onlinePaymentExpiresAt: Date | null } | null;
}) {
  if (payment.provider !== "ZARINPAL" || !isAuthorityReady(payment.providerPaymentId) || !payment.order) return false;
  if (payment.status === "EXPIRED") return payment.order.onlinePaymentExpiresAt !== null;
  return (payment.status === "CANCELED" || payment.status === "FAILED") &&
    (payment.order.status === "CANCELLED" || payment.order.status === "REJECTED");
}

function existingPaymentResult(
  payment: ExistingPendingPayment,
): Omit<PaymentStartResult, "paymentUrl"> | null {
  if (!isAuthorityReady(payment.providerPaymentId)) return null;
  const authority = payment.providerPaymentId!;
  return {
    authority,
    paymentId: payment.id,
  };
}

async function failInitialization(
  paymentId: string,
  restaurantId: string,
  temporaryAuthority: string,
  error: unknown,
) {
  const failureReason =
    error instanceof PaymentProviderError
      ? `${error.code}: ${error.message}`
      : "Payment provider initialization failed.";

  await prisma.payment.updateMany({
    where: scopedPaymentWhere(restaurantId, {
      id: paymentId,
      provider: "ZARINPAL",
      providerPaymentId: temporaryAuthority,
      status: "PENDING",
    }),
    data: {
      failureReason,
      providerPaymentId: null,
      status: "FAILED",
    },
  });
}

async function attachAuthority(
  paymentId: string,
  restaurantId: string,
  temporaryAuthority: string,
  authority: string,
) {
  const updated = await prisma.payment.updateMany({
    where: scopedPaymentWhere(restaurantId, {
      id: paymentId,
      provider: "ZARINPAL",
      providerPaymentId: temporaryAuthority,
      status: "PENDING",
    }),
    data: {
      failureReason: null,
      providerPaymentId: authority,
    },
  });

  if (updated.count !== 1) {
    throw new PaymentProviderError(
      "Payment initialization is no longer active.",
      "PAYMENT_INITIALIZATION_STALE",
    );
  }
}

export async function startReservationPayment(restaurantId: string, reservationId: string) {
  const platform = await prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { enablePayments: true, maintenanceMode: true } });
  if (platform?.maintenanceMode || platform?.enablePayments === false) throw new PaymentProviderError("پرداخت بیعانه در دسترس نیست.", "PAYMENT_UNAVAILABLE");
  await assertRestaurantPlanFeature(prisma, restaurantId, "payments");
  const configuration = await resolvePaymentRuntimeForRestaurant(restaurantId);
  if (!configuration.merchantId) throw new PaymentProviderError("درگاه رستوران فعال نیست.", "PAYMENT_UNAVAILABLE");
  const intent = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id=${reservationId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
    const reservation = await tx.reservation.findFirst({ where: { id: reservationId, restaurantId, restaurant: { status: "ACTIVE" }, status: "HELD", holdUntil: { gt: new Date() }, deposit: { gt: 0 } }, include: { payment: true } });
    if (!reservation) throw new PaymentProviderError("مهلت پرداخت این رزرو تمام شده است.", "RESERVATION_HOLD_EXPIRED");
    const existing = reservation.payment;
    if (existing?.status === "PENDING" && isAuthorityReady(existing.providerPaymentId)) return { reservation, payment: existing, existingAuthority: existing.providerPaymentId };
    if (existing && (existing.status !== "FAILED" || existing.providerPaymentId)) throw new PaymentProviderError("پرداخت رزرو در حال بررسی است.", "PAYMENT_INITIALIZATION_IN_PROGRESS");
    const temporaryAuthority = `init:${randomUUID()}`;
    const payment = await tx.payment.upsert({ where: { reservationId }, create: {
      reservationId, restaurantId, amountInCents: reservation.deposit, currency: reservation.currency, provider: "ZARINPAL",
      gatewayReturnProofRequired: true, providerPaymentId: temporaryAuthority,
    }, update: { status: "PENDING", providerPaymentId: temporaryAuthority, failureReason: null } });
    return { reservation, payment, temporaryAuthority };
  });
  if (intent.existingAuthority) return `${configuration.gatewayBaseUrl}/${encodeURIComponent(intent.existingAuthority)}`;
  const authority = intent.temporaryAuthority!;
  try {
    const created = await configuration.provider.createPayment({
      amount: toZarinpalAmount(intent.reservation.deposit, intent.reservation.currency),
      callbackUrl: paymentGatewayCallbackUrl(configuration.callbackUrl, intent.payment.id), description: "بیعانهٔ رزرو میز",
      metadata: { order_id: reservationId, payment_id: intent.payment.id },
    });
    await attachAuthority(intent.payment.id, restaurantId, authority, created.authority);
    return created.paymentUrl;
  } catch (error) {
    await failInitialization(intent.payment.id, restaurantId, authority, error);
    throw error;
  }
}

export async function startWalletPurchase(input: { id: string; restaurantId: string; customerId: string; currency: string; amount: number; kind: WalletPurchaseKind }) {
  const platform = await prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { enablePayments: true, maintenanceMode: true } });
  if (platform?.maintenanceMode || platform?.enablePayments === false) throw new PaymentProviderError("پرداخت کیف پول در دسترس نیست.", "PAYMENT_UNAVAILABLE");
  await assertRestaurantPlanFeature(prisma, input.restaurantId, "payments");
  const configuration = await resolvePaymentRuntimeForRestaurant(input.restaurantId);
  if (!configuration.merchantId) throw new PaymentProviderError("درگاه مجموعه فعال نیست.", "PAYMENT_UNAVAILABLE");
  const intent = await prisma.$transaction(async tx => {
    const { restaurantId, customerId, id, kind, amount, currency } = input;
    const customer = await tx.customerAccount.findFirst({ where: { id: customerId, restaurantId, isActive: true,
      restaurant: { status: "ACTIVE", customerAccountEnabled: true, walletPurchasesEnabled: true, currency },
    }, select: { id: true } });
    if (!customer) throw new PaymentProviderError("حساب کیف پول در دسترس نیست.", "PAYMENT_UNAVAILABLE");
    await tx.walletPurchase.createMany({ data: input, skipDuplicates: true });
    await tx.$queryRaw`SELECT id FROM "WalletPurchase" WHERE id=CAST(${id} AS uuid) AND "restaurantId"=${restaurantId} FOR UPDATE`;
    const purchase = await tx.walletPurchase.findFirst({ where: { id, restaurantId, customerId, kind, amount, currency }, include: { payment: true } });
    if (!purchase || purchase.paidAt) throw new PaymentProviderError("این خرید قبلاً ثبت شده است.", "PAYMENT_UNAVAILABLE");
    const previous = purchase.payment;
    if (previous?.status === "PENDING" && isAuthorityReady(previous.providerPaymentId)) return { payment: previous, authority: previous.providerPaymentId };
    if (previous && (previous.status !== "FAILED" || previous.providerPaymentId)) throw new PaymentProviderError("این پرداخت نیازمند بررسی است.", "PAYMENT_INITIALIZATION_IN_PROGRESS");
    const authority = `init:${randomUUID()}`;
    const payment = await tx.payment.upsert({ where: { walletPurchaseId: id }, create: {
      restaurantId, walletPurchaseId: id, amountInCents: amount, currency, provider: "ZARINPAL", gatewayReturnProofRequired: true, providerPaymentId: authority,
    }, update: { status: "PENDING", failureReason: null, providerPaymentId: authority } });
    return { payment, temporary: authority };
  });
  if (intent.authority) return `${configuration.gatewayBaseUrl}/${encodeURIComponent(intent.authority)}`;
  const temporary = intent.temporary!;
  try {
    const created = await configuration.provider.createPayment({
      amount: toZarinpalAmount(input.amount, input.currency), callbackUrl: paymentGatewayCallbackUrl(configuration.callbackUrl, intent.payment.id),
      description: input.kind === "GIFT" ? "خرید کارت هدیه" : "شارژ کیف پول",
      metadata: { order_id: input.id, payment_id: intent.payment.id },
    });
    await attachAuthority(intent.payment.id, input.restaurantId, temporary, created.authority);
    return created.paymentUrl;
  } catch (error) {
    await failInitialization(intent.payment.id, input.restaurantId, temporary, error);
    throw error;
  }
}

export async function startOrderPayment(input: OrderPaymentInput): Promise<PaymentStartResult> {
  if ("paymentId" in input && !verifyPaymentResultAccess(input.paymentId, input.accessToken)) {
    throw new PaymentProviderError("لینک پرداخت این سفارش معتبر نیست.", "PAYMENT_RETRY_NOT_ALLOWED");
  }
  const intent = await withPaymentTransaction(
    async (transaction) => {
      const platformSettings = await transaction.platformSetting.findUnique({
        where: { key: "platform" }, select: { enablePayments: true, maintenanceMode: true },
      });
      const retrySource = "paymentId" in input ? await transaction.payment.findUnique({
        where: { id: input.paymentId }, select: {
          restaurantId: true, subscriptionId: true, provider: true, providerPaymentId: true, status: true, amountInCents: true, currency: true,
          order: { select: orderPaymentContextSelect },
        },
      }) : null;
      const order = "orderId" in input ? await transaction.order.findFirst({
        where: {
          id: input.orderId,
          restaurant: { slug: input.restaurantSlug, status: "ACTIVE" },
          ...(input.tableSessionId ? {
            tableSessionId: input.tableSessionId,
            tableSession: { id: input.tableSessionId, status: "ACTIVE" },
          } : { tableSessionId: null }),
        },
        select: orderPaymentContextSelect,
      }) : retrySource?.order;

      if (
        !order ||
        (retrySource && retrySource.restaurantId !== order.restaurantId) ||
        platformSettings?.maintenanceMode ||
        platformSettings?.enablePayments === false ||
        order.restaurant.orderingMode !== "ORDER_ACTIVE" ||
        ((order.status === "CANCELLED" || order.status === "REJECTED") && !order.onlinePaymentExpiredAt)
      ) {
        throw new PaymentProviderError(
          "Online payment is not available for this order.",
          "ORDER_PAYMENT_UNAVAILABLE",
        );
      }

      await assertRestaurantPlanFeature(transaction, order.restaurantId, "payments");

      if (order.restaurant.paymentMode === "CASH_ONLY") {
        throw new PaymentProviderError(
          "Online payment is not available for this order.",
          "ORDER_PAYMENT_UNAVAILABLE",
        );
      }

      const currency = order.currency;
      if (!currency) throw new PaymentProviderError("واحد پول این سفارش نیازمند بررسی صندوق است.", "ORDER_PAYMENT_CURRENCY_UNVERIFIED");
      toZarinpalAmount(order.totalInCents, currency);

      const paid = await transaction.payment.findFirst({
        where: {
          orderId: order.id,
          restaurantId: order.restaurantId,
          status: { in: ["SUCCEEDED", "REFUNDED"] },
        },
        select: { id: true },
      });
      if (paid) {
        throw new PaymentProviderError(
          "This order has already been paid.",
          "ORDER_ALREADY_PAID",
        );
      }

      if (onlineOrderWindowEnded(order)) {
        throw new PaymentProviderError("مهلت پرداخت سفارش به پایان رسیده است. وضعیت را در صفحهٔ پیگیری سفارش ببینید.", "ORDER_PAYMENT_EXPIRED");
      }
      if ("paymentId" in input && (!retrySource || !canRetryOrderPayment(retrySource))) {
        throw new PaymentProviderError("پرداخت این سفارش قابل تکرار نیست. وضعیت مبلغ و میز را در پیگیری سفارش بررسی کنید.", "PAYMENT_RETRY_NOT_ALLOWED");
      }

      const cashPayment = await transaction.payment.findFirst({
        where: {
          orderId: order.id,
          provider: "CASH",
          restaurantId: order.restaurantId,
        },
        select: { id: true },
      });
      if (cashPayment) {
        throw new PaymentProviderError(
          "This order was created with cash payment.",
          "ORDER_PAYMENT_METHOD_CASH",
        );
      }

      const existing = await transaction.payment.findFirst({
        where: {
          orderId: order.id,
          provider: "ZARINPAL",
          restaurantId: order.restaurantId,
          status: "PENDING",
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, providerPaymentId: true, amountInCents: true, currency: true },
      });
      if (existing && (existing.amountInCents !== order.totalInCents || existing.currency !== currency)) {
        throw new PaymentProviderError("مبلغ یا واحد پول پرداخت با سفارش یکسان نیست. وضعیت را با صندوق بررسی کنید.", "ORDER_PAYMENT_UNAVAILABLE");
      }
      const existingResult = existingPaymentResult(existing ?? {
        id: "",
        providerPaymentId: null,
      });
      if (existingResult) return { existingResult, order, currency, payment: null };
      if (existing?.providerPaymentId?.startsWith("init:")) {
        throw new PaymentProviderError(
          "درگاه در حال آماده‌شدن است. پس از چند لحظه دوباره تلاش کنید.",
          "PAYMENT_INITIALIZATION_IN_PROGRESS",
        );
      }

      const temporaryAuthority = `init:order:${order.id}`;
      const payment = await transaction.payment.create({
        data: {
          amountInCents: order.totalInCents,
          currency,
          orderId: order.id,
          provider: "ZARINPAL",
          providerPaymentId: temporaryAuthority,
          gatewayReturnProofRequired: true,
          restaurantId: order.restaurantId,
          status: "PENDING",
        },
        select: { id: true },
      }).catch(error => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw new PaymentProviderError("درگاه در حال آماده‌شدن است. پس از چند لحظه دوباره تلاش کنید.", "PAYMENT_INITIALIZATION_IN_PROGRESS");
        }
        throw error;
      });

      return {
        existingResult: null,
        order,
        currency,
        payment: { id: payment.id, temporaryAuthority },
      };
    },
  );

  if (intent.existingResult) {
    const configuration = await resolvePaymentRuntimeForRestaurant(intent.order.restaurantId);
    if (onlineOrderWindowEnded(intent.order)) throw new PaymentProviderError("مهلت پرداخت سفارش به پایان رسیده است.", "ORDER_PAYMENT_EXPIRED");
    return {
      ...intent.existingResult,
      paymentUrl: `${configuration.gatewayBaseUrl}/${encodeURIComponent(intent.existingResult.authority)}`,
    };
  }
  if (!intent.payment) {
    throw new PaymentProviderError(
      "Payment initialization failed.",
      "PAYMENT_INITIALIZATION_FAILED",
    );
  }

  try {
    const configuration = await resolvePaymentRuntimeForRestaurant(intent.order.restaurantId);
    const providerAmount = toZarinpalAmount(
      intent.order.totalInCents,
      intent.currency,
    );
    const created = await configuration.provider.createPayment({
      amount: providerAmount,
      callbackUrl: paymentGatewayCallbackUrl(configuration.callbackUrl, intent.payment.id),
      description: `سفارش #${intent.order.orderNumber} - ${intent.order.restaurant.name}`,
      metadata: {
        order_id: intent.order.id,
        payment_id: intent.payment.id,
        restaurant_slug: intent.order.restaurant.slug,
      },
    });
    await attachAuthority(
      intent.payment.id,
      intent.order.restaurantId,
      intent.payment.temporaryAuthority,
      created.authority,
    );
    if (onlineOrderWindowEnded(intent.order)) throw new PaymentProviderError("مهلت پرداخت سفارش به پایان رسیده است.", "ORDER_PAYMENT_EXPIRED");
    return {
      ...created,
      paymentId: intent.payment.id,
    };
  } catch (error) {
    await failInitialization(
      intent.payment.id,
      intent.order.restaurantId,
      intent.payment.temporaryAuthority,
      error,
    );
    throw error;
  }
}

export async function startSubscriptionPayment(input: {
  planId: string;
  restaurantId: string;
}): Promise<PaymentStartResult> {
  const intent = await prisma.$transaction(
    async (transaction) => {
      const [platformSettings, restaurant, plan] = await Promise.all([
        transaction.platformSetting.findUnique({
          where: { key: "platform" },
          select: {
            enablePayments: true,
            enableSubscriptions: true,
            maintenanceMode: true,
          },
        }),
        transaction.restaurant.findFirst({
          where: { id: input.restaurantId, status: "ACTIVE" },
          select: { id: true, name: true, slug: true },
        }),
        transaction.subscriptionPlan.findFirst({
          where: { id: input.planId, isActive: true },
          select: {
            currency: true,
            id: true,
            interval: true,
            name: true,
            priceInCents: true,
          },
        }),
      ]);

      if (
        !restaurant ||
        !plan ||
        platformSettings?.maintenanceMode ||
        platformSettings?.enablePayments === false ||
        platformSettings?.enableSubscriptions === false
      ) {
        throw new PaymentProviderError(
          "Subscription payment is not available.",
          "SUBSCRIPTION_PAYMENT_UNAVAILABLE",
        );
      }

      if (plan.priceInCents === 0) throw new PaymentProviderError("Use free activation.", "FREE_PLAN");
      toZarinpalAmount(plan.priceInCents, plan.currency);

      let existing = await transaction.payment.findFirst({
        where: {
          provider: "ZARINPAL",
          restaurantId: restaurant.id,
          status: "PENDING",
          subscriptionId: { not: null },
        },
        orderBy: { createdAt: "desc" },
        select: {
          createdAt: true,
          id: true,
          providerPaymentId: true,
          subscription: { select: { planId: true } },
        },
      });
      if (
        existing &&
        existing.createdAt.getTime() <
          Date.now() - SUBSCRIPTION_PAYMENT_INTENT_TTL_MS
      ) {
        await transaction.payment.update({
          where: { id: existing.id },
          data: {
            failureReason: "Subscription payment intent expired.",
            providerPaymentId: null,
            status: "FAILED",
          },
        });
        existing = null;
      }
      if (existing && existing.subscription?.planId !== plan.id) {
        throw new PaymentProviderError(
          "یک پرداخت اشتراک دیگر در انتظار تکمیل است.",
          "SUBSCRIPTION_PAYMENT_ALREADY_PENDING",
        );
      }
      const existingResult = existingPaymentResult(existing ?? {
        id: "",
        providerPaymentId: null,
      });
      if (existingResult) {
        return { existingResult, payment: null, plan, restaurant };
      }
      if (existing?.providerPaymentId?.startsWith("init:")) {
        throw new PaymentProviderError(
          "Payment initialization is already in progress.",
          "PAYMENT_INITIALIZATION_IN_PROGRESS",
        );
      }

      const now = new Date();
      const subscription = await transaction.subscription.create({
        data: {
          currentPeriodEnd: addBillingPeriod(now, plan.interval),
          currentPeriodStart: now,
          planId: plan.id,
          restaurantId: restaurant.id,
          status: "EXPIRED",
        },
        select: { id: true },
      });
      const temporaryAuthority = `init:subscription:${restaurant.id}`;
      const payment = await transaction.payment.create({
        data: {
          amountInCents: plan.priceInCents,
          currency: plan.currency,
          provider: "ZARINPAL",
          providerPaymentId: temporaryAuthority,
          gatewayReturnProofRequired: true,
          restaurantId: restaurant.id,
          status: "PENDING",
          subscriptionId: subscription.id,
        },
        select: { id: true },
      });

      return {
        existingResult: null,
        payment: { id: payment.id, temporaryAuthority },
        plan,
        restaurant,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  const configuration = await resolvePaymentRuntimeForRestaurant(
    intent.restaurant.id,
  );
  if (intent.existingResult) {
    return {
      ...intent.existingResult,
      paymentUrl: `${configuration.gatewayBaseUrl}/${encodeURIComponent(intent.existingResult.authority)}`,
    };
  }
  if (!intent.payment) {
    throw new PaymentProviderError(
      "Payment initialization failed.",
      "PAYMENT_INITIALIZATION_FAILED",
    );
  }

  try {
    const created = await configuration.provider.createPayment({
      amount: toZarinpalAmount(
        intent.plan.priceInCents,
        intent.plan.currency,
      ),
      callbackUrl: paymentGatewayCallbackUrl(configuration.callbackUrl, intent.payment.id),
      description: `اشتراک ${intent.plan.name} - ${intent.restaurant.name}`,
      metadata: {
        payment_id: intent.payment.id,
        plan_id: intent.plan.id,
        restaurant_slug: intent.restaurant.slug,
      },
    });
    await attachAuthority(
      intent.payment.id,
      intent.restaurant.id,
      intent.payment.temporaryAuthority,
      created.authority,
    );
    return {
      ...created,
      paymentId: intent.payment.id,
    };
  } catch (error) {
    await failInitialization(
      intent.payment.id,
      intent.restaurant.id,
      intent.payment.temporaryAuthority,
      error,
    );
    throw error;
  }
}

async function releaseOrAdmitPaidOrder(tx: Prisma.TransactionClient, order: {
  id: string; restaurantId: string; status: OrderStatus; totalInCents: number; currency: string | null;
  onlinePaymentExpiresAt: Date | null; onlinePaymentExpiredAt: Date | null;
  fulfillmentType: string | null;
}, payment: { id: string; amountInCents: number; currency: string }, now: Date): Promise<{ admitted: boolean; review: OrderPaymentReviewReason | null }> {
  if (order.onlinePaymentExpiresAt === null) {
    if (order.status === "CANCELLED" || order.status === "REJECTED") return { admitted: false, review: "ORDER_CANCELED" };
    const review = order.currency !== payment.currency ? "AMOUNT_MISMATCH" : null;
    return { admitted: false, review };
  }

  const previous = await tx.payment.findFirst({
    where: { orderId: order.id, restaurantId: order.restaurantId, id: { not: payment.id }, status: { in: ["SUCCEEDED", "REFUNDED"] } },
    select: { id: true },
  });
  if (previous) return { admitted: false, review: "DUPLICATE" };

  const windowOpen = order.status === "AWAITING_PAYMENT" && !onlineOrderWindowEnded(order, now);
  if (!windowOpen || order.totalInCents !== payment.amountInCents || order.currency !== payment.currency) {
    await releaseOnlineOrderHold(tx, order, now);
    return { admitted: false, review: windowOpen ? "AMOUNT_MISMATCH" : "LATE" };
  }

  await tx.order.update({ where: { id_restaurantId: { id: order.id, restaurantId: order.restaurantId } }, data: {
    status: "NEW", deliveryStatus: order.fulfillmentType === "DELIVERY" ? "WAITING" : null,
  } });
  await tx.payment.updateMany({
    where: { restaurantId: order.restaurantId, orderId: order.id, id: { not: payment.id }, status: "PENDING", provider: "ZARINPAL" },
    data: { status: "CANCELED", failureReason: "ORDER_PAID_BY_ANOTHER_ATTEMPT" },
  });
  return { admitted: true, review: null };
}

export async function verifyAndFinalizePayment(authority: string, options: { confirmedOnly?: boolean } = {}) {
  const payment = await prisma.payment.findUnique({
    where: {
      provider_providerPaymentId: {
        provider: "ZARINPAL",
        providerPaymentId: authority,
      },
    },
    include: {
      order: { select: { id: true, restaurantId: true, onlinePaymentExpiresAt: true } },
      restaurant: { select: { id: true, name: true, slug: true } },
      subscription: {
        include: {
          plan: {
            select: { id: true, interval: true, name: true },
          },
        },
      },
    },
  });

  if (!payment) {
    throw new PaymentProviderError(
      "Payment was not found.",
      "PAYMENT_NOT_FOUND",
    );
  }
  if (payment.status === "SUCCEEDED" || payment.status === "REFUNDED") {
    return {
      flow: paymentFlow(payment),
      paymentId: payment.id,
      restaurantSlug: payment.restaurant.slug,
      success: true,
    };
  }

  assertPaymentScope(payment);
  const provider = await resolvePaymentProviderForRestaurant(
    payment.restaurantId,
  );
  const verified = await provider.verifyPayment({
    amount: toZarinpalAmount(payment.amountInCents, payment.currency),
    authority,
  });

  if (!verified.success) {
    if (!options.confirmedOnly) await prisma.payment.updateMany({
      where: scopedPaymentWhere(payment.restaurantId, {
        id: payment.id,
        status: { notIn: payment.order?.onlinePaymentExpiresAt ? ["SUCCEEDED", "REFUNDED", "EXPIRED"] : ["SUCCEEDED", "REFUNDED"] },
      }),
      data: {
        failureReason: "Zarinpal verification was rejected.",
        status: "FAILED",
      },
    });
    return {
      flow: paymentFlow(payment),
      paymentId: payment.id,
      restaurantSlug: payment.restaurant.slug,
      success: false,
    };
  }

  const finalized = await withPaymentTransaction(
    async (transaction) => {
      if (payment.orderId) {
        await transaction.$queryRaw`SELECT id FROM orders WHERE id=${payment.orderId} AND "restaurantId"=${payment.restaurantId} FOR UPDATE`;
      }
      if (payment.reservationId) {
        await transaction.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${payment.restaurantId} FOR UPDATE`;
        await transaction.$queryRaw`SELECT id FROM "Reservation" WHERE id=${payment.reservationId} AND "restaurantId"=${payment.restaurantId} FOR UPDATE`;
      }
      if (payment.walletPurchaseId) {
        await transaction.$queryRaw`SELECT id FROM "WalletPurchase" WHERE id=CAST(${payment.walletPurchaseId} AS uuid) AND "restaurantId"=${payment.restaurantId} FOR UPDATE`;
      }
      const current = await transaction.payment.findFirstOrThrow({
        where: scopedPaymentWhere(payment.restaurantId, {
          id: payment.id,
        }),
        include: {
          reservation: true,
          walletPurchase: true,
          order: { select: {
            id: true, restaurantId: true, status: true, totalInCents: true, currency: true, fulfillmentType: true, tableId: true,
            onlinePaymentExpiresAt: true, onlinePaymentExpiredAt: true, kitchenReleaseAt: true,
          } },
          subscription: {
            include: {
              plan: { select: { interval: true, name: true } },
            },
          },
        },
      });

      if (current.status === "SUCCEEDED" || current.status === "REFUNDED") {
        return { changed: false, orderId: current.orderId, admitted: false, review: null, tableId: null };
      }
      assertPaymentScope(current);
      const now = new Date();
      let admitted = false;
      let review: OrderPaymentReviewReason | null = null;

      if (current.order) {
        if (current.order.restaurantId !== current.restaurantId) {
          throw new Error("Order payment tenant mismatch.");
        }
        ({ admitted, review } = await releaseOrAdmitPaidOrder(transaction, current.order, current, now));
      } else if (current.reservation) {
        const reservation = current.reservation;
        if (reservation.restaurantId !== current.restaurantId) throw new Error("Reservation payment tenant mismatch.");
        const confirms = reservation.status === "HELD" && reservation.holdUntil && reservation.holdUntil > now && reservation.startsAt > now &&
          reservation.deposit === current.amountInCents && reservation.currency === current.currency;
        await transaction.reservation.update({ where: { id: reservation.id }, data: {
          status: confirms ? "CONFIRMED" : reservation.status === "HELD" && reservation.holdUntil && reservation.holdUntil <= now ? "EXPIRED" : reservation.status,
          paymentReview: !confirms,
        } });
      } else if (current.walletPurchase) {
        const purchase = current.walletPurchase;
        if (purchase.restaurantId !== current.restaurantId || purchase.amount !== current.amountInCents || purchase.currency !== current.currency) throw new Error("Wallet purchase mismatch.");
        await confirmWalletPurchase(transaction, purchase, now);
      } else if (current.subscription) {
        if (current.subscription.restaurantId !== current.restaurantId) {
          throw new Error("Subscription payment tenant mismatch.");
        }
        const activeSubscription = await transaction.subscription.findFirst({
          where: {
            id: { not: current.subscription.id },
            restaurantId: current.restaurantId,
            ...planEntitlementWhere(now),
            plan: { priceInCents: { gt: 0 } },
          },
          orderBy: { currentPeriodEnd: "desc" },
          select: { currentPeriodEnd: true,trialEndsAt:true,status:true },
        });
        const baseDate = activeSubscription ? effectiveEnd(activeSubscription) : now;

        await transaction.subscription.updateMany({
          where: {
            id: { not: current.subscription.id },
            restaurantId: current.restaurantId,
            status: { in: ["TRIALING", "ACTIVE", "PAST_DUE"] },
          },
          data: { cancelledAt: now, status: "CANCELLED" },
        });
        await transaction.subscription.updateMany({
          where: {
            id: current.subscription.id,
            restaurantId: current.restaurantId,
          },
          data: {
            cancelledAt: null,
            currentPeriodEnd: addBillingPeriod(
              baseDate,
              current.subscription.plan.interval,
            ),
            currentPeriodStart: now,
            status: "ACTIVE",
          },
        });
      }

      const claimed = await transaction.payment.updateMany({
        where: scopedPaymentWhere(current.restaurantId, {
          id: current.id,
          provider: "ZARINPAL",
          providerPaymentId: authority,
          status: { notIn: ["SUCCEEDED", "REFUNDED"] },
        }),
        data: {
          failureReason: null,
          paidAt: now,
          orderReviewReason: review,
          providerTransactionId: verified.refId ?? current.providerTransactionId,
          status: "SUCCEEDED",
        },
      });
      if (claimed.count !== 1) {
        throw new Error("Payment status changed while recording a verified transaction.");
      }
      if (review && current.orderId) await assignRefundFollowup(transaction, current.restaurantId, current.orderId);

      await transaction.auditLog.create({
        data: {
          action: current.orderId
            ? "payment.order_verified"
            : current.reservationId ? "payment.reservation_verified" : current.walletPurchaseId ? "payment.wallet_verified" : "payment.subscription_verified",
          entityId: current.id,
          entityType: "Payment",
          metadata: {
            authority,
            provider: "ZARINPAL",
            refId: verified.refId ?? null,
            ...(review ? { orderReviewReason: review } : {}),
          },
          restaurantId: current.restaurantId,
        },
      });

      return { changed: true, orderId: current.orderId, admitted, review, tableId: current.order?.tableId ?? null, kitchenReleaseAt: current.order?.kitchenReleaseAt };
    },
  );

  revalidatePath("/admin");
  revalidatePath("/admin/payments");
  revalidatePath(`/admin/restaurants/${payment.restaurantId}`);
  revalidatePath(`/dashboard/${payment.restaurant.slug}`);
  revalidatePath(`/dashboard/${payment.restaurant.slug}/billing`);
  revalidatePath(`/dashboard/${payment.restaurant.slug}/settings`);

  if (finalized.changed && finalized.orderId) {
    if (finalized.admitted) {
      revalidatePath(`/kitchen/${payment.restaurant.slug}`);
      revalidatePath(`/dashboard/${payment.restaurant.slug}/orders`);
      revalidatePath(`/dashboard/${payment.restaurant.slug}/delivery`);
      await publishScopedRealtimeEvent({
        entity: "order", entityId: finalized.orderId, restaurantId: payment.restaurantId, type: "order.created",
        payload: { orderId: finalized.orderId, tableId: finalized.tableId, status: "NEW", kitchenReleaseAt: finalized.kitchenReleaseAt?.toISOString() },
      });
      scheduleNotification({ entityId: finalized.orderId, restaurantId: payment.restaurantId, type: "ORDER_CREATED" });
    } else if (finalized.review) {
      revalidatePath(`/dashboard/${payment.restaurant.slug}/pos/bills`);
    } else {
      await publishScopedRealtimeEvent({
        entity: "order", entityId: finalized.orderId, restaurantId: payment.restaurantId, type: "order.updated",
        payload: { orderId: finalized.orderId, paymentId: payment.id, paymentStatus: "SUCCEEDED" },
      });
    }
    scheduleNotification({
      entityId: finalized.orderId,
      restaurantId: payment.restaurantId,
      type: "PAYMENT_SUCCESS",
    });
  }

  return {
    flow: paymentFlow(payment),
    paymentId: payment.id,
    restaurantSlug: payment.restaurant.slug,
    success: true,
  };
}

export async function reconcilePaymentById(
  paymentId: string,
  accessToken: string,
) {
  if (!verifyPaymentResultAccess(paymentId, accessToken)) {
    throw new PaymentProviderError(
      "Payment access is invalid.",
      "PAYMENT_ACCESS_DENIED",
    );
  }
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    select: {
      provider: true,
      providerPaymentId: true,
      status: true,
      reservationId: true,
      walletPurchaseId: true,
      order: { select: { status: true, onlinePaymentExpiresAt: true } },
    },
  });

  if (!payment) {
    throw new PaymentProviderError(
      "Payment was not found.",
      "PAYMENT_NOT_FOUND",
    );
  }
  if (payment.status !== "PENDING" && !canReconcileClosedOrderPayment(payment) && !((payment.reservationId || payment.walletPurchaseId) && ["FAILED", "EXPIRED"].includes(payment.status))) {
    return { paymentId, status: payment.status };
  }
  if (
    payment.provider !== "ZARINPAL" ||
    !isAuthorityReady(payment.providerPaymentId)
  ) {
    throw new PaymentProviderError(
      "Payment is not ready for verification.",
      "PAYMENT_NOT_READY",
    );
  }

  if (!await claimSecurityAttempt({ scope: "payment-result-reconcile", identifier: paymentId, limit: 5, windowMs: 60_000 })) {
    return { paymentId, status: payment.status };
  }
  await verifyAndFinalizePayment(payment.providerPaymentId!, { confirmedOnly: true });
  const updated = await prisma.payment.findUniqueOrThrow({
    where: { id: paymentId },
    select: { status: true },
  });
  return { paymentId, status: updated.status };
}

function paymentFlow(payment: {
  orderId: string | null;
  subscriptionId: string | null;
  reservationId?: string | null;
  walletPurchaseId?: string | null;
}): PaymentFlow {
  if (payment.walletPurchaseId && !payment.orderId && !payment.subscriptionId && !payment.reservationId) return "wallet";
  if (payment.reservationId && !payment.orderId && !payment.subscriptionId) return "reservation";
  if (payment.orderId && !payment.subscriptionId) return "order";
  if (payment.subscriptionId && !payment.orderId) return "subscription";
  throw new PaymentProviderError(
    "Payment type is invalid.",
    "PAYMENT_TYPE_INVALID",
  );
}

function assertPaymentScope(payment: {
  orderId: string | null;
  restaurantId: string;
  subscriptionId: string | null;
  reservationId?: string | null;
  walletPurchaseId?: string | null;
}) {
  paymentFlow(payment);
  if (!payment.restaurantId) {
    throw new PaymentProviderError(
      "Payment restaurant scope is missing.",
      "PAYMENT_TENANT_SCOPE_INVALID",
    );
  }
}

function addBillingPeriod(date: Date, interval: BillingInterval) {
  const next = new Date(date);
  if (interval === "YEARLY") next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}
