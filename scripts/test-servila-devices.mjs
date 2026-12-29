// End-to-end tests for a disposable Next + PostgreSQL + Redis deployment only.
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { createClient } from "redis";

const origin = process.env.STAFF_APP_TEST_URL;
for (const raw of [origin, process.env.DATABASE_URL, process.env.REDIS_URL])
  assert.equal(new URL(raw).hostname, "127.0.0.1");
assert.match(new URL(process.env.DATABASE_URL).pathname, /test$/);
assert.equal(process.env.OPERATIONS_DB_TESTS, "1");
const db = new PrismaClient();
const redis = createClient({ url: process.env.REDIS_URL });
const slug = "equipment-" + randomUUID();
const request = async (token, body, status = 200) => {
  const response = await fetch(origin + "/api/operations/devices", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify({ op: body.op, error: result?.error, status: response.status }));
  assert.equal(response.headers.get("cache-control"), "no-store");
  return result;
};
let restaurantId;
try {
  await redis.connect();
  const { owner, restaurant, plan } = await db.$transaction(
    async (tx) => {
      const plan = await tx.subscriptionPlan.create({
        data: { name: slug, slug, priceInCents: 0, interval: "MONTHLY", allowOrdering: true },
      });
      const owner = await tx.user.create({ data: { email: slug + "@example.invalid" } });
      const restaurant = await tx.restaurant.create({
        data: {
          name: "آزمایشی",
          slug,
          currency: "TOMAN",
          takeawayEnabled: true,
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
      });
      const category = await tx.category.create({ data: { name: "غذا", slug: "food", restaurantId: restaurant.id } });
      await tx.menuItem.create({
        data: {
          name: "کباب",
          slug: "kebab",
          priceInCents: 80000,
          categoryId: category.id,
          restaurantId: restaurant.id,
        },
      });
      return { owner, restaurant, plan };
    },
    { timeout: 30000 },
  );
  restaurantId = restaurant.id;
  const device = async (kind) => {
    const token = randomBytes(32).toString("base64url");
    const link = await db.deviceLink.create({
      data: {
        restaurantId,
        ownerId: owner.id,
        sessionVersion: owner.sessionVersion,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        label: "نمونه",
        kind,
      },
    });
    return { ...link, token };
  };
  const kitchen = await device("KITCHEN"),
    channel = await device("CHANNEL"),
    caller = await device("CALLER"),
    terminal = await device("TERMINAL");
  const poll = { op: "poll" };
  await request("", poll, 401);
  await request(channel.token, poll, 409);
  await request(channel.token, { op: "unknown" }, 400);
  await request(channel.token, { op: "create", csv: "x".repeat(33000) }, 413);
  await request(kitchen.token, { op: "call", phone: "09120000000" }, 409);
  await request(caller.token, { op: "call", phone: "+989120000000" });
  assert.equal(await redis.get("servila:recent-caller:" + restaurantId), "09120000000");
  assert.ok((await redis.ttl("servila:recent-caller:" + restaurantId)) > 0);
  const body = {
    op: "create",
    channel: "market",
    reference: "ORDER-1",
    csv: "slug,quantity,unitPriceMinor\nkebab,2,80000",
  };
  await request(channel.token, { ...body, csv: body.csv.replace("80000", "90000") }, 409);
  const created = await request(channel.token, body);
  const orderId = created.orderId;
  assert.ok(orderId);
  assert.deepEqual(await request(channel.token, body), created);
  await request(channel.token, { ...body, csv: body.csv.replace(",2,", ",1,") }, 409);
  assert.equal((await request(channel.token, { op: "status", orderId })).status, "NEW");
  const ticket = (await request(kitchen.token, poll)).job;
  assert.equal(ticket.kind, "PRINT");
  assert.ok(ticket.lines.join(" ").includes("کباب"));
  assert.equal((await request(kitchen.token, poll)).job, null);
  await request(kitchen.token, { op: "result", id: ticket.id, status: "QUEUED" });
  const job = await db.deviceJob.create({
    data: {
      restaurantId,
      deviceId: terminal.id,
      orderId,
      requestKey: randomUUID(),
      amountRial: 1600000,
      status: "WAITING",
      pendingOrderId: orderId,
      actorId: owner.id,
    },
  });
  await request(channel.token, { op: "cancel", orderId }, 409);
  const sale = (await request(terminal.token, poll)).job;
  assert.equal(sale.amountRial, 1600000);
  assert.equal(sale.id, job.id);
  assert.equal((await request(terminal.token, poll)).job, null);
  await request(terminal.token, { op: "result", id: job.id, status: "DECLINED", amountRial: 1600000 });
  assert.equal((await request(channel.token, { op: "cancel", orderId })).status, "CANCELLED");
  assert.equal((await request(channel.token, { op: "cancel", orderId })).status, "CANCELLED");
  assert.equal(await db.payment.count({ where: { restaurantId, status: "SUCCEEDED" } }), 0);
  assert.equal(await db.order.count({ where: { restaurantId } }), 1);
  await db.deviceLink.update({ where: { id: channel.id }, data: { revokedAt: new Date() } });
  await request(channel.token, { op: "status", orderId }, 409);
  assert.ok(plan.id);
  console.log("PASS device API, queue, caller TTL, external order replay, status and cancellation");
} finally {
  if (restaurantId) {
    await redis.del("servila:recent-caller:" + restaurantId);
    await db.payment.deleteMany({ where: { restaurantId } });
    await db.restaurant.deleteMany({ where: { id: restaurantId, slug } });
    await db.subscriptionPlan.deleteMany({ where: { slug } });
    await db.user.deleteMany({ where: { email: slug + "@example.invalid" } });
  }
  if (redis.isOpen) await redis.quit();
  await db.$disconnect();
}
