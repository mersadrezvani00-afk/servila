import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { customerLoyaltySettings } from "./customer-account-options";
import { attachCustomerReward, claimCustomerReward, getCustomerClubData, prepareCustomerDiscount } from "./customer-club";

test("loyalty ledger: append-only adjustments, frozen rules and reward lifecycle", { skip: process.env.CUSTOMER_ACCOUNT_DB_TESTS !== "1" }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.match(url.pathname, /test/i, "Use a disposable test database, not application data");
  const marker = `loyalty-ledger-${randomUUID()}`;
  const restaurants: string[] = [];
  try {
    const config = customerLoyaltySettings({ enabled: true, pointsUnit: 10_000, rewardPoints: 10, rewardAmount: 20_000, minSpend: 0 });
    const a = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-a`, currency: "TOMAN", loyaltySettings: config } });
    const b = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-b`, currency: "TOMAN", loyaltySettings: config } });
    restaurants.push(a.id, b.id);
    const customer = await prisma.customerAccount.create({ data: { restaurantId: a.id, phone: "09120000001" } });
    const foreign = await prisma.customerAccount.create({ data: { restaurantId: b.id, phone: customer.phone } });
    const order = await prisma.order.create({ data: { restaurantId: a.id, customerAccountId: customer.id, orderNumber: 1, subtotalInCents: 100_000, totalInCents: 100_000, payments: { create: { restaurantId: a.id, currency: "TOMAN", provider: "CASH", amountInCents: 100_000, status: "SUCCEEDED" } } } });
    const payment = await prisma.payment.findFirstOrThrow({ where: { restaurantId: a.id, orderId: order.id } });

    await t.test("concurrent reads accrue once, reject mixed tenant contexts and append reversals", async () => {
      await Promise.all([getCustomerClubData(a, customer), getCustomerClubData(a, customer)]);
      const original = await prisma.customerPointEntry.findFirstOrThrow({ where: { restaurantId: a.id, customerId: customer.id, orderId: order.id } });
      assert.equal(original.points, 10);
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: a.id, customerId: customer.id } }), 1);
      await assert.rejects(() => getCustomerClubData(b, customer));
      await assert.rejects(() => claimCustomerReward(b, customer, "POINTS", ""));
      assert.equal((await getCustomerClubData(b, foreign)).points, 0);
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } });
      assert.equal((await getCustomerClubData(a, customer)).points, 0);
      assert.deepEqual(await prisma.customerPointEntry.findUniqueOrThrow({ where: { id: original.id } }), original);
      const reversal = await prisma.customerPointEntry.findFirstOrThrow({ where: { restaurantId: a.id, customerId: customer.id, entryType: "REVERSAL" } });
      assert.equal(reversal.points, -10);
      await getCustomerClubData(a, customer);
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: a.id, customerId: customer.id } }), 2);
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "SUCCEEDED", amountInCents: 50_000 } });
      assert.equal((await getCustomerClubData(a, customer)).points, 5);
      await prisma.payment.update({ where: { id: payment.id }, data: { amountInCents: 100_000 } });
      assert.equal((await getCustomerClubData(a, customer)).points, 10);
      assert.deepEqual(await prisma.customerPointEntry.findUniqueOrThrow({ where: { id: reversal.id } }), reversal);
    });

    await t.test("claim, spend, full refund, restore and expiry have independent history", async () => {
      await claimCustomerReward(a, customer, "POINTS", "");
      const reward = await prisma.customerReward.findFirstOrThrow({ where: { restaurantId: a.id, customerId: customer.id } });
      const redeem = () => prisma.$transaction(async (tx) => {
        const discount = await prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: customer.id, rewardId: reward.id, currency: "TOMAN", subtotal: 100_000 });
        await attachCustomerReward(tx, a.id, reward.id, order.id);
        return discount;
      });
      const redemptions = await Promise.allSettled([redeem(), redeem()]);
      assert.equal(redemptions.filter((r) => r.status === "fulfilled").length, 1);
      const issued = await prisma.customerRewardEvent.findFirstOrThrow({ where: { restaurantId: a.id, rewardId: reward.id, eventType: "ISSUED" } });
      await prisma.payment.update({ where: { id: payment.id }, data: { status: "REFUNDED" } });
      const afterRefund = await getCustomerClubData(a, customer);
      assert.equal(afterRefund.points, -10);
      assert.equal((await prisma.customerReward.findUniqueOrThrow({ where: { id: reward.id } })).status, "ISSUED");
      await assert.rejects(() => prisma.$transaction((tx) => prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: customer.id, rewardId: reward.id, currency: "TOMAN", subtotal: 100_000 })));
      await prisma.customerReward.update({ where: { id: reward.id }, data: { expiresAt: new Date(Date.now() - 1_000) } });
      assert.equal((await getCustomerClubData(a, customer)).points, 0);
      await getCustomerClubData(a, customer);
      assert.deepEqual(await prisma.customerRewardEvent.findUniqueOrThrow({ where: { id: issued.id } }), issued);
      assert.deepEqual((await prisma.customerRewardEvent.findMany({ where: { restaurantId: a.id, rewardId: reward.id }, orderBy: { sequence: "asc" } })).map((e) => e.eventType), ["ISSUED", "REDEEMED", "ATTACHED", "RESTORED", "EXPIRED"]);
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: a.id, customerId: customer.id, sourceKey: `release:${reward.id}` } }), 1);
      await assert.rejects(() => prisma.customerRewardEvent.create({ data: { restaurantId: b.id, customerId: foreign.id, rewardId: reward.id, eventType: "BAD", status: "ISSUED", sequence: 99 } }));
    });

    await t.test("visit-based accrual freezes each order and issues capped percentage rewards", async () => {
      const visitConfig = customerLoyaltySettings({ ...config, accrualMode: "VISIT", minVisitSpend: 50_000, rewardPoints: 1, rewardKind: "PERCENT", rewardPercent: 20, rewardMaxDiscount: 15_000 });
      const visitRestaurant = { ...a, loyaltySettings: visitConfig };
      await prisma.restaurant.update({ where: { id: a.id }, data: { loyaltySettings: visitConfig } });
      const visitOrder = await prisma.order.create({ data: { restaurantId: a.id, customerAccountId: customer.id, orderNumber: 2, totalInCents: 200_000, subtotalInCents: 200_000, payments: { create: { restaurantId: a.id, currency: "TOMAN", provider: "CASH", amountInCents: 100_000, status: "SUCCEEDED" } } } });
      assert.equal((await getCustomerClubData(visitRestaurant, customer)).points, 1);
      await prisma.payment.create({ data: { restaurantId: a.id, orderId: visitOrder.id, currency: "TOMAN", provider: "CASH", amountInCents: 100_000, status: "SUCCEEDED" } });
      assert.equal((await getCustomerClubData(visitRestaurant, customer)).points, 1);
      await claimCustomerReward(visitRestaurant, customer, "POINTS", "");
      const percent = await prisma.customerReward.findFirstOrThrow({ where: { restaurantId: a.id, customerId: customer.id, kind: "PERCENT" } });
      assert.equal(percent.value, 20);
      assert.equal(percent.maxDiscountInCents, 15_000);
      const discount = await prisma.$transaction(async (tx) => {
        const amount = await prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: customer.id, rewardId: percent.id, currency: "TOMAN", subtotal: 200_000 });
        await attachCustomerReward(tx, a.id, percent.id, visitOrder.id);
        return amount;
      });
      assert.equal(discount, 15_000);
      await prisma.restaurant.update({ where: { id: a.id }, data: { loyaltySettings: config } });
      assert.equal((await getCustomerClubData(a, customer)).points, 0, "Existing visit order must not gain spend-based points");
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
