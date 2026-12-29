import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import { deviceExchange, registerLink, requestJob, reconcileJob } from "./device-jobs";
import { collectPosBill, withPosCollectionTransaction as tx } from "./pos-bills";
import { channelOrder } from "./channel-order";
import { channelExchange } from "./channel-exchange";

test("device jobs and external channel", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async (t) => {
  const db = new URL(process.env.DATABASE_URL!);
  assert.equal(db.host, "127.0.0.1:15432");
  assert.match(db.pathname, /test$/);
  const slug = "devices-" + randomUUID();
  const owner = await prisma.user.create({ data: { email: slug + "@example.invalid" } });
  const plan = await prisma.subscriptionPlan.create({
    data: { slug, name: slug, interval: "MONTHLY", priceInCents: 10, allowOrdering: true },
  });
  const branches = await Promise.all(
    [1, 2].map((n) =>
      prisma.restaurant.create({
        data: {
          name: slug + n,
          slug: slug + n,
          currency: "TOMAN",
          takeawayEnabled: true,
          timezone: "Asia/Tehran",
          users: { create: { userId: owner.id, role: "RESTAURANT_OWNER" } },
          subscriptions: {
            create: {
              planId: plan.id,
              status: "ACTIVE",
              currentPeriodStart: new Date(0),
              currentPeriodEnd: new Date("2099-01-01"),
            },
          },
        },
      }),
    ),
  );
  const [a, b] = branches;
  try {
    const link = (kind: string, categoryIds: string[] = []) =>
      tx((db) => registerLink(db, a.id, owner.id, { kind, label: "ایستگاه", categoryIds }));
    const poll = async (token: string) => {
      const response = await deviceExchange(token, { op: "poll" });
      return "job" in response ? response.job : null;
    };
    const [c, d] = await Promise.all(
      [a, b].map((r) => prisma.category.create({ data: { restaurantId: r.id, name: "چای", slug: "tea" } })),
    );
    const tea = await prisma.menuItem.create({
      data: { restaurantId: a.id, categoryId: c.id, slug: "black", name: "چای", priceInCents: 1200 },
    });
    const create = (orderNumber: number, extra = {}) =>
      prisma.order.create({
        data: {
          orderNumber,
          restaurantId: a.id,
          currency: "TOMAN",
          totalInCents: 1200,
          items: {
            create: [
              {
                quantity: 1,
                itemNameSnapshot: "چای",
                itemNotes: "کم‌رنگ",
                menuItemId: tea.id,
                unitPriceInCents: 1200,
                totalPriceInCents: 1200,
              },
              { quantity: 1, itemNameSnapshot: "کیک", unitPriceInCents: 0, totalPriceInCents: 0 },
            ],
          },
          ...extra,
        },
      });
    const k = await link("KITCHEN", [c.id]),
      terminal = await link("TERMINAL");
    const receipt = await link("RECEIPT");
    await t.test("station isolation, scheduled and offline orders, one claim per ticket", async () => {
      await assert.rejects(link("KITCHEN", [d.id]));
      await assert.rejects(poll("x".repeat(43)));
      await create(200, { idempotencyPayloadHash: "offline:manual" });
      const slot = await prisma.takeawaySlot.create({
        data: {
          restaurantId: a.id,
          timeZone: "Asia/Tehran",
          capacity: 4,
          kitchenReleaseAt: new Date("2099-01-01"),
          startsAt: new Date("2099-01-01T10:00:00Z"),
          endsAt: new Date("2099-01-01T11:00:00Z"),
        },
      });
      await create(201, {
        fulfillmentType: "TAKEAWAY",
        takeawaySlotId: slot.id,
        kitchenReleaseAt: slot.kitchenReleaseAt,
      });
      await create(202, { status: "CANCELLED" });
      assert.equal(await poll(k.token), null);
      for (let n = 1; n <= 100; n++) await create(n);
      const ids = new Set<string>();
      for (let n = 1; n <= 100; n++) {
        const j = await poll(k.token);
        assert.ok(j?.kind === "PRINT");
        assert.ok(j.lines.join(" ").includes("کم‌رنگ"));
        assert.ok(!j.lines.join(" ").includes("کیک"));
        ids.add(j.id);
      }
      assert.equal(ids.size, 100);
      assert.equal(await poll(k.token), null);
      const id = [...ids][0];
      const ack = { op: "result", id, status: "QUEUED" };
      await assert.rejects(deviceExchange(receipt.token, ack));
      await deviceExchange(k.token, ack);
      await deviceExchange(k.token, ack);
      await assert.rejects(deviceExchange(k.token, { ...ack, status: "REVIEW" }));
    });
    const bill = async (n: number, currency = "TOMAN") => {
      const order = await create(n, { currency });
      await prisma.payment.create({
        data: {
          restaurantId: a.id,
          orderId: order.id,
          provider: "MANUAL",
          amountInCents: 1200,
          currency,
          status: "PENDING",
          providerPaymentId: "pos:" + order.id,
        },
      });
      return order.id;
    };
    const send = (orderId: string, expectedRial = 12000, deviceId = terminal.id, rid = a.id) =>
      tx((db) => requestJob(db, rid, owner.id, { requestKey: randomUUID(), deviceId, orderId, expectedRial }));
    const reconcile = (id: string, paid = true, ref = "RRN-123") =>
      tx((db) => reconcileJob(db, a.id, owner.id, id, paid, ref));
    await t.test("terminal amount, claim, amount mismatch, approval and atomic confirmation", async () => {
      const orderId = await bill(301);
      await assert.rejects(send(orderId));
      await poll(terminal.token);
      await assert.rejects(send(orderId, 1200));
      await assert.rejects(send(orderId, 12000, terminal.id, b.id));
      const job = await send(orderId);
      await assert.rejects(send(orderId));
      await assert.rejects(send(await bill(304)));
      await assert.rejects(
        tx((db) =>
          collectPosBill(db, {
            restaurantId: a.id,
            actorUserId: owner.id,
            orderId,
            method: "CASH",
            requestId: randomUUID(),
          }),
        ),
      );
      const sales = await Promise.allSettled([poll(terminal.token), poll(terminal.token)]);
      assert.equal(
        sales.filter((s) => s.status === "fulfilled" && s.value?.kind === "SALE" && s.value.amountRial === 12000)
          .length,
        1,
      );
      assert.equal(await poll(terminal.token), null);
      await assert.rejects(reconcile(job.id, false));
      const ack = { op: "result", id: job.id, amountRial: 12000, status: "APPROVED", reference: "RRN-123" };
      await assert.rejects(deviceExchange(terminal.token, { ...ack, amountRial: 1200 }));
      await assert.rejects(deviceExchange(terminal.token, { ...ack, reference: "" }));
      await deviceExchange(terminal.token, ack);
      await deviceExchange(terminal.token, ack);
      await assert.rejects(reconcile(job.id, false));
      await assert.rejects(reconcile(job.id, true, "wrong"));
      const successes = () => prisma.payment.count({ where: { orderId, status: "SUCCEEDED" } });
      assert.equal(await successes(), 0);
      const attempts = await Promise.allSettled([reconcile(job.id), reconcile(job.id)]);
      assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(await successes(), 1);
      await assert.rejects(send(orderId));
      await send(orderId, 12000, receipt.id);
      const j = await poll(receipt.token);
      assert.ok(j?.kind === "PRINT" && j.lines.join("").includes("تومان"));
    });
    await t.test("IRR, stale queues, failed or uncertain payment, revoked device", async () => {
      const id = await bill(302, "IRR");
      const expired = await send(id, 1200);
      await prisma.deviceJob.update({ where: { id: expired.id }, data: { createdAt: new Date(0) } });
      assert.equal(await poll(terminal.token), null);
      for (const status of ["DECLINED", "REVIEW", "AMOUNT_SENT"]) {
        const job = await send(id, 1200);
        assert.equal((await poll(terminal.token))?.id, job.id);
        await deviceExchange(terminal.token, { op: "result", id: job.id, status, amountRial: 1200 });
        if (status !== "DECLINED") {
          await assert.rejects(send(id, 1200));
          await reconcile(job.id, false);
        }
      }
      assert.equal(await prisma.payment.count({ where: { orderId: id, status: "SUCCEEDED" } }), 0);
      await prisma.deviceLink.update({ where: { id: terminal.id }, data: { revokedAt: new Date() } });
      await assert.rejects(poll(terminal.token));
    });
    await t.test("standalone terminal uses cashier confirmation without issuing a sale", async () => {
      const independent = await link("MANUAL");
      const id = await bill(303);
      const job = await send(id, 12000, independent.id);
      assert.equal(job.status, "MANUAL");
      await assert.rejects(poll(independent.token));
      await reconcile(job.id, true, "trace-301");
      assert.equal(await prisma.payment.count({ where: { orderId: id, status: "SUCCEEDED" } }), 1);
    });
    await t.test("channel cannot inspect another channel or a cashier bill", async () => {
      const first = await link("CHANNEL"),
        other = await link("CHANNEL");
      const data = await channelOrder(
        a.id,
        a.slug,
        "market",
        "AA-1",
        "slug,quantity,unitPriceMinor\nblack,2,1200",
        first.id,
      );
      assert.ok(data);
      const order = await create(401, { idempotencyPayloadHash: data.fingerprint });
      const status = { op: "status", orderId: order.id };
      await assert.rejects(channelExchange(other.token, status));
      await assert.rejects(channelExchange(k.token, status));
      await assert.rejects(channelExchange(first.token, { ...status, orderId: await bill(402) }));
      assert.equal((await channelExchange(first.token, status))?.orderNumber, 401);
      await prisma.user.update({ where: { id: owner.id }, data: { sessionVersion: { increment: 1 } } });
      await assert.rejects(channelExchange(first.token, status));
    });
  } finally {
    await prisma.restaurant.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    await prisma.subscriptionPlan.delete({ where: { id: plan.id } });
    await prisma.user.delete({ where: { id: owner.id } });
    await prisma.$disconnect();
  }
});
