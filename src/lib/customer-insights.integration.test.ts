import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { customerLoyaltySettings } from "./customer-account-options";
import { getCustomerInsights, getCustomerPurchaseProfile } from "./customer-insights";
import { updateOwnerCustomerProfile } from "./customer-profiles";
import { customerProfileSchema } from "./customer-profile-options";
import { getCustomerClubData } from "./customer-club";
import { getLoyaltyCustomers } from "./loyalty";

test("customer insights: scoped paid metrics, profile privacy and safe owner edits", { skip: process.env.CUSTOMER_ACCOUNT_DB_TESTS !== "1" }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname)); assert.match(url.pathname, /test/i, "Use an isolated test database");
  const marker = `customer-insights-${randomUUID()}`, restaurants: string[] = [];
  const now = new Date("2026-10-07T12:00:00Z"), old = new Date(now.valueOf() - 45 * 86_400_000);
  const loyalty = customerLoyaltySettings({ enabled: true, vipOrders: 3 });
  let sequence = 0;
  try {
    const a = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-a`, currency: "TOMAN", loyaltySettings: loyalty } });
    const b = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-b`, currency: "TOMAN" } });
    restaurants.push(a.id, b.id);
    const actor = await prisma.user.create({ data: { email: `${marker}@example.invalid`, role: "USER" } });
    const category = await prisma.category.create({ data: { restaurantId: a.id, name: "test", slug: "test" } });
    const coffee = await prisma.menuItem.create({ data: { restaurantId: a.id, categoryId: category.id, name: "قهوه تازه", slug: "coffee", priceInCents: 100000 } });
    const juice = await prisma.menuItem.create({ data: { restaurantId: a.id, categoryId: category.id, name: "آبمیوه", slug: "juice", priceInCents: 100000 } });
    const dormant = await prisma.customerAccount.create({ data: { restaurantId: a.id, phone: "09120000001", name: "علاقه‌مند به قهوه", tags: ["مشتری ثابت"], notes: "private-note", birthday: "1991-03-21", createdAt: old, lastLoginAt: now, marketingConsent: true } });
    const foreign = await prisma.customerAccount.create({ data: { restaurantId: b.id, phone: dormant.phone, name: "foreign-secret" } });
    const fresh = await prisma.customerAccount.create({ data: { restaurantId: a.id, phone: "09120000002", name: "عضو جدید", createdAt: now, lastLoginAt: old } });
    const recent = await prisma.customerAccount.create({ data: { restaurantId: a.id, phone: "09120000003", name: "خریدار اخیر", createdAt: old, lastLoginAt: old } });
    const inactive = await prisma.customerAccount.create({ data: { restaurantId: a.id, phone: "09120000004", name: "غیرفعال", isActive: false, createdAt: old, marketingConsent: true } });
    type Purchase = { rid?: string; cid?: string | null; phone?: string; total?: number; subtotal?: number; discount?: number; paid?: number | null; at?: Date; currency?: string; status?: "COMPLETED" | "CANCELLED" | "REJECTED" | "DRAFT"; paymentStatus?: "SUCCEEDED" | "FAILED" | "REFUNDED"; itemId?: string; qty?: number };
    async function purchase(input: Purchase = {}) {
      const rid = input.rid ?? a.id, total = input.total ?? 100000, at = input.at ?? old;
      return prisma.order.create({ data: {
        restaurantId: rid, customerAccountId: input.cid === undefined ? dormant.id : input.cid, customerPhone: input.phone ?? dormant.phone,
        orderNumber: ++sequence, status: input.status ?? "COMPLETED", createdAt: at,
        subtotalInCents: input.subtotal ?? total, discountInCents: input.discount ?? 0, totalInCents: total,
        payments: input.paid === null ? undefined : { create: { restaurantId: rid, currency: input.currency ?? "TOMAN", provider: "MANUAL", status: input.paymentStatus ?? "SUCCEEDED", amountInCents: input.paid ?? total, paidAt: at, createdAt: at } },
        items: input.itemId ? { create: { menuItemId: input.itemId, itemNameSnapshot: input.itemId === coffee.id ? "قهوه زمان سفارش" : "آبمیوه", quantity: input.qty ?? 1, unitPriceInCents: 100000, totalPriceInCents: 100000 * (input.qty ?? 1) } } : undefined,
      } });
    }
    async function reward(customerId: string, extra: Record<string, unknown> = {}) {
      return prisma.customerReward.create({ data: { restaurantId: a.id, customerId, sourceKey: `test:${randomUUID()}`, title: "هدیه", kind: "FIXED", value: 5000, currency: "TOMAN", createdAt: old, expiresAt: new Date(now.valueOf() + 86_400_000), ...extra } });
    }
    await purchase({ itemId: coffee.id, qty: 2 });
    await purchase({ cid: null, phone: "+۹۸ ۹۱۲۰۰۰۰۰۰۱", total: 200000, itemId: coffee.id, qty: 1 });
    const redeemedOrder = await purchase({ subtotal: 130000, discount: 30000, itemId: juice.id });
    await reward(dormant.id, { status: "REDEEMED", orderId: redeemedOrder.id });
    const zero = await purchase({ subtotal: 50000, discount: 50000, total: 0, at: now });
    await reward(dormant.id, { status: "REDEEMED", orderId: zero.id });
    const partial = await purchase({ subtotal: 110000, discount: 10000, paid: 25000 });
    await reward(dormant.id, { status: "REDEEMED", orderId: partial.id });
    const pending = await purchase({ subtotal: 200000, total: 150000, discount: 50000, paid: null, at: now });
    await reward(dormant.id, { status: "REDEEMED", orderId: pending.id });
    for (const fields of [{ status: "CANCELLED" }, { status: "REJECTED" }, { status: "DRAFT" }, { paymentStatus: "FAILED" }, { paymentStatus: "REFUNDED" }, { currency: "USD" }]) await purchase({ total: 999999, at: now, ...fields } as Purchase);
    await purchase({ cid: recent.id, phone: recent.phone, total: 50000, at: now });
    await purchase({ cid: inactive.id, phone: inactive.phone, total: 10000 });
    await purchase({ cid: inactive.id, phone: inactive.phone, total: 10000 });
    await purchase({ rid: b.id, cid: foreign.id, total: 9000000 });
    const issued = await reward(dormant.id);
    await reward(dormant.id, { expiresAt: old });
    await reward(dormant.id, { currency: "USD" });
    await reward(dormant.id, { kind: "FREE_ITEM", freeItemId: juice.id });
    await prisma.menuItem.update({ where: { id: juice.id }, data: { isAvailable: false } });
    const coupon = await prisma.customerCoupon.create({ data: { restaurantId: a.id, code: "OFF", title: "off", value: 1000, kind: "FIXED", currency: "TOMAN", isActive: false, expiresAt: new Date(now.valueOf() + 86_400_000) } });
    await reward(dormant.id, { couponId: coupon.id });
    const query = { restaurantId: a.id, currency: a.currency, loyalty };
    await t.test("paid metrics include normalized guest phone and partial receipts, never failed/canceled/foreign currency", async () => {
      const report = await getCustomerInsights(query, now);
      assert.equal(report.summary.total, 4); assert.equal(report.summary.memberRevenue, BigInt(495000));
      assert.equal(report.summary.buyers, 3); assert.equal(report.summary.repeatBuyers, 2); assert.equal(report.returnRate, 66.7);
      const c = report.customers.find((row) => row.id === dormant.id)!;
      assert.equal(c.paidOrders, 4); assert.equal(c.totalPaid, BigInt(425000)); assert.equal(c.averagePurchase, BigInt(106250));
      assert.equal(c.lastPurchaseAt?.toISOString(), old.toISOString()); assert.equal(c.unusedRewards, 1);
    });
    await t.test("discount costs/redemptions require fully settled current-currency linked reward; zero gift counts but no revenue", async () => {
      const { summary } = await getCustomerInsights(query, now);
      assert.equal(summary.redeemedRewards, 2); assert.equal(summary.discountCost, BigInt(80000));
    });
    await t.test("dormancy follows paid purchase, not login; never-buyers and inactive members are excluded", async () => {
      const report = await getCustomerInsights({ ...query, segment: "dormant" }, now);
      assert.deepEqual(report.customers.map((c) => c.id), [dormant.id]);
      assert.equal(report.summary.dormant, 1);
    });
    await t.test("new, configurable VIP, unused, inactive and consented filters are consistent", async () => {
      for (const [segment, id] of [["new", fresh.id], ["vip", dormant.id], ["unused", dormant.id], ["inactive", inactive.id], ["consented", dormant.id]]) {
        const report = await getCustomerInsights({ ...query, segment }, now); assert.deepEqual(report.customers.map((c) => c.id), [id]);
      }
      assert.equal((await getCustomerInsights({ ...query, loyalty: { ...loyalty, vipOrders: 10 }, segment: "vip" }, now)).customers.length, 0);
      const historical = await getLoyaltyCustomers({ restaurantId: a.id, currency: a.currency, search: dormant.phone, page: 1, tierSettings: loyalty });
      assert.equal(historical.customers[0].tier, "VIP"); assert.equal(historical.summary.vipCustomers, 1);
    });
    await t.test("literal search, Persian phone and partial tags stay scoped; unknown segment and page are safe", async () => {
      for (const search of ["۰۹۱۲۰۰۰۰۰۰۱", "ثابت", "قهوه"]) assert.deepEqual((await getCustomerInsights({ ...query, search }, now)).customers.map((c) => c.id), [dormant.id]);
      for (const search of ["%", "' OR 1=1 --", "foreign-secret"]) assert.equal((await getCustomerInsights({ ...query, search }, now)).summary.filtered, 0);
      const safe = await getCustomerInsights({ ...query, segment: "invalid", page: Infinity }, now); assert.equal(safe.segment, "all"); assert.equal(safe.page, 1);
      const isolated = await getCustomerInsights({ ...query, restaurantId: b.id }, now); assert.equal(isolated.summary.total, 1); assert.equal(isolated.summary.memberRevenue, BigInt(9000000));
      assert.equal(await getCustomerPurchaseProfile({ ...query, customerId: foreign.id }, now), null);
      await assert.rejects(() => getCustomerInsights({ ...query, restaurantId: "" }, now));
    });
    await t.test("favorites use paid orders/quantity and frozen names; reports never alter rewards/points", async () => {
      const before = await prisma.customerPointEntry.count({ where: { restaurantId: a.id } });
      const profile = await getCustomerPurchaseProfile({ ...query, customerId: dormant.id }, now);
      assert.equal(profile?.favorites[0].name, "قهوه زمان سفارش"); assert.equal(profile?.favorites[0].quantity, BigInt(3)); assert.equal(profile?.favorites[0].orders, 2);
      assert.equal(profile?.favorites[1].name, "آبمیوه"); assert.equal(profile?.recentOrders.length, 9);
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: a.id } }), before);
      assert.equal((await prisma.customerReward.findUnique({ where: { id: issued.id } }))?.status, "ISSUED");
    });
    await t.test("profile update is tenant-scoped and preserves SMS consent/verification; audit failure rolls back", async () => {
      const profile = customerProfileSchema.parse({ id: fresh.id, name: "نام تازه", notes: "یادداشت خصوصی", tags: "ثابت،قهوه،ثابت", birthday: "1991-03-21", isActive: true });
      assert.equal(await updateOwnerCustomerProfile({ restaurantId: a.id, actorUserId: actor.id, profile }), true);
      let saved = await prisma.customerAccount.findUniqueOrThrow({ where: { id: fresh.id } });
      assert.deepEqual(saved.tags, ["ثابت", "قهوه"]); assert.equal(saved.notes, "یادداشت خصوصی"); assert.equal(saved.marketingConsent, false); assert.equal(saved.phoneVerifiedAt, null);
      assert.equal(await updateOwnerCustomerProfile({ restaurantId: b.id, actorUserId: actor.id, profile: { ...profile, notes: "foreign overwrite" } }), false);
      await assert.rejects(() => updateOwnerCustomerProfile({ restaurantId: a.id, actorUserId: "missing-user", profile: { ...profile, notes: "must rollback" } }));
      saved = await prisma.customerAccount.findUniqueOrThrow({ where: { id: fresh.id } }); assert.equal(saved.notes, "یادداشت خصوصی");
      assert.equal(await prisma.auditLog.count({ where: { restaurantId: a.id, entityId: fresh.id, action: "customer.profile_updated" } }), 1);
    });
    await t.test("internal notes/tags never leak to public club response", async () => {
      const customer = await prisma.customerAccount.findUniqueOrThrow({ where: { id: fresh.id } });
      const data = await getCustomerClubData(a, customer);
      assert.equal("notes" in data.customer!, false); assert.equal("tags" in data.customer!, false);
      assert.equal(JSON.stringify(data).includes("یادداشت خصوصی"), false);
    });
    await t.test("refund/cancellation changes paid reports immediately without ledger writes; unused expiry is live", async () => {
      await prisma.payment.updateMany({ where: { restaurantId: a.id, orderId: redeemedOrder.id }, data: { status: "REFUNDED" } });
      let report = await getCustomerInsights(query, now);
      assert.equal(report.summary.memberRevenue, BigInt(395000)); assert.equal(report.summary.discountCost, BigInt(50000)); assert.equal(report.summary.redeemedRewards, 1);
      await prisma.order.updateMany({ where: { id: zero.id, restaurantId: a.id }, data: { status: "CANCELLED" } });
      await prisma.customerReward.updateMany({ where: { id: issued.id, restaurantId: a.id }, data: { expiresAt: old } });
      report = await getCustomerInsights(query, now);
      assert.equal(report.summary.redeemedRewards, 0); assert.equal(report.summary.discountCost, BigInt(0)); assert.equal(report.summary.unused, 0);
    });
    await t.test("pagination is deterministic and clamps invalid/oversized page requests", async () => {
      await prisma.customerAccount.createMany({ data: Array.from({ length: 24 }, (_, i) => ({ restaurantId: a.id, phone: `0913${String(i).padStart(7, "0")}`, createdAt: now })) });
      const first = await getCustomerInsights(query, now), second = await getCustomerInsights({ ...query, page: 999 }, now);
      assert.equal(first.customers.length, 20); assert.equal(second.customers.length, 8); assert.equal(second.page, 2); assert.equal(second.pages, 2);
      assert.equal(new Set([...first.customers, ...second.customers].map((c) => c.id)).size, 28);
      assert.equal((await getCustomerInsights({ ...query, page: -100 }, now)).page, 1);
    });
    await prisma.user.delete({ where: { id: actor.id } });
  } finally {
    if (restaurants.length) {
      await prisma.auditLog.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.order.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.customerReward.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.restaurant.deleteMany({ where: { id: { in: restaurants }, name: marker } });
    }
    await prisma.user.deleteMany({ where: { email: `${marker}@example.invalid` } });
    await prisma.$disconnect();
  }
});
