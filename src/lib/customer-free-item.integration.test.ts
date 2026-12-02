import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { customerLoyaltySettings } from "./customer-account-options";
import { claimCustomerReward, getCustomerClubData, prepareCustomerDiscount, attachCustomerReward } from "./customer-club";
import { priceModifierOrder } from "./menu-modifier-orders";
import { settleZeroLoyaltyOrder } from "./customer-loyalty-settlement";

test("free-item loyalty: catalog scoping, atomic redemption and zero settlement", { skip: process.env.CUSTOMER_ACCOUNT_DB_TESTS !== "1" }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.match(url.pathname, /test/i, "Use a disposable database, never production data");
  const marker = `free-reward-${randomUUID()}`;
  const restaurants: string[] = [];
  try {
    const a = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-a`, currency: "TOMAN" } });
    const b = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-b`, currency: "TOMAN" } });
    restaurants.push(a.id, b.id);
    const category = await prisma.category.create({ data: { restaurantId: a.id, name: "آزمایش", slug: "test" } });
    const foreignCategory = await prisma.category.create({ data: { restaurantId: b.id, name: "آزمایش", slug: "test" } });
    const ids = { size: randomUUID(), small: randomUUID(), large: randomUUID(), extras: randomUUID(), milk: randomUUID() };
    const drink = await prisma.menuItem.create({ data: { restaurantId: a.id, categoryId: category.id, name: "نوشیدنی هدیه", slug: "drink", priceInCents: 100_000, modifierGroups: [
      { id: ids.size, name: "سایز", minSelections: 1, maxSelections: 1, options: [{ id: ids.small, name: "کوچک", priceInCents: 0, isAvailable: true }, { id: ids.large, name: "بزرگ", priceInCents: 50_000, isAvailable: true }] },
      { id: ids.extras, name: "افزودنی", minSelections: 0, maxSelections: 1, options: [{ id: ids.milk, name: "شیر", priceInCents: 20_000, isAvailable: true }] },
    ] } });
    const foreignItem = await prisma.menuItem.create({ data: { restaurantId: b.id, categoryId: foreignCategory.id, name: "آیتم رستوران دیگر", slug: "other", priceInCents: 100_000 } });
    const customer = await prisma.customerAccount.create({ data: { restaurantId: a.id, phone: "09120000004", pointEntries: { create: { sourceKey: "fixture-opening", points: 10, entryType: "EARN", description: "test-only" } } } });
    const foreign = await prisma.customerAccount.create({ data: { restaurantId: b.id, phone: customer.phone } });
    const settings = customerLoyaltySettings({ enabled: true, accrualMode: "VISIT", rewardPoints: 10, rewardKind: "FREE_ITEM", rewardMenuItemId: drink.id, minSpend: 0 });
    await prisma.restaurant.update({ where: { id: a.id }, data: { loyaltySettings: settings } });
    const restaurant = { ...a, loyaltySettings: settings };
    const plain = [{ id: drink.id, quantity: 1, selections: [{ groupId: ids.size, optionId: ids.small }] }];

    await t.test("claim rejects another tenant or unavailable catalog item without spending points", async () => {
      await assert.rejects(() => claimCustomerReward({ ...restaurant, loyaltySettings: { ...settings, rewardMenuItemId: foreignItem.id } }, customer, "POINTS", ""));
      await prisma.menuItem.update({ where: { id: drink.id }, data: { isAvailable: false } });
      await assert.rejects(() => claimCustomerReward(restaurant, customer, "POINTS", ""));
      assert.equal((await getCustomerClubData(restaurant, customer)).points, 10);
      assert.equal((await getCustomerClubData(restaurant, customer)).rewardItem, null);
      await prisma.menuItem.update({ where: { id: drink.id }, data: { isAvailable: true } });
      await claimCustomerReward(restaurant, customer, "POINTS", "");
      assert.equal((await getCustomerClubData(restaurant, customer)).points, 0);
      await assert.rejects(() => claimCustomerReward(restaurant, customer, "POINTS", ""));
    });
    const reward = await prisma.customerReward.findFirstOrThrow({ where: { restaurantId: a.id, customerId: customer.id } });
    assert.equal(reward.kind, "FREE_ITEM");
    assert.equal(reward.freeItemId, drink.id);
    assert.equal(reward.freeItemNameSnapshot, drink.name);

    await t.test("missing/forged item, anonymous customer, foreign reward and changed base price fail closed", async () => {
      const base = { restaurantId: a.id, customerId: customer.id, rewardId: reward.id, currency: "TOMAN", subtotal: 100_000 };
      await assert.rejects(() => prisma.$transaction((tx) => prepareCustomerDiscount(tx, base)));
      await assert.rejects(() => prisma.$transaction((tx) => prepareCustomerDiscount(tx, { ...base, customerId: null })));
      await assert.rejects(() => prisma.$transaction((tx) => prepareCustomerDiscount(tx, { ...base, restaurantId: b.id, customerId: foreign.id })));
      await assert.rejects(() => prisma.$transaction((tx) => prepareCustomerDiscount(tx, { ...base, pricingLines: [{ menuItemId: drink.id, quantity: 1, unitPriceInCents: 100_000, basePriceInCents: 99_999 }] })));
      assert.equal((await prisma.customerReward.findUniqueOrThrow({ where: { id: reward.id } })).status, "ISSUED");
    });

    await t.test("exactly one base-price unit is discounted, additions and second units remain payable", async () => {
      const capped = await prisma.customerReward.create({ data: { restaurantId: a.id, customerId: customer.id, sourceKey: "fixture-capped", title: "هدیه با سقف", kind: "FREE_ITEM", value: 0, freeItemId: drink.id, currency: "TOMAN", maxDiscountInCents: 80_000, expiresAt: new Date(Date.now() + 86_400_000) } });
      await prisma.$transaction(async (tx) => {
        const priced = await priceModifierOrder(tx, a.id, [{ id: drink.id, quantity: 2, selections: [{ groupId: ids.size, optionId: ids.large }, { groupId: ids.extras, optionId: ids.milk }] }]);
        assert.equal(priced.subtotalInCents, 340_000);
        const discount = await prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: customer.id, rewardId: capped.id, currency: "TOMAN", subtotal: priced.subtotalInCents, pricingLines: priced.pricingLines });
        assert.equal(discount, 80_000);
        const order = await tx.order.create({ data: { restaurantId: a.id, currency: a.currency, customerAccountId: customer.id, orderNumber: 1, subtotalInCents: priced.subtotalInCents, discountInCents: discount, totalInCents: priced.subtotalInCents - discount, items: { create: priced.orderItems } } });
        await attachCustomerReward(tx, a.id, capped.id, order.id);
        await assert.rejects(() => settleZeroLoyaltyOrder(tx, { restaurantId: a.id, orderId: order.id, currency: "TOMAN", source: "POS", method: "CASH" }));
      });
    });

    let zeroOrderId = "";
    await t.test("concurrent redemption succeeds once; free public order has one zero manual payment and no accrual", async () => {
      const redeem = () => prisma.$transaction(async (tx) => {
        const priced = await priceModifierOrder(tx, a.id, plain);
        const discount = await prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: customer.id, rewardId: reward.id, currency: "TOMAN", subtotal: priced.subtotalInCents, pricingLines: priced.pricingLines });
        assert.equal(discount, 100_000);
        const order = await tx.order.create({ data: { restaurantId: a.id, customerAccountId: customer.id, orderNumber: 2, subtotalInCents: priced.subtotalInCents, discountInCents: discount, totalInCents: 0, items: { create: priced.orderItems } } });
        await attachCustomerReward(tx, a.id, reward.id, order.id);
        const input = { restaurantId: a.id, orderId: order.id, currency: "TOMAN", source: "PUBLIC" as const, method: "ONLINE" as const };
        await assert.rejects(() => settleZeroLoyaltyOrder(tx, input));
        await tx.order.update({ where: { id: order.id }, data: { currency: a.currency } });
        const first = await settleZeroLoyaltyOrder(tx, input);
        const again = await settleZeroLoyaltyOrder(tx, input);
        assert.equal(first.id, again.id);
        return order.id;
      });
      const outcomes = await Promise.allSettled([redeem(), redeem()]);
      assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
      zeroOrderId = (outcomes.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<string>).value;
      const payments = await prisma.payment.findMany({ where: { restaurantId: a.id, orderId: zeroOrderId } });
      assert.equal(payments.length, 1);
      assert.equal(payments[0].provider, "MANUAL");
      assert.equal(payments[0].status, "SUCCEEDED");
      assert.equal(payments[0].amountInCents, 0);
      assert.match(payments[0].providerPaymentId!, /^loyalty:public:ONLINE:/);
      assert.ok(payments[0].paidAt);
      assert.equal(await prisma.auditLog.count({ where: { restaurantId: a.id, entityId: payments[0].id, action: "loyalty.zero_balance_settled" } }), 1);
      assert.equal((await getCustomerClubData(restaurant, customer)).paidOrders, 0);
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: a.id, customerId: customer.id, orderId: zeroOrderId } }), 0);
    });

    await t.test("cancel restores the reward and POS zero redemption stays non-cash", async () => {
      await prisma.order.update({ where: { id: zeroOrderId }, data: { status: "CANCELLED" } });
      await getCustomerClubData(restaurant, customer);
      assert.equal((await prisma.customerReward.findUniqueOrThrow({ where: { id: reward.id } })).status, "ISSUED");
      await prisma.$transaction(async (tx) => {
        const priced = await priceModifierOrder(tx, a.id, plain);
        const discount = await prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: customer.id, rewardId: reward.id, currency: "TOMAN", subtotal: priced.subtotalInCents, pricingLines: priced.pricingLines });
        const order = await tx.order.create({ data: { restaurantId: a.id, currency: a.currency, customerAccountId: customer.id, orderNumber: 3, subtotalInCents: priced.subtotalInCents, discountInCents: discount, totalInCents: 0, items: { create: priced.orderItems } } });
        await attachCustomerReward(tx, a.id, reward.id, order.id);
        const payment = await settleZeroLoyaltyOrder(tx, { restaurantId: a.id, orderId: order.id, currency: "TOMAN", source: "POS", method: "UNPAID" });
        assert.match(payment.providerPaymentId!, /^pos:loyalty:UNPAID:/);
        assert.equal(payment.provider, "MANUAL");
      });
      const events = await prisma.customerRewardEvent.findMany({ where: { restaurantId: a.id, rewardId: reward.id }, orderBy: { sequence: "asc" } });
      assert.deepEqual(events.map((e) => e.eventType), ["ISSUED", "REDEEMED", "ATTACHED", "RESTORED", "REDEEMED", "ATTACHED"]);
    });

    await t.test("expired rewards, foreign zero orders and unbacked zero totals are rejected", async () => {
      const expired = await prisma.customerReward.create({ data: { restaurantId: a.id, customerId: customer.id, sourceKey: "fixture-expired", title: "منقضی", kind: "FREE_ITEM", value: 0, freeItemId: drink.id, currency: "TOMAN", expiresAt: new Date(Date.now() - 1_000) } });
      await assert.rejects(() => prisma.$transaction(async (tx) => {
        const priced = await priceModifierOrder(tx, a.id, plain);
        await prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: customer.id, rewardId: expired.id, currency: "TOMAN", subtotal: priced.subtotalInCents, pricingLines: priced.pricingLines });
      }));
      const unbacked = await prisma.order.create({ data: { restaurantId: a.id, currency: a.currency, customerAccountId: customer.id, orderNumber: 4, subtotalInCents: 100_000, discountInCents: 100_000, totalInCents: 0 } });
      for (const restaurantId of [a.id, b.id]) await assert.rejects(() => prisma.$transaction((tx) => settleZeroLoyaltyOrder(tx, { restaurantId, orderId: unbacked.id, currency: "TOMAN", source: "POS", method: "CASH" })));
      assert.equal(await prisma.payment.count({ where: { orderId: unbacked.id } }), 0);
    });

    await t.test("full fixed/percentage rewards use the same zero settlement without fake collected revenue", async () => {
      for (const [index, kind] of ["FIXED", "PERCENT"].entries()) {
        const full = await prisma.customerReward.create({ data: { restaurantId: a.id, customerId: customer.id, sourceKey: `fixture-full-${kind}`, title: "پاداش کامل", kind, value: kind === "PERCENT" ? 100 : 100_000, maxDiscountInCents: 100_000, currency: "TOMAN", expiresAt: new Date(Date.now() + 86_400_000) } });
        await prisma.$transaction(async (tx) => {
          const discount = await prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: customer.id, rewardId: full.id, currency: "TOMAN", subtotal: 100_000 });
          assert.equal(discount, 100_000);
          const order = await tx.order.create({ data: { restaurantId: a.id, currency: a.currency, customerAccountId: customer.id, orderNumber: 5 + index, subtotalInCents: 100_000, discountInCents: discount, totalInCents: 0 } });
          await attachCustomerReward(tx, a.id, full.id, order.id);
          await assert.rejects(() => settleZeroLoyaltyOrder(tx, { restaurantId: a.id, orderId: order.id, currency: "IRR", source: "PUBLIC", method: "ONLINE" }));
          const payment = await settleZeroLoyaltyOrder(tx, { restaurantId: a.id, orderId: order.id, currency: "TOMAN", source: "PUBLIC", method: "ONLINE" });
          assert.equal(payment.amountInCents, 0);
          assert.equal(payment.provider, "MANUAL");
        });
      }
    });

    await t.test("deleted or inactive menu item cannot be redeemed, historical name survives", async () => {
      const saved = await prisma.customerReward.create({ data: { restaurantId: a.id, customerId: customer.id, sourceKey: "fixture-deleted", title: "هدیه", kind: "FREE_ITEM", value: 0, freeItemId: drink.id, freeItemNameSnapshot: drink.name, currency: "TOMAN", expiresAt: new Date(Date.now() + 86_400_000) } });
      const input = { restaurantId: a.id, customerId: customer.id, rewardId: saved.id, currency: "TOMAN", subtotal: 100_000, pricingLines: [{ menuItemId: drink.id, quantity: 1, unitPriceInCents: 100_000, basePriceInCents: 100_000 }] };
      await prisma.category.update({ where: { id: category.id }, data: { isActive: false } });
      await assert.rejects(() => prisma.$transaction((tx) => prepareCustomerDiscount(tx, input)));
      await prisma.menuItem.delete({ where: { id: drink.id } });
      await assert.rejects(() => prisma.$transaction((tx) => prepareCustomerDiscount(tx, input)));
      assert.equal((await prisma.customerReward.findUniqueOrThrow({ where: { id: saved.id } })).freeItemNameSnapshot, drink.name);
    });
  } finally {
    if (restaurants.length) {
      await prisma.order.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.customerReward.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.restaurant.deleteMany({ where: { id: { in: restaurants }, name: marker } });
    }
    await prisma.$disconnect();
  }
});
