import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { isSubscriptionActive, planEntitlementWhere } from "./subscriptions";
import { getRestaurantAnalytics } from "./restaurant-analytics";
import { accountRoles, accountingBookInput, postAccountingMonth, saveAccountingBook } from "./branch-accounting";

test(
  "free plan, expiration, methods, purpose and deposit reconciliation",
  { skip: process.env.OPERATIONS_DB_TESTS !== "1" },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.equal(url.host, "127.0.0.1:15432");
    assert.match(url.pathname, /test$/);
    const slug = "finance-" + randomUUID();
    const owner = await prisma.user.create({ data: { email: slug + "@example.invalid" } });
    const r = await prisma.restaurant.create({
      data: { name: slug, slug, currency: "TOMAN", timezone: "Asia/Tehran", locale: "fa-IR" },
    });
    const restaurantId = r.id;
    const plan = await prisma.subscriptionPlan.create({
      data: {
        slug,
        name: slug,
        currency: "TOMAN",
        priceInCents: 0,
        interval: "MONTHLY",
        maxMenuItems: 25,
        publiclyListed: true,
        allowOrdering: false,
      },
    });
    const now = new Date(),
      past = new Date(now.getTime() - 3600000),
      future = new Date(now.getTime() + 3600000);
    try {
      await prisma.restaurantUser.create({ data: { restaurantId, userId: owner.id, role: "RESTAURANT_OWNER" } });
      await t.test("display and feature filters agree on expiry and past due", async () => {
        for (const [status, end, trialEndsAt, active] of [
          ["ACTIVE", past, null, false],
          ["ACTIVE", future, null, true],
          ["PAST_DUE", future, null, false],
          ["TRIALING", future, past, false],
          ["TRIALING", future, future, true],
          ["TRIALING", past, null, false],
        ] as const) {
          const row = await prisma.subscription.create({
            data: {
              restaurantId,
              planId: plan.id,
              currentPeriodStart: new Date(0),
              currentPeriodEnd: end,
              status,
              trialEndsAt,
            },
          });
          assert.equal(isSubscriptionActive(row), active);
          assert.equal(
            Boolean(await prisma.subscription.findFirst({ where: { id: row.id, ...planEntitlementWhere(now) } })),
            active,
          );
          await prisma.subscription.delete({ where: { id: row.id } });
        }
      });
      await t.test("free plan picks a subset without deleting items or creating a payment", async () => {
        const { activateFreePlan, selectedForPlan } = await import("./free-plan");
        const category = await prisma.category.create({ data: { restaurantId, name: "آزمون", slug: "test" } });
        const items = await Promise.all(
          Array.from({ length: 40 }, (_, i) =>
            prisma.menuItem.create({
              data: { restaurantId, categoryId: category.id, name: "Item " + i, slug: "item-" + i, priceInCents: 1000 },
            }),
          ),
        );
        const input = {
          restaurantId,
          planId: plan.id,
          actorUserId: owner.id,
          itemIds: items.slice(5, 30).map((row) => row.id),
          tableIds: [],
        };
        await assert.rejects(activateFreePlan({ ...input, itemIds: items.map((row) => row.id) }));
        await assert.rejects(activateFreePlan({ ...input, itemIds: ["stranger"] }));
        await Promise.all([activateFreePlan(input), activateFreePlan(input)]);
        const active = await prisma.subscription.findMany({ where: { restaurantId, ...planEntitlementWhere() } });
        assert.equal(active.length, 1);
        assert.deepEqual(
          selectedForPlan(items, active[0].selection, "items", 25).map((x) => x.id),
          input.itemIds,
        );
        assert.equal(selectedForPlan(items, null, "items", 150).length, 40);
        const { priceModifierOrder } = await import("./menu-modifier-orders");
        await assert.rejects(
          prisma.$transaction((tx) =>
            priceModifierOrder(tx, restaurantId, [{ id: items[0].id, quantity: 1, selections: [] }]),
          ),
        );
        await prisma.subscription.update({ where: { id: active[0].id }, data: { status: "CANCELLED" } });
        const upgrade = await prisma.subscription.create({
          data: { restaurantId, planId: plan.id, status: "ACTIVE", currentPeriodStart: past, currentPeriodEnd: future },
        });
        assert.equal(selectedForPlan(items, upgrade.selection, "items", 150).length, 40);
        assert.equal(await prisma.payment.count({ where: { restaurantId } }), 0);
        assert.equal(await prisma.menuItem.count({ where: { restaurantId } }), 40);
      });
      await t.test("wallet payment and next day refund stay on the right days", async () => {
        const customer = await prisma.customerAccount.create({ data: { restaurantId, phone: "09120000002" } });
        const wallet = await prisma.customerWallet.create({
          data: { restaurantId, customerId: customer.id, currency: "TOMAN" },
        });
        const day = new Date("2026-12-28T12:00Z"),
          tomorrow = new Date("2026-12-29T12:00Z");
        const order = await prisma.order.create({
          data: {
            restaurantId,
            orderNumber: 1,
            currency: "TOMAN",
            status: "CANCELLED",
            totalInCents: 60000,
            createdAt: day,
            customerAccountId: customer.id,
            payments: {
              create: {
                restaurantId,
                currency: "TOMAN",
                provider: "WALLET",
                paidAt: day,
                amountInCents: 60000,
                status: "REFUNDED",
              },
            },
          },
        });
        await prisma.walletLedger.create({
          data: {
            walletId: wallet.id,
            reference: "refund:" + order.id,
            delta: 60000,
            balanceAfter: BigInt(100000),
            createdAt: tomorrow,
          },
        });
        for (const [date, expected] of [
          [day, 60000],
          [tomorrow, -60000],
        ] as const) {
          const { revenue } = await getRestaurantAnalytics(restaurantId, "today", date);
          assert.equal(revenue.selected, expected);
          assert.equal(revenue.wallet, expected);
        }
        const result = await getRestaurantAnalytics(restaurantId, "month", day);
        assert.equal(result.periodRange.gte.toISOString(), "2026-12-21T20:30:00.000Z");
      });
      await t.test("Tehran midnight, leap Esfand and Nowruz", async () => {
        for (const [instant, start] of [
          ["2025-03-20T20:29:59Z", "2025-02-18T20:30:00.000Z"],
          ["2025-03-20T20:30:00Z", "2025-03-20T20:30:00.000Z"],
        ]) {
          const report = await getRestaurantAnalytics(restaurantId, "month", new Date(instant));
          assert.equal(report.periodRange.gte.toISOString(), start);
        }
      });
      await t.test("subscription, top-up, gift, deposit and order stay distinct", async () => {
        const { paymentPurpose } = await import("./payments/purpose");
        assert.equal(
          new Set(
            [
              { orderId: "o" },
              { subscriptionId: "s" },
              { reservationId: "r" },
              { walletPurchase: { kind: "TOP_UP" } },
              { walletPurchase: { kind: "GIFT" } },
            ].map((p) => paymentPurpose(p)),
          ).size,
          5,
        );
      });
      await t.test("apply to an open bill or record a refund once and post both to the ledger", async () => {
        const { settleDeposit } = await import("./deposit-settlement");
        const actorUserId = owner.id;
        const book = await saveAccountingBook(
          actorUserId,
          restaurantId,
          accountingBookInput.parse({
            name: slug,
            restaurantIds: [restaurantId],
            accounts: Object.fromEntries(
              Object.entries(accountRoles).map(([k, label], i) => [k, { label, code: String(i + 100) }]),
            ),
          }),
        );
        const { id: tableId } = await prisma.table.create({ data: { restaurantId, code: "T1", name: "میز یک" } });
        const order = await prisma.order.create({
          data: { restaurantId, tableId, orderNumber: 2, totalInCents: 120000, currency: "TOMAN", status: "ACCEPTED" },
        });
        await prisma.payment.create({
          data: {
            restaurantId,
            orderId: order.id,
            provider: "MANUAL",
            providerPaymentId: "pos:" + order.id,
            amountInCents: 120000,
            currency: "TOMAN",
            status: "PENDING",
          },
        });
        for (const apply of [true, false]) {
          const reservation = await prisma.reservation.create({
            data: {
              restaurantId,
              tableId,
              guestName: "مهمان",
              guestPhone: "09120000002",
              partySize: 1,
              startsAt: past,
              endsAt: future,
              blocksUntil: future,
              cancelUntil: past,
              deposit: 50000,
              currency: "TOMAN",
              paymentReview: !apply,
              status: apply ? "CHECKED_IN" : "CANCELLED",
              payment: {
                create: {
                  restaurantId,
                  currency: "TOMAN",
                  provider: "ZARINPAL",
                  amountInCents: 50000,
                  status: "SUCCEEDED",
                  paidAt: now,
                },
              },
            },
          });
          const input = {
            restaurantId,
            actorUserId,
            reservationId: reservation.id,
            orderNumber: apply ? 2 : null,
            reference: apply ? "" : "BANK-1234",
          };
          await assert.rejects(settleDeposit({ ...input, restaurantId: "another" }));
          if (!apply) await assert.rejects(settleDeposit({ ...input, orderNumber: 2 }));
          await settleDeposit(input);
          await assert.rejects(settleDeposit(input));
          assert.equal(
            (await prisma.reservation.findUniqueOrThrow({ where: { id: reservation.id } })).paymentReview,
            false,
          );
        }
        assert.equal(
          (await prisma.payment.findFirstOrThrow({ where: { orderId: order.id, status: "PENDING" } })).amountInCents,
          70000,
        );
        const { collectPosBill } = await import("./pos-bills");
        const collect = await prisma.$transaction((tx) =>
          collectPosBill(tx, { orderId: order.id, actorUserId, restaurantId, requestId: randomUUID(), method: "CASH" }),
        );
        assert.equal(collect.remaining, 0);
        assert.equal(
          (
            await prisma.payment.aggregate({
              where: { orderId: order.id, status: "SUCCEEDED" },
              _sum: { amountInCents: true },
            })
          )._sum.amountInCents,
          120000,
        );
        const month = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tehran" }).format(now).slice(0, 7);
        await postAccountingMonth(actorUserId, month, false);
        assert.equal((await postAccountingMonth(actorUserId, month, false)).count, 0);
        const ledger = await prisma.accountingJournal.findMany({ where: { bookId: book.id, sourceType: "deposit" } });
        assert.equal(ledger.length, 4);
        assert.equal(
          ledger.reduce((n, l) => n + (l.debit === "BANK" ? 1 : l.credit === "BANK" ? -1 : 0) * Number(l.amount), 0),
          50000,
        );
      });
    } finally {
      await prisma.accountingBook.deleteMany({ where: { ownerId: owner.id } });
      await prisma.restaurant.delete({ where: { id: restaurantId } });
      await prisma.subscriptionPlan.delete({ where: { id: plan.id } });
      await prisma.user.delete({ where: { id: owner.id } });
      await prisma.$disconnect();
    }
  },
);
