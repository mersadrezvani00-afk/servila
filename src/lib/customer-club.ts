import "server-only";

import { Prisma, type CustomerReward } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { customerError } from "@/lib/customer-auth";
import { customerLoyaltySettings, customerTier, type CustomerAccountData, type RewardPricingLine, rewardDiscount } from "@/lib/customer-account-options";
import { isPersianBirthday } from "@/lib/persian-date";
import { accrualAdjustment } from "@/lib/customer-loyalty-ledger";
import { assertCustomerGroupCoupon, getCustomerGroupOffers } from "@/lib/customer-group-offers";

type Customer = { id: string; restaurantId: string; phone: string; birthday: string | null };
type ClubRestaurant = { id: string; currency: string; loyaltySettings: unknown };
type Spend = { id: string; paid: bigint };

async function availableRewardItem(tx: Prisma.TransactionClient, restaurantId: string, id: string) {
  return id ? tx.menuItem.findFirst({ where: { id, restaurantId, isAvailable: true, priceInCents: { gt: 0 }, category: { restaurantId, isActive: true } }, select: { id: true, name: true, priceInCents: true } }) : null;
}

async function lockCustomer(tx: Prisma.TransactionClient, customer: Pick<Customer, "id" | "restaurantId">) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "CustomerAccount" WHERE id = ${customer.id} AND "restaurantId" = ${customer.restaurantId} FOR UPDATE`;
  if (rows.length !== 1) throw customerError("حساب مشتری در این رستوران در دسترس نیست.", 403);
}

async function appendRewardEvent(tx: Prisma.TransactionClient, reward: CustomerReward, eventType: string, status: string, orderId: string | null = reward.orderId, discountInCents = 0) {
  const last = await tx.customerRewardEvent.aggregate({ where: { restaurantId: reward.restaurantId, customerId: reward.customerId, rewardId: reward.id }, _max: { sequence: true } });
  let sequence = last._max.sequence ?? 0;
  const owner = { restaurantId: reward.restaurantId, customerId: reward.customerId, rewardId: reward.id };
  // Do not invent historical events for migrated rewards: record their known snapshot.
  if (!sequence && eventType !== "ISSUED") {
    await tx.customerRewardEvent.create({ data: { ...owner, sequence: ++sequence, eventType: "LEGACY_SNAPSHOT", status: reward.status, orderId: reward.orderId, createdAt: reward.createdAt } });
  }
  await tx.customerRewardEvent.create({ data: { ...owner, sequence: sequence + 1, eventType, status, orderId, discountInCents } });
}

async function restoreRedeemedReward(tx: Prisma.TransactionClient, reward: CustomerReward) {
  const changed = await tx.customerReward.updateMany({
    where: { id: reward.id, restaurantId: reward.restaurantId, customerId: reward.customerId, status: "REDEEMED", orderId: reward.orderId },
    data: { status: "ISSUED", orderId: null },
  });
  if (changed.count) await appendRewardEvent(tx, reward, "RESTORED", "ISSUED", null);
}

export async function restoreOrderReward(tx: Prisma.TransactionClient, restaurantId: string, orderId: string) {
  const rewards = await tx.customerReward.findMany({ where: { restaurantId, orderId, status: "REDEEMED" } });
  for (const reward of rewards) await restoreRedeemedReward(tx, reward);
}

async function syncPoints(tx: Prisma.TransactionClient, customer: Customer, restaurant: ClubRestaurant) {
  const settings = customerLoyaltySettings(restaurant.loyaltySettings, restaurant.currency);
  const spend = await tx.$queryRaw<Spend[]>(Prisma.sql`
    SELECT o.id, CASE WHEN o.status::text IN ('DRAFT', 'AWAITING_PAYMENT', 'CANCELLED', 'REJECTED') THEN 0
      ELSE GREATEST(0, LEAST(o."totalInCents"::bigint, COALESCE(p.paid, 0))) END::bigint AS paid
    FROM orders o LEFT JOIN LATERAL (
      SELECT SUM("amountInCents")::bigint AS paid FROM "Payment"
      WHERE "restaurantId" = ${restaurant.id} AND "orderId" = o.id AND currency = ${restaurant.currency} AND status::text = 'SUCCEEDED'
    ) p ON true
    WHERE o."restaurantId" = ${restaurant.id} AND
      (o."customerAccountId" = ${customer.id} OR (o."customerAccountId" IS NULL AND
        REGEXP_REPLACE(TRANSLATE(o."customerPhone", '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9]', '', 'g')
          IN (${customer.phone}, ${`98${customer.phone.slice(1)}`}, ${`0098${customer.phone.slice(1)}`})))
  `);
  const entries = await tx.customerPointEntry.findMany({ where: { restaurantId: restaurant.id, customerId: customer.id, orderId: { not: null } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const byOrder = new Map<string, typeof entries>();
  for (const entry of entries) {
    const list = byOrder.get(entry.orderId!) ?? [];
    if (entry.sourceKey === `order:${entry.orderId}`) list.unshift(entry);
    else list.push(entry);
    byOrder.set(entry.orderId!, list);
  }
  const paidByOrder = new Map(spend.map((order) => [order.id, order.paid]));
  // Include missing/currency-changed orders so their original accrual is reversed, not erased.
  for (const orderId of new Set([...paidByOrder.keys(), ...byOrder.keys()])) {
    const recorded = byOrder.get(orderId) ?? [];
    const paid = paidByOrder.get(orderId) ?? BigInt(0);
    const adjustment = accrualAdjustment(paid, recorded, settings);
    if (recorded.length ? !adjustment.points : !settings.enabled || paid <= BigInt(0)) continue;
    await tx.customerPointEntry.create({ data: {
      restaurantId: restaurant.id, customerId: customer.id, orderId,
      sourceKey: recorded.length ? `order-adjust:${orderId}:${recorded.length}` : `order:${orderId}`,
      points: adjustment.points, unitInCents: adjustment.rule.unit,
      accrualMode: adjustment.rule.mode, minSpendInCents: adjustment.rule.minSpend,
      entryType: adjustment.points < 0 ? "REVERSAL" : "EARN",
      description: adjustment.points < 0 ? "برگشت امتیاز خرید لغوشده یا مستردشده" : adjustment.rule.mode === "VISIT" ? "امتیاز یک خرید پرداخت‌شده" : "امتیاز خرید پرداخت‌شده",
    } });
  }
  const redeemed = await tx.customerReward.findMany({ where: { restaurantId: restaurant.id, customerId: customer.id, status: "REDEEMED", orderId: { not: null } } });
  if (redeemed.length) {
    const cancelled = await tx.order.findMany({ where: { restaurantId: restaurant.id, id: { in: redeemed.map((reward) => reward.orderId!) }, OR: [
      { status: { in: ["CANCELLED", "REJECTED"] } },
      { payments: { some: { restaurantId: restaurant.id, currency: restaurant.currency, status: "REFUNDED" }, none: { restaurantId: restaurant.id, currency: restaurant.currency, status: "SUCCEEDED" } } },
    ] }, select: { id: true } });
    const cancelledIds = new Set(cancelled.map((order) => order.id));
    for (const reward of redeemed) if (cancelledIds.has(reward.orderId!)) await restoreRedeemedReward(tx, reward);
  }
  const expired = await tx.customerReward.findMany({ where: { restaurantId: restaurant.id, customerId: customer.id, status: "ISSUED", expiresAt: { lte: new Date() } } });
  for (const reward of expired) {
    const changed = await tx.customerReward.updateMany({ where: { id: reward.id, restaurantId: restaurant.id, customerId: customer.id, status: "ISSUED" }, data: { status: "EXPIRED" } });
    if (!changed.count) continue;
    await appendRewardEvent(tx, reward, "EXPIRED", "EXPIRED", null);
    if (reward.pointsCost && !await tx.customerPointEntry.findFirst({ where: { restaurantId: restaurant.id, customerId: customer.id, sourceKey: `release:${reward.id}` } })) await tx.customerPointEntry.create({ data: { restaurantId: restaurant.id, customerId: customer.id, sourceKey: `release:${reward.id}`, points: reward.pointsCost, entryType: "RELEASE", description: "برگشت امتیاز پاداش منقضی‌شده" } });
  }
  const balance = await tx.customerPointEntry.aggregate({ where: { restaurantId: restaurant.id, customerId: customer.id }, _sum: { points: true } });
  return { points: balance._sum.points ?? 0, totalPaid: spend.reduce((sum, order) => sum + Number(order.paid), 0), paidOrders: spend.filter((order) => order.paid > 0).length };
}

export async function getCustomerClubData(restaurant: ClubRestaurant, customer: Awaited<ReturnType<typeof import("./customer-auth").getCustomerSession>>): Promise<CustomerAccountData> {
  const settings = customerLoyaltySettings(restaurant.loyaltySettings, restaurant.currency);
  const empty: CustomerAccountData = { customer: null, addresses: [], rewards: [], coupons: [], history: [], points: 0, earnedPoints: 0, tier: "جدید", paidOrders: 0, totalPaid: 0, settings };
  if (!customer) return empty;
  if (customer.restaurantId !== restaurant.id) throw customerError("حساب مشتری متعلق به این رستوران نیست.", 403);
  return prisma.$transaction(async (tx) => {
    await lockCustomer(tx, customer);
    const metrics = await syncPoints(tx, customer, restaurant);
    const [addresses, rewards, allCoupons, history, earned, events, rewardItem, group] = await Promise.all([
      tx.customerAddress.findMany({ where: { restaurantId: restaurant.id, customerId: customer.id }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }], select: { id: true, title: true, address: true, isDefault: true } }),
      tx.customerReward.findMany({ where: { restaurantId: restaurant.id, customerId: customer.id }, orderBy: { createdAt: "desc" }, take: 50 }),
      tx.customerCoupon.findMany({ where: { restaurantId: restaurant.id, isActive: true, expiresAt: { gt: new Date() }, currency: restaurant.currency }, select: { id: true, code: true, title: true }, orderBy: { createdAt: "desc" }, take: 30 }),
      tx.customerPointEntry.findMany({ where: { restaurantId: restaurant.id, customerId: customer.id, points: { not: 0 } }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, points: true, description: true, createdAt: true } }),
      tx.customerPointEntry.aggregate({ where: { restaurantId: restaurant.id, customerId: customer.id, orderId: { not: null } }, _sum: { points: true } }),
      tx.customerRewardEvent.findMany({ where: { restaurantId: restaurant.id, customerId: customer.id }, orderBy: [{ createdAt: "desc" }, { sequence: "desc" }], take: 30, select: { id: true, rewardId: true, eventType: true, status: true, orderId: true, createdAt: true, reward: { select: { title: true } } } }),
      settings.rewardKind === "FREE_ITEM" ? availableRewardItem(tx, restaurant.id, settings.rewardMenuItemId) : null,
      getCustomerGroupOffers({ restaurantId: restaurant.id, customerId: customer.id, currency: restaurant.currency }, new Date(), tx),
    ]);
    const coupons = allCoupons.filter((coupon) => !group.reservedCouponIds.includes(coupon.id));
    return { customer: { id: customer.id, name: customer.name, phone: customer.phone, birthday: customer.birthday, marketingConsent: customer.marketingConsent }, addresses, rewards: rewards.map((r) => ({ id: r.id, title: r.title, kind: r.kind, value: r.value, currency: r.currency, minSpendInCents: r.minSpendInCents, maxDiscountInCents: r.maxDiscountInCents, freeItemId: r.freeItemId, freeItemNameSnapshot: r.freeItemNameSnapshot, status: r.status, expiresAt: r.expiresAt.toISOString() })), rewardItem, coupons, groupOffers: group.offers, history: history.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() })), rewardHistory: events.map(({ reward, createdAt, ...event }) => ({ ...event, title: reward.title, createdAt: createdAt.toISOString() })), ...metrics, earnedPoints: earned._sum.points ?? 0, tier: customerTier(metrics.paidOrders, settings), settings };
  }, { timeout: 20_000 });
}

export async function claimCustomerReward(restaurant: ClubRestaurant, customer: Customer, kind: string, code: string) {
  if (customer.restaurantId !== restaurant.id) throw customerError("حساب مشتری متعلق به این رستوران نیست.", 403);
  if (!["POINTS", "COUPON", "BIRTHDAY"].includes(kind)) throw customerError("نوع پاداش معتبر نیست.");
  return prisma.$transaction(async (tx) => {
    await lockCustomer(tx, customer);
    if (!await tx.customerAccount.findFirst({ where: { id: customer.id, restaurantId: restaurant.id, isActive: true }, select: { id: true } })) throw customerError("حساب مشتری در دسترس نیست.", 403);
    const balance = await syncPoints(tx, customer, restaurant);
    const settings = customerLoyaltySettings(restaurant.loyaltySettings, restaurant.currency);
    let data: Prisma.CustomerRewardUncheckedCreateInput;
    if (kind === "COUPON") {
      const coupon = await tx.customerCoupon.findFirst({ where: { restaurantId: restaurant.id, code: code.toUpperCase(), isActive: true, expiresAt: { gt: new Date() }, currency: restaurant.currency } });
      if (!coupon) throw customerError("کد تخفیف معتبر یا فعال نیست.");
      await assertCustomerGroupCoupon({ restaurantId: restaurant.id, customerId: customer.id, currency: restaurant.currency, couponId: coupon.id }, tx);
      const previous = await tx.customerReward.findUnique({ where: { customerId_sourceKey: { customerId: customer.id, sourceKey: `coupon:${coupon.id}` } } });
      if (previous) throw customerError("این کد قبلاً به حساب شما اضافه شده است.");
      data = { restaurantId: restaurant.id, customerId: customer.id, couponId: coupon.id, sourceKey: `coupon:${coupon.id}`, title: coupon.title, kind: coupon.kind, value: coupon.value, currency: coupon.currency, minSpendInCents: coupon.minSpendInCents, maxDiscountInCents: coupon.maxDiscountInCents, expiresAt: coupon.expiresAt };
    } else {
      if (!settings.enabled) throw customerError("پاداش امتیازی برای این رستوران فعال نیست.");
      if (kind === "BIRTHDAY") {
        const now = new Date();
        if (!settings.birthdayAmount || !isPersianBirthday(customer.birthday, now)) throw customerError("هدیهٔ تولد در روز تولد شمسی شما قابل دریافت است.");
        // Preserve the existing annual redemption key, including old gifts.
        const sourceKey = `birthday:${new Intl.DateTimeFormat("en", { timeZone: "Asia/Tehran", year: "numeric" }).format(now)}`;
        if (await tx.customerReward.findUnique({ where: { customerId_sourceKey: { customerId: customer.id, sourceKey } } })) throw customerError("هدیهٔ تولد امسال قبلاً دریافت شده است.");
        data = { restaurantId: restaurant.id, customerId: customer.id, sourceKey, title: "هدیهٔ تولد", kind: "FIXED", value: settings.birthdayAmount, currency: restaurant.currency, minSpendInCents: settings.minSpend, expiresAt: new Date(Date.now() + settings.rewardDays * 86_400_000) };
      } else {
        if (balance.points < settings.rewardPoints) throw customerError("امتیاز شما برای دریافت این پاداش کافی نیست.");
        data = { restaurantId: restaurant.id, customerId: customer.id, sourceKey: `points:${crypto.randomUUID()}`, title: "پاداش وفاداری", kind: settings.rewardKind, value: settings.rewardKind === "PERCENT" ? settings.rewardPercent : settings.rewardAmount, maxDiscountInCents: settings.rewardMaxDiscount || null, currency: restaurant.currency, minSpendInCents: settings.minSpend, pointsCost: settings.rewardPoints, expiresAt: new Date(Date.now() + settings.rewardDays * 86_400_000) };
        if (settings.rewardKind === "FREE_ITEM") {
          const item = await availableRewardItem(tx, restaurant.id, settings.rewardMenuItemId);
          if (!item) throw customerError("آیتم هدیه فعلاً موجود نیست؛ امتیاز شما مصرف نشد.");
          data = { ...data, value: 0, title: `هدیهٔ ${item.name}`, freeItemId: item.id, freeItemNameSnapshot: item.name };
        }
      }
    }
    const reward = await tx.customerReward.create({ data });
    await appendRewardEvent(tx, reward, "ISSUED", "ISSUED", null);
    if (reward.pointsCost) await tx.customerPointEntry.create({ data: { restaurantId: restaurant.id, customerId: customer.id, sourceKey: `reward:${reward.id}`, points: -reward.pointsCost, entryType: "SPEND", description: "تبدیل امتیاز به پاداش" } });
  }, { timeout: 20_000 });
}

export async function prepareCustomerDiscount(tx: Prisma.TransactionClient, input: { restaurantId: string; customerId: string | null; rewardId: string; currency: string; subtotal: number; pricingLines?: RewardPricingLine[] }) {
  if (!input.rewardId) return 0;
  if (!input.customerId) throw customerError("برای استفاده از تخفیف وارد حساب خود شوید.");
  await lockCustomer(tx, { id: input.customerId, restaurantId: input.restaurantId });
  const [customer, restaurant] = await Promise.all([
    tx.customerAccount.findFirst({ where: { id: input.customerId, restaurantId: input.restaurantId, isActive: true } }),
    tx.restaurant.findUnique({ where: { id: input.restaurantId }, select: { id: true, currency: true, loyaltySettings: true } }),
  ]);
  if (!customer || !restaurant || restaurant.currency !== input.currency) throw customerError("حساب یا واحد پول تخفیف معتبر نیست.", 403);
  const balance = await syncPoints(tx, customer, restaurant);
  const reward = await tx.customerReward.findFirst({ where: { id: input.rewardId, restaurantId: input.restaurantId, customerId: input.customerId, status: "ISSUED", expiresAt: { gt: new Date() }, currency: input.currency, customer: { isActive: true }, OR: [{ couponId: null }, { coupon: { isActive: true, expiresAt: { gt: new Date() } } }] } });
  if (!reward) throw customerError("تخفیف انتخاب‌شده در دسترس نیست یا قبلاً استفاده شده است.");
  if (reward.pointsCost > 0 && balance.points < 0) throw customerError("به‌دلیل لغو یا برگشت خرید، امتیاز این پاداش کافی نیست.");
  if (reward.kind === "FREE_ITEM") {
    const item = await availableRewardItem(tx, input.restaurantId, reward.freeItemId ?? "");
    if (!item) throw customerError("آیتم هدیه فعلاً موجود نیست؛ پاداش مصرف نشد.");
    if (!input.pricingLines?.some((line) => line.menuItemId === item.id) || input.pricingLines.some((line) => line.menuItemId === item.id && line.basePriceInCents !== item.priceInCents)) throw customerError("آیتم هدیه را به سبد اضافه و قیمت فعلی منو را بررسی کنید.");
  }
  const discount = rewardDiscount(reward, input.subtotal, input.pricingLines);
  if (!discount) throw customerError("شرایط پاداش یا حداقل خرید در این سبد رعایت نشده است.");
  const reserved = await tx.customerReward.updateMany({ where: { id: reward.id, restaurantId: input.restaurantId, customerId: input.customerId, status: "ISSUED", orderId: null }, data: { status: "REDEEMED" } });
  if (reserved.count !== 1) throw customerError("تخفیف قبلاً استفاده شده است.");
  await appendRewardEvent(tx, reward, "REDEEMED", "REDEEMED", null, discount);
  return discount;
}

export async function attachCustomerReward(tx: Prisma.TransactionClient, restaurantId: string, rewardId: string, orderId: string) {
  if (!rewardId) return;
  const reward = await tx.customerReward.findFirst({ where: { id: rewardId, restaurantId, status: "REDEEMED", orderId: null } });
  if (!reward) throw customerError("تخفیف انتخاب‌شده قابل استفاده نیست.");
  await lockCustomer(tx, { id: reward.customerId, restaurantId });
  const order = await tx.order.findFirst({ where: { id: orderId, restaurantId, customerAccountId: reward.customerId }, select: { id: true, discountInCents: true } });
  if (!order) throw customerError("سفارش و پاداش متعلق به یک حساب نیستند.", 403);
  const changed = await tx.customerReward.updateMany({ where: { id: rewardId, restaurantId, customerId: reward.customerId, status: "REDEEMED", orderId: null }, data: { orderId } });
  if (changed.count !== 1) throw customerError("تخفیف قبلاً استفاده شده است.");
  await appendRewardEvent(tx, reward, "ATTACHED", "REDEEMED", orderId, order.discountInCents);
}
