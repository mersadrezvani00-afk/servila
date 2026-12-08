import "server-only";
import { prisma } from "./prisma";
import { getCustomerSession, customerError } from "./customer-auth";
import { trackingToken, verifyTrackingToken } from "./order-tracking-token";
import { inventoryAvailability } from "./inventory";
import { itemAvailableAt, restaurantOperations } from "./restaurant-operation-options";
import { makeModifierCartLine, readModifierGroups, type ModifierCartLine } from "./menu-modifiers";
import { refundReviewReason } from "./order-payment-summary";
import { distinctFeedbackFoods, hasOrderHandoff, type OrderFeedbackInput } from "./order-feedback";
import { withPaymentTransaction } from "./payments/order-hold";
import { takeawayWindow, takeawayWindowSelect } from "./takeaway-slots";
import { addOrderMessage, canSendOrderMessage, orderMessageOrder, orderMessageSelect, type OrderMessageInput } from "./order-conversation";
import { canRequestQuantityChange, preparationEstimate, requestedLines, type QuantityChangeInput } from "./order-change-options";
import { requestOrderQuantityChange } from "./order-changes";
import { storeCustomerPhoto } from "./customer-gallery";
import { liveCourierHref } from "./courier-tracking";
const secret = () => process.env.ORDER_TRACKING_SECRET?.trim() || process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || "";
export function orderTrackingHref(restaurant: { id: string; slug: string }, order: { id: string; createdAt: Date }, now = new Date()) {
  if (secret().length < 32 || order.createdAt.valueOf() + 30 * 86400000 <= now.valueOf()) return null;
  return `/m/${encodeURIComponent(restaurant.slug)}/orders/${order.id}?token=${trackingToken(restaurant.id, order.id, order.createdAt, secret())}`;
}
export async function createdOrderTrackingHref(restaurantId: string, slug: string, orderId: string) {
  if (secret().length < 32) return null;
  try { const order = await prisma.order.findFirst({ where: { restaurantId, id: orderId }, select: { id: true, createdAt: true } }); return order ? orderTrackingHref({ id: restaurantId, slug }, order) : null; } catch { return null; } // Tracking is additive; a committed order is never failed by link creation.
}
async function publicRestaurant(slug: string) {
  const [restaurant, platform] = await Promise.all([prisma.restaurant.findFirst({ where: { slug, status: "ACTIVE" }, select: { id: true, slug: true, name: true, currency: true, timezone: true, operationsSettings: true } }), prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { maintenanceMode: true, enablePublicMenus: true } })]);
  if (!restaurant || platform?.maintenanceMode || platform?.enablePublicMenus === false) throw customerError("سفارش در دسترس نیست.", 404);
  return restaurant;
}
async function trackedOrderAccess(slug: string, orderId: string, token: string) {
  const restaurant = await publicRestaurant(slug);
  const signed = verifyTrackingToken(token, restaurant.id, orderId, secret());
  const customer = signed ? null : await getCustomerSession(restaurant.id);
  if (!signed && !customer) throw customerError("سفارش در دسترس نیست؛ از لینک خصوصی یا حساب خود استفاده کنید.", 404);
  return {
    restaurant,
    where: { id: orderId, restaurantId: restaurant.id, ...(customer ? { customerAccountId: customer.id } : {}) },
  };
}
export async function readTrackedOrder(slug: string, orderId: string, token = "") {
  const { restaurant, where } = await trackedOrderAccess(slug, orderId, token);
  const order = await prisma.order.findFirst({
    where,
    select: {
      id: true, orderNumber: true, status: true, createdAt: true, updatedAt: true, statusEnteredAt: true, fulfillmentType: true, deliveryStatus: true,
      courierUserId: true, courierStartedAt: true,
      kitchenReleaseAt: true, takeawaySlot: { select: takeawayWindowSelect },
      deliveryFeeInCents: true, subtotalInCents: true, discountInCents: true, totalInCents: true, currency: true, deliveryZoneSnapshot: true,
      onlinePaymentExpiresAt: true, onlinePaymentExpiredAt: true,
      items: { select: { id: true, menuItemId: true, itemNameSnapshot: true, itemNotes: true, quantity: true, totalPriceInCents: true, preparationMinutes: true } },
      feedback: { select: { orderId: true } },
      messages: { orderBy: orderMessageOrder, select: orderMessageSelect },
      changeRequests: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { id: true, status: true, staffNote: true, proposedSubtotal: true, quantities: true } },
      _count: { select: { billParts: true } },
      galleryPhotos: { where: { status: { in: ["PENDING", "PUBLISHED"] } }, take: 1, select: { status: true } },
      payments: { where: { restaurantId: restaurant.id, status: { in: ["SUCCEEDED", "REFUNDED"] } }, select: { status: true, amountInCents: true, currency: true, orderReviewReason: true } },
    },
  });
  if (!order) throw customerError("سفارش در دسترس نیست.", 404);
  const eta = order.deliveryZoneSnapshot as { etaMinutes?: unknown } | null;
  const handoffConfirmed = hasOrderHandoff(order);
  const prep = preparationEstimate(order.items);
  const prepMinutes = ["NEW", "PLACED", "ACCEPTED", "PREPARING"].includes(order.status) ? prep : null;
  const prepStarts = order.status === "ACCEPTED" || order.status === "PREPARING" ? order.statusEnteredAt : null;
  const change = order.changeRequests[0];
  // No phone, address, note, customer name, provider authority, trace details or staff IDs.
  return {
    restaurantName: restaurant.name, restaurantSlug: restaurant.slug, currency: order.currency, timeZone: restaurant.timezone,
    id: order.id, orderNumber: order.orderNumber, status: order.status, createdAt: order.createdAt.toISOString(), updatedAt: order.updatedAt.toISOString(),
    fulfillmentType: order.fulfillmentType, deliveryStatus: order.deliveryStatus, handoffConfirmed, deliveryFee: order.deliveryFeeInCents,
    pickup: order.takeawaySlot ? takeawayWindow(order.takeawaySlot) : null,
    scheduledWaiting: order.status === "NEW" && Boolean(order.kitchenReleaseAt && order.kitchenReleaseAt > new Date()),
    subtotal: order.subtotalInCents, discount: order.discountInCents, total: order.totalInCents,
    paid: order.payments.filter(payment => payment.status === "SUCCEEDED" && payment.currency === order.currency).reduce((sum, payment) => sum + payment.amountInCents, 0),
    refunded: order.payments.filter(payment => payment.status === "REFUNDED" && payment.currency === order.currency).reduce((sum, payment) => sum + payment.amountInCents, 0),
    onlinePaymentExpiresAt: order.onlinePaymentExpiresAt?.toISOString() ?? null,
    onlinePaymentExpired: Boolean(order.onlinePaymentExpiredAt || (order.status === "AWAITING_PAYMENT" && order.onlinePaymentExpiresAt && order.onlinePaymentExpiresAt <= new Date())),
    paymentReviewRequired: order.payments.some(payment => refundReviewReason(order.status, payment)),
    etaMinutes: typeof eta?.etaMinutes === "number" ? eta.etaMinutes : null,
    prepMinutes,
    prepReadyAt: prepMinutes && prepStarts ? new Date(+prepStarts + prepMinutes * 60_000).toISOString() : null,
    quantityChange: {
      canRequest: canRequestQuantityChange(order) && order._count.billParts === 0 && change?.status !== "REQUESTED" && change?.status !== "REFUND_REVIEW",
      latest: change ? { ...change, quantities: requestedLines.parse(change.quantities) } : null,
    },
    galleryPhotoStatus: order.galleryPhotos[0]?.status ?? null,
    courierHref: liveCourierHref(restaurant, order),
    conversation: {
      open: canSendOrderMessage(order, order.messages.length),
      messages: order.messages.map(message => ({ ...message, createdAt: message.createdAt.toISOString() })),
    },
    items: order.items.map(({ id, itemNameSnapshot, itemNotes, quantity, totalPriceInCents }) =>
      ({ id, itemNameSnapshot, itemNotes, quantity, totalPriceInCents })),
    feedback: {
      submitted: Boolean(order.feedback),
      foods: !order.feedback && handoffConfirmed
        ? distinctFeedbackFoods(order.items).map(({ id, itemNameSnapshot: name }) => ({ id, name }))
        : [],
    },
  };
}

export async function submitTrackedOrderMessage(slug: string, orderId: string, token: string, input: OrderMessageInput) {
  const { restaurant, where } = await trackedOrderAccess(slug, orderId, token);
  if (!(await prisma.order.findFirst({ where, select: { id: true } }))) throw customerError("سفارش در دسترس نیست.", 404);
  return addOrderMessage(restaurant.id, orderId, "GUEST", input);
}

export async function submitTrackedQuantityChange(slug: string, orderId: string, token: string, input: QuantityChangeInput) {
  const { restaurant, where } = await trackedOrderAccess(slug, orderId, token);
  if (!(await prisma.order.findFirst({ where, select: { id: true } }))) throw customerError("سفارش در دسترس نیست.", 404);
  return requestOrderQuantityChange(restaurant.id, orderId, input);
}

export async function submitTrackedGalleryPhoto(slug: string, orderId: string, token: string, file: File, caption: string) {
  const { restaurant, where } = await trackedOrderAccess(slug, orderId, token);
  const order = await prisma.order.findFirst({ where, select: { status: true, fulfillmentType: true, deliveryStatus: true } });
  if (!order) throw customerError("سفارش در دسترس نیست.", 404);
  if (!hasOrderHandoff(order)) throw customerError("ارسال عکس پس از تحویل سفارش ممکن است.", 409);
  return storeCustomerPhoto(restaurant.id, orderId, file, caption);
}

export async function submitTrackedOrderFeedback(slug: string, orderId: string, input: OrderFeedbackInput) {
  const { restaurant, where } = await trackedOrderAccess(slug, orderId, input.token);
  return withPaymentTransaction(async tx => {
    const order = await tx.order.findFirst({
      where,
      select: {
        status: true, fulfillmentType: true, deliveryStatus: true,
        items: { select: { id: true, menuItemId: true, itemNameSnapshot: true } },
        feedback: { select: { orderId: true } },
      },
    });
    if (!order) throw customerError("سفارش در دسترس نیست.", 404);
    if (order.feedback) return { submitted: true };
    if (!hasOrderHandoff(order) || !order.items.length) {
      throw customerError("ثبت بازخورد پس از تحویل سفارش ممکن است.", 409);
    }
    const ordered = new Map(distinctFeedbackFoods(order.items).map(item => [item.id, item]));
    const requested = new Set<string>();
    const foodRatings = input.foods.map(({ itemId, rating }) => {
      const item = ordered.get(itemId);
      if (!item || requested.has(itemId)) throw customerError("برای هر غذای همین سفارش یک امتیاز وارد کنید.");
      requested.add(itemId);
      return { orderId, orderItemId: itemId, menuItemIdSnapshot: item.menuItemId, itemNameSnapshot: item.itemNameSnapshot, rating };
    });
    const saved = await tx.orderFeedback.createMany({
      data: { orderId, restaurantId: restaurant.id, serviceRating: input.serviceRating, comment: input.comment, allowPublication: input.allowPublication === true },
      skipDuplicates: true,
    });
    if (saved.count && foodRatings.length) await tx.orderFoodRating.createMany({ data: foodRatings });
    return { submitted: true };
  });
}
export async function customerOrderHistory(restaurant: { id: string; slug: string }, customerId: string, page = 1) {
  const scope = { restaurantId: restaurant.id, customerAccountId: customerId };
  const current = Number.isInteger(page) ? Math.max(1, Math.min(page, 10000)) : 1;
  const [count, orders] = await Promise.all([prisma.order.count({ where: scope }), prisma.order.findMany({ where: scope, orderBy: { createdAt: "desc" }, take: 10, skip: (current - 1) * 10, select: { id: true, orderNumber: true, status: true, createdAt: true, totalInCents: true, currency: true, fulfillmentType: true, items: { select: { itemNameSnapshot: true, quantity: true } } } })]);
  return { page: current, pages: Math.max(1, Math.ceil(count / 10)), orders: orders.map(order => ({ ...order, createdAt: order.createdAt.toISOString(), trackingHref: orderTrackingHref(restaurant, order) ?? `/m/${restaurant.slug}/orders/${order.id}` })) };
}
export async function prepareCustomerReorder(slug: string, customerId: string, orderId: string, now = new Date()) {
  const restaurant = await publicRestaurant(slug);
  const order = await prisma.order.findFirst({ where: { id: orderId, restaurantId: restaurant.id, customerAccountId: customerId }, select: { items: { orderBy: { createdAt: "asc" }, take: 50 } } });
  if (!order) throw customerError("سفارش پیدا نشد.", 404);
  const items = await prisma.menuItem.findMany({ where: { restaurantId: restaurant.id, id: { in: order.items.flatMap(item => item.menuItemId ? [item.menuItemId] : []) }, isAvailable: true, category: { isActive: true } } });
  const stock = await inventoryAvailability(restaurant.id, restaurant.timezone, restaurant.currency, now), settings = restaurantOperations(restaurant.operationsSettings), cart: ModifierCartLine[] = [], warnings: string[] = [];
  for (const line of order.items) {
    const item = items.find(item => item.id === line.menuItemId);
    if (!item || !stock(item).stockAvailable || !itemAvailableAt(settings, item.id, restaurant.timezone, now)) { warnings.push(`${line.itemNameSnapshot}: فعلاً قابل سفارش نیست.`); continue; }
    try {
      const snapshot = line.modifiersSnapshot as { options?: { groupId: string; optionId: string }[] } | null;
      const selections = (snapshot?.options ?? []).map(option => ({ groupId: option.groupId, optionId: option.optionId }));
      const current = makeModifierCartLine({ ...item, modifierGroups: readModifierGroups(stock(item).modifierGroups) }, selections, line.quantity);
      const existing = cart.find(row => row.key === current.key);
      if (existing) { if (existing.quantity + current.quantity > 99) { warnings.push(`${item.name}: تعداد بیش از سقف مجاز بود؛ ردیف اضافه نشد.`); continue; } existing.quantity += current.quantity; } else cart.push(current);
      if (current.priceInCents !== line.unitPriceInCents) warnings.push(`${item.name}: قیمت امروز جایگزین قیمت قبلی شد.`);
    } catch { warnings.push(`${item.name}: سایز یا افزودنی‌ها تغییر کرده؛ دوباره از منو انتخاب کنید.`); }
  }
  return { cart, warnings, currency: restaurant.currency, subtotal: cart.reduce((sum, line) => sum + line.priceInCents * line.quantity, 0), menuHref: `/m/${restaurant.slug}/main?skipTable=1` };
}
