import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { prisma } from "./prisma";

test(
  "live equipment access, notifications and reconciliation",
  { skip: process.env.OPERATIONS_DB_TESTS !== "1" },
  async (t) => {
    const db = new URL(process.env.DATABASE_URL!);
    assert.equal(db.host, "127.0.0.1:15432");
    assert.match(db.pathname, /test$/);
    const env = {
      AUTH_URL: "http://127.0.0.1:3101",
      AUTH_TRUST_HOST: "true",
      AUTH_SECRET: randomUUID() + randomUUID(),
      REDIS_URL: "",
    };
    const previous = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
    Object.assign(process.env, env);
    const slug = "live-" + randomUUID();
    const ids: string[] = [];
    try {
      await import("next/dist/server/node-environment");
      const [web, jwt, runtime, units, work, route, actions, jobs, status, realtime, bills] = await Promise.all([
        import("next/server"),
        import("next-auth/jwt"),
        import("next/dist/server/async-storage/request-store"),
        import("next/dist/server/app-render/work-unit-async-storage.external"),
        import("next/dist/server/app-render/work-async-storage.external"),
        import("@/app/api/dashboard/[restaurantSlug]/devices/route"),
        import("@/app/dashboard/[restaurantSlug]/pos/devices/actions"),
        import("./device-jobs"),
        import("./device-status"),
        import("./realtime"),
        import("./pos-bills"),
      ]);
      const plan = await prisma.subscriptionPlan.create({
        data: { name: slug, slug, priceInCents: 100, interval: "MONTHLY", allowOrdering: true },
      });
      const owner = await prisma.user.create({ data: { email: slug + "@example.invalid" } });
      const worker = await prisma.user.create({ data: { email: slug + "-worker@example.invalid" } });
      const branch = await prisma.restaurant.create({
        data: {
          name: slug,
          slug,
          currency: "TOMAN",
          users: {
            create: [
              { userId: owner.id, role: "RESTAURANT_OWNER" },
              { userId: worker.id, role: "STAFF", permissions: {} },
            ],
          },
          subscriptions: {
            create: {
              planId: plan.id,
              currentPeriodStart: new Date(0),
              currentPeriodEnd: new Date("2099-01-01"),
              status: "ACTIVE",
            },
          },
        },
      });
      ids.push(branch.id);
      const other = await prisma.restaurant.create({ data: { name: slug, slug: slug + "-other" } });
      ids.push(other.id);
      const restaurantId = branch.id,
        salt = "mizino.session-token";
      const session = (id: string) => jwt.encode({ secret: env.AUTH_SECRET, salt, token: { id } });
      const admin = await session(owner.id),
        limited = await session(worker.id);
      async function invoke<T>(path: string, token: string, fn: (req: Request) => Promise<T>, method = "GET") {
        const req = new web.NextRequest(env.AUTH_URL + path, { method, headers: { cookie: salt + "=" + token } });
        const uri = { pathname: path.split("?")[0] };
        const request = runtime.createRequestStoreForAPI(
          req,
          uri,
          { tags: [], expirationsByCacheKind: new Map() },
          undefined,
          undefined,
        );
        return work.workAsyncStorage.run(
          { isStaticGeneration: false, page: uri.pathname, route: uri.pathname, incrementalCache: {} } as WorkStore,
          () => units.workUnitAsyncStorage.run(request, () => fn(req)),
        );
      }
      const read = (query = "", token = admin, name = slug) =>
        invoke("/api/dashboard/" + name + "/devices" + query, token, (req) =>
          route.GET(req, { params: Promise.resolve({ restaurantSlug: name }) }),
        );
      const form = (data: Record<string, string>) => {
        const f = new FormData();
        for (const [k, v] of Object.entries({ restaurantSlug: slug, ...data })) f.set(k, v);
        return f;
      };
      const run = (data: Record<string, string>) =>
        invoke("/dashboard/" + slug + "/pos/devices", admin, () => actions.operateDevice(form(data)), "POST");
      const sale = await prisma.order.create({
        data: {
          restaurantId,
          currency: "TOMAN",
          orderNumber: 90,
          status: "NEW",
          totalInCents: 25000,
          customerName: "PRIVATE CUSTOMER",
          items: {
            create: { quantity: 1, unitPriceInCents: 25000, totalPriceInCents: 25000, itemNameSnapshot: "آزمایشی" },
          },
        },
      });
      const orderId = sale.id;
      await prisma.payment.create({
        data: {
          restaurantId,
          orderId,
          provider: "MANUAL",
          amountInCents: 25000,
          currency: "TOMAN",
          status: "PENDING",
          providerPaymentId: "pos:" + orderId,
        },
      });
      await t.test("no access for unpaid-role, logged-out and other branch sessions", async () => {
        for (const q of ["", "?stream=1"]) {
          assert.equal((await read(q, limited)).status, 403);
          assert.equal((await read(q, "")).status, 403);
          assert.equal((await read(q, admin, other.slug)).status, 403);
        }
        assert.equal((await read("?order=invalid")).status, 400);
        const foreign = await prisma.order.create({ data: { restaurantId: other.id, orderNumber: 1 } });
        assert.equal((await read("?order=" + foreign.id)).status, 404);
      });
      const snapshot = () => status.readDeviceStatus(restaurantId, orderId);
      const terminal = await bills.withPosCollectionTransaction((tx) =>
        jobs.registerLink(tx, restaurantId, owner.id, { kind: "TERMINAL", label: "پایانه" }),
      );
      const printer = await bills.withPosCollectionTransaction((tx) =>
        jobs.registerLink(tx, restaurantId, owner.id, { kind: "RECEIPT", label: "چاپگر" }),
      );
      await t.test("cashier stream only sends anonymous committed change hints, releases leases", async () => {
        const response = await read("?stream=1");
        assert.equal(response.status, 200);
        assert.match(response.headers.get("content-type")!, /event-stream/);
        const reader = response.body!.getReader();
        const next = async () => {
          const timeout = AbortSignal.timeout(3000);
          const message = await Promise.race([
            reader.read(),
            new Promise<never>((_, reject) =>
              timeout.addEventListener("abort", () => reject(Error("Missing live event")), { once: true }),
            ),
          ]);
          return new TextDecoder().decode(message.value);
        };
        try {
          assert.equal(await next(), "event: ready\ndata: {}\n\n");
          const events: string[] = [];
          const off = await realtime.subscribeToRestaurantEvents(restaurantId, (e) => {
            events.push(e.type);
          });
          try {
            realtime.notifyDeviceChange(other.id);
            await jobs.deviceExchange(printer.token, { op: "poll" });
            assert.equal(await next(), "event: changed\ndata: {}\n\n");
            assert.deepEqual(events, ["device.changed"]);
            const op = await run({ op: "request", requestKey: randomUUID(), deviceId: printer.id, orderId });
            assert.ok(op.success, op.message);
            assert.equal(await next(), "event: changed\ndata: {}\n\n");
            const job = (await snapshot()).history[0];
            assert.equal(job.status, "WAITING");
            await jobs.deviceExchange(printer.token, { op: "poll" });
            await next();
            assert.equal((await snapshot()).history[0].status, "SENT");
            const result = { op: "result", id: job.id, status: "QUEUED" };
            await jobs.deviceExchange(printer.token, result);
            await next();
            await jobs.deviceExchange(printer.token, result);
            assert.equal((await snapshot()).history[0].status, "QUEUED");
            assert.equal(events.length, 4);
            const data = await read("?order=" + orderId);
            assert.match(data.headers.get("cache-control")!, /no-store/);
            const body = await data.text();
            for (const secret of ["tokenHash", printer.token, "PRIVATE CUSTOMER", "sessionVersion", "ownerId"])
              assert.ok(!body.includes(secret));
            assert.equal(JSON.parse(body).order.rial, 250000);
          } finally {
            await off();
          }
        } finally {
          await reader.cancel();
        }
        for (let i = 0; i < 5; i++) {
          const s = await read("?stream=1");
          assert.equal(s.status, 200);
          await s.body!.cancel();
        }
      });
      await t.test("changed balance rejects stale sends and an expired request notifies without dispatch", async () => {
        assert.equal((await snapshot()).devices.find((d) => d.id === terminal.id)?.connection, "waiting");
        await jobs.deviceExchange(terminal.token, { op: "poll" });
        const request = {
          op: "request",
          requestKey: randomUUID(),
          deviceId: terminal.id,
          orderId,
          expectedRial: "250000",
        };
        const stale = await run({ ...request, expectedRial: "230000" });
        assert.equal(stale.success, false);
        assert.match(stale.message, /مانده تغییر/);
        assert.equal((await snapshot()).pending.length, 0);
        assert.ok((await run(request)).success);
        const { id } = (await snapshot()).pending[0];
        await prisma.deviceJob.update({ where: { id }, data: { createdAt: new Date(Date.now() - 61000) } });
        const events: string[] = [];
        const off = await realtime.subscribeToRestaurantEvents(restaurantId, (e) => {
          events.push(e.type);
        });
        try {
          assert.deepEqual(await jobs.deviceExchange(terminal.token, { op: "poll" }), { job: null });
          assert.deepEqual(await jobs.deviceExchange(terminal.token, { op: "poll" }), { job: null });
          assert.deepEqual(events, ["device.changed"]);
          const view = await snapshot();
          assert.equal(view.pending.length, 0);
          assert.equal(view.devices.find((d) => d.id === terminal.id)?.latest?.status, "EXPIRED");
        } finally {
          await off();
        }
      });
      await t.test("offline recovery, timeout, late approval and exactly one cashier collection", async () => {
        const connection = async () => (await snapshot()).devices.find((d) => d.id === terminal.id)?.connection;
        await jobs.deviceExchange(terminal.token, { op: "poll" });
        assert.equal(await connection(), "online");
        await prisma.deviceLink.update({
          where: { id: terminal.id },
          data: { lastSeenAt: new Date(Date.now() - 50000) },
        });
        assert.equal(await connection(), "offline");
        await jobs.deviceExchange(terminal.token, { op: "poll" });
        assert.equal(await connection(), "online");
        const request = {
          op: "request",
          requestKey: randomUUID(),
          deviceId: terminal.id,
          orderId,
          expectedRial: "250000",
        };
        assert.ok((await run(request)).success);
        assert.equal((await run(request)).success, false);
        const j = (await snapshot()).pending[0];
        assert.equal(j.status, "WAITING");
        assert.equal(j.amountRial, "250000");
        await jobs.deviceExchange(terminal.token, { op: "poll" });
        assert.equal((await snapshot()).pending[0].status, "SENT");
        await prisma.deviceJob.update({ where: { id: j.id }, data: { updatedAt: new Date(Date.now() - 121000) } });
        assert.equal((await snapshot()).pending[0].status, "REVIEW");
        assert.equal((await prisma.deviceJob.findUniqueOrThrow({ where: { id: j.id } })).status, "SENT");
        await jobs.deviceExchange(terminal.token, {
          op: "result",
          id: j.id,
          status: "APPROVED",
          amountRial: 250000,
          reference: "LIVE1234",
        });
        assert.equal((await snapshot()).pending[0].status, "APPROVED");
        const count = () => prisma.payment.count({ where: { orderId, status: "SUCCEEDED" } });
        assert.equal(await count(), 0);
        const confirm = { op: "paid", jobId: j.id, confirmed: "on", reference: "LIVE1234" };
        const result = await run(confirm);
        assert.ok(result.success, result.message);
        assert.equal((await run(confirm)).success, false);
        const done = await snapshot();
        assert.equal(done.pending.length, 0);
        assert.equal(done.history[0].status, "RECORDED");
        assert.equal(done.order?.rial, 0);
        assert.equal(await count(), 1);
        assert.ok((await run({ op: "revoke", deviceId: terminal.id })).success);
        assert.equal(await connection(), undefined);
        await assert.rejects(jobs.deviceExchange(terminal.token, { op: "poll" }));
      });
    } finally {
      await prisma.payment.deleteMany({ where: { restaurantId: { in: ids } } });
      await prisma.restaurant.deleteMany({ where: { id: { in: ids } } });
      await prisma.user.deleteMany({
        where: { email: { in: [slug + "@example.invalid", slug + "-worker@example.invalid"] } },
      });
      await prisma.subscriptionPlan.deleteMany({ where: { slug } });
      await prisma.$disconnect();
      for (const [key, v] of Object.entries(previous)) {
        if (v === undefined) delete process.env[key];
        else process.env[key] = v;
      }
    }
  },
);
