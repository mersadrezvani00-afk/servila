import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { OrderStatus, PaymentProvider, PaymentStatus } from "@prisma/client";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import * as React from "react";
import { renderToReadableStream } from "react-dom/server";

import { inventoryDay } from "./inventory-options";
import { prisma } from "./prisma";

test("today's follow-up uses actionable tenant data and preserves destination access", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "followup-fixture-local-auth-secret";
  const settings = { AUTH_URL: origin, AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", REDIS_URL: "", OBSERVABILITY_STORAGE: "memory", ZARINPAL_MODE: "sandbox", ZARINPAL_MERCHANT_ID: "fixture-followup-merchant" };
  const previousEnv = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const runtime = globalThis as typeof globalThis & { React?: typeof React };
  const originalReact = runtime.React, originalFetch = globalThis.fetch;
  runtime.React = React;
  const ids = { restaurants: [] as string[], users: [] as string[], plans: [] as string[] };
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, { AfterContext }, overview, management, csv, bills, paymentPage, paymentActions, inventory, { AppRouterContext }, { ToastProvider }, followup, delivery, { assignDelivery }] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"), import("next/dist/server/after/after-context"),
      import("@/app/dashboard/[restaurantSlug]/overview/page"), import("@/app/dashboard/[restaurantSlug]/orders/order-data"), import("@/app/api/dashboard/[restaurantSlug]/exports/[resource]/route"),
      import("@/app/dashboard/[restaurantSlug]/pos/bills/page"), import("@/app/dashboard/[restaurantSlug]/payments/page"), import("@/app/dashboard/[restaurantSlug]/payments/actions"),
      import("@/app/dashboard/[restaurantSlug]/inventory/page"), import("next/dist/shared/lib/app-router-context.shared-runtime"), import("@/components/ui/toast-provider"),
      import("./restaurant-followup"),
      import("@/app/dashboard/[restaurantSlug]/delivery/page"), import("@/app/dashboard/[restaurantSlug]/operations/actions"),
    ]);
    const { getOpenBillIds, getRestaurantFollowup, lateOrderWhere, unverifiedOrderPaymentWhere } = followup;
    const marker = `followup-qa-${randomUUID()}`;
    const now = new Date(), timezone = "Asia/Tehran";
    const past = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const plan = async (suffix: string, enabled: boolean) => {
      const row = await prisma.subscriptionPlan.create({ data: { name: marker, slug: `${marker}-${suffix}`, allowOrdering: enabled, allowPayments: enabled, interval: "MONTHLY", priceInCents: 1 } });
      ids.plans.push(row.id);
      return row.id;
    };
    const livePlan = await plan("full", true), disabledPlan = await plan("disabled", false);
    const tenant = async (suffix: string, planId: string) => {
      const row = await prisma.restaurant.create({ data: { name: "رستوران آزمایشی پیگیری", slug: `${marker}-${suffix}`, timezone, locale: "fa-IR", currency: "TOMAN", status: "ACTIVE" } });
      ids.restaurants.push(row.id);
      await prisma.subscription.create({ data: { restaurantId: row.id, planId, status: "ACTIVE", currentPeriodStart: past(60), currentPeriodEnd: past(-60) } });
      return row;
    };
    const restaurant = await tenant("main", livePlan), other = await tenant("other", livePlan), empty = await tenant("empty", livePlan), restricted = await tenant("restricted", disabledPlan);
    const member = async (role: "RESTAURANT_OWNER" | "KITCHEN_STAFF", restaurantIds: string[]) => {
      const user = await prisma.user.create({ data: { email: `${marker}-${role.toLowerCase()}@example.invalid` } });
      ids.users.push(user.id);
      await prisma.restaurantUser.createMany({ data: restaurantIds.map(restaurantId => ({ restaurantId, userId: user.id, role })) });
      return jwt.encode({ secret, salt: "authjs.session-token", token: { id: user.id } });
    };
    const owner = await member("RESTAURANT_OWNER", [restaurant.id, empty.id, restricted.id]);
    const kitchen = await member("KITCHEN_STAFF", [restaurant.id]);

    async function request<T>(path: string, run: (req: InstanceType<typeof web.NextRequest>) => T | Promise<T>, token = owner) {
      const req = new web.NextRequest(`${origin}${path}`, { headers: { cookie: `authjs.session-token=${token}` } });
      const storage = requestRuntime.createRequestStoreForAPI(req, { pathname: req.nextUrl.pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const closes: (() => void)[] = [], tasks: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: task => { tasks.push(task); }, onClose: close => { closes.push(close); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: path, route: path, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => workUnit.workUnitAsyncStorage.run(storage, () => run(req)));
      closes.forEach(close => close());
      await Promise.all(tasks);
      return result;
    }
    async function html(element: React.ReactNode) {
      const router = { back() {}, forward() {}, push() {}, replace() {}, prefetch() {}, refresh() {}, hmrRefresh() {} };
      const result = await renderToReadableStream(React.createElement(AppRouterContext.Provider, { value: router }, React.createElement(ToastProvider, null, element)));
      await result.allReady;
      return (await new Response(result).text()).replaceAll("<!-- -->", "");
    }
    const dashboardPath = `/dashboard/${restaurant.slug}`;
    const params = (slug = restaurant.slug) => Promise.resolve({ restaurantSlug: slug });

    async function order(orderNumber: number, status: OrderStatus, minutes: number, options: { tenant?: string; currency?: string | null; qrKey?: string; expiry?: Date } = {}) {
      return prisma.order.create({ data: { restaurantId: options.tenant ?? restaurant.id, currency: options.currency === undefined ? "TOMAN" : options.currency, orderNumber, status,
        totalInCents: 300_000, createdAt: past(minutes), idempotencyKey: options.qrKey, onlinePaymentExpiresAt: options.expiry } });
    }
    function payment(row: Awaited<ReturnType<typeof order>>, provider: PaymentProvider, status: PaymentStatus, amountInCents: number, providerPaymentId?: string, currency = "TOMAN", tenantId = row.restaurantId) {
      return prisma.payment.create({ data: { restaurantId: tenantId, orderId: row.id, provider, status, amountInCents, currency, providerPaymentId, traceId: randomUUID(), createdAt: row.createdAt, ...(status === "SUCCEEDED" ? { paidAt: now } : {}) } });
    }
    const partial = await order(141, "PREPARING", 100), qr = await order(142, "READY", 65, { qrKey: randomUUID() });
    await payment(partial, "MANUAL", "PENDING", 200_000, `pos:${partial.id}`);
    await payment(partial, "CARD", "SUCCEEDED", 100_000, `pos:receipt:${partial.id}:1`);
    await payment(qr, "CASH", "PENDING", 300_000, `qr:cash:${restaurant.id}:${qr.idempotencyKey}`);
    const done = await order(143, "COMPLETED", 150), canceled = await order(144, "CANCELLED", 160), newOrder = await order(146, "NEW", 1);
    await payment(done, "CASH", "SUCCEEDED", 300_000, `pos:receipt:${done.id}:1`);
    await payment(canceled, "MANUAL", "PENDING", 300_000, `pos:${canceled.id}`);
    const payable = await order(145, "AWAITING_PAYMENT", 2, { expiry: past(-10) });
    const authority = `${marker}-authorized`;
    const pending = await payment(payable, "ZARINPAL", "PENDING", 300_000, authority);
    const conflict = await order(147, "SERVED", 70), legacy = await order(148, "SERVED", 70, { currency: null });
    await payment(conflict, "MANUAL", "PENDING", 300_000, `pos:${conflict.id}`, "IRR");
    await payment(legacy, "MANUAL", "PENDING", 300_000, `pos:${legacy.id}`);
    await payment(await order(149, "AWAITING_PAYMENT", 80), "ZARINPAL", "PENDING", 300_000, `init:${marker}`);
    await payment(await order(150, "AWAITING_PAYMENT", 80), "ZARINPAL", "PENDING", 300_000);
    await payment(await order(151, "AWAITING_PAYMENT", 80), "ZARINPAL", "FAILED", 300_000, `${marker}-failed`);
    const foreign = await order(999, "NEW", 300, { tenant: other.id });
    await payment(foreign, "MANUAL", "PENDING", 300_000, `pos:${foreign.id}`);
    const foreignPending = await payment(foreign, "ZARINPAL", "PENDING", 300_000, `${marker}-foreign`);
    const foreignRelation = await payment(foreign, "ZARINPAL", "PENDING", 300_000, `${marker}-foreign-relation`, "TOMAN", restaurant.id);
    const ownSubscription = await prisma.subscription.findFirstOrThrow({ where: { restaurantId: restaurant.id } });
    await prisma.payment.create({ data: { restaurantId: restaurant.id, subscriptionId: ownSubscription.id, provider: "ZARINPAL", status: "PENDING", providerPaymentId: `${marker}-subscription`, currency: "TOMAN", amountInCents: 100 } });
    const today = inventoryDay(now, timezone), yesterday = inventoryDay(past(1440), timezone);
    const low = await prisma.inventoryResource.create({ data: { restaurantId: restaurant.id, name: "برنج آزمایشی کم‌موجود", currency: "TOMAN", quantityMilli: 2_000, lowStockMilli: 2_000 } });
    await prisma.inventoryResource.createMany({ data: [
      { restaurantId: restaurant.id, name: "سوپ شمارش دیروز", daily: true, dayKey: yesterday, quantityMilli: 8_000 },
      { restaurantId: restaurant.id, name: "نان بدون شمارش", daily: true, dayKey: null, quantityMilli: 8_000 },
      { restaurantId: restaurant.id, name: "چای موجود امروز", daily: true, dayKey: today, quantityMilli: 8_000 },
      { restaurantId: restaurant.id, name: "منبع غیرفعال", isActive: false, quantityMilli: 0 },
      { restaurantId: other.id, name: "منبع رستوران دیگر", quantityMilli: 0 },
    ].map(resource => ({ ...resource, currency: "TOMAN" })) });
    const category = await prisma.category.create({ data: { restaurantId: restaurant.id, slug: "demo", name: "آزمایشی" } });
    await prisma.menuItem.create({ data: { restaurantId: restaurant.id, categoryId: category.id, slug: "demo-dish", name: "خوراک آزمایشی برنج", priceInCents: 300_000,
      inventoryRecipe: { base: [{ resourceId: low.id, quantityMilli: 1_000 }], options: [] } } });

    await t.test("dashboard counts match actual restaurant data and render direct filters", async () => {
      const count = await request(`${dashboardPath}/overview`, () => getRestaurantFollowup(restaurant.id, timezone, now));
      assert.deepEqual(count, { late: 2, openBills: 2, unverified: 1, lowStock: 3, unassignedDelivery: 0 });
      const screen = await request(`${dashboardPath}/overview`, async () => html(await overview.default({ params: params() })));
      assert.match(screen, /پیگیری امروز/);
      for (const target of ["orders?late=1", "pos/bills?open=1", "payments?status=verification", "inventory?low=1", "delivery?unassigned=1"]) assert.ok(screen.includes(`href="${dashboardPath}/${target}"`));
      assert.deepEqual(await getOpenBillIds(restaurant.id), [partial.id, qr.id]);
      assert.deepEqual((await prisma.payment.findMany({ where: unverifiedOrderPaymentWhere(restaurant.id), select: { id: true } })).map(row => row.id), [pending.id]);
      assert.deepEqual(lateOrderWhere(now).OR, [
        { kitchenReleaseAt: null, createdAt: { lte: past(30) } },
        { kitchenReleaseAt: { lte: past(30) } },
      ]);
    });

    await t.test("order list and export show oldest late order first and intersect other filters", async () => {
      const listing = await request(`${dashboardPath}/orders?late=1`, () => management.getManagementOrders(restaurant.slug, { late: "1" }));
      assert.deepEqual(listing.orders.map(row => row.id), [partial.id, qr.id]);
      assert.equal(listing.pagination.totalOrders, 2);
      assert.equal(listing.filters.late, "1");
      assert.ok(!listing.orders.some(row => row.id === newOrder.id));
      const ready = await request(`${dashboardPath}/orders?status=ready&late=1`, () => management.getManagementOrders(restaurant.slug, { late: "1", status: "ready" }));
      assert.deepEqual(ready.orders.map(row => row.id), [qr.id]);
      const response = await request(`/api/dashboard/${restaurant.slug}/exports/orders?late=1`, req => csv.GET(req, { params: Promise.resolve({ restaurantSlug: restaurant.slug, resource: "orders" }) }));
      assert.equal(response.status, 200);
      assert.deepEqual((await response.text()).trim().split(/\r?\n/).slice(1).map(line => Number(line.split(",")[1].replaceAll('"', ""))), [141, 142]);
    });

    await t.test("cashier and inventory pages show only actionable items and offer their real actions", async () => {
      const billHtml = await request(`${dashboardPath}/pos/bills?open=1`, async () => html(await bills.default({ params: params(), searchParams: Promise.resolve({ open: "1" }) })));
      assert.match(billHtml, /سفارش #۱۴۱/);
      assert.match(billHtml, /سفارش #۱۴۲/);
      assert.doesNotMatch(billHtml, /سفارش #(?:۱۴۳|۱۴۴|۱۴۷|۱۴۸|۹۹۹)/);
      assert.equal((billHtml.match(/تأیید دریافت واقعی وجه/g) ?? []).length, 2);
      assert.match(billHtml, /۲۰۰٬۰۰۰/);
      const stockHtml = await request(`${dashboardPath}/inventory?low=1`, async () => html(await inventory.default({ params: params(), searchParams: Promise.resolve({ low: "1" }) })));
      assert.match(stockHtml, /برنج آزمایشی کم‌موجود/);
      assert.match(stockHtml, /خوراک آزمایشی برنج/);
      assert.match(stockHtml, /سوپ شمارش دیروز/);
      assert.match(stockHtml, /نان بدون شمارش/);
      assert.doesNotMatch(stockHtml, /چای موجود امروز|منبع غیرفعال|منبع رستوران دیگر/);
      assert.equal((stockHtml.match(/ثبت موجودی و سابقه/g) ?? []).length, 3);
    });

    await t.test("payment verification excludes other tenants and uses the existing gateway settlement", async () => {
      const screen = await request(`${dashboardPath}/payments?status=verification`, async () => html(await paymentPage.default({ params: params(), searchParams: Promise.resolve({ status: "verification" }) })));
      assert.match(screen, /پرداخت‌های بلاتکلیف سفارش/);
      assert.equal((screen.match(/بررسی نتیجهٔ درگاه/g) ?? []).length, 1);
      assert.ok(screen.includes(pending.id));
      assert.ok(!screen.includes(foreignRelation.id));
      let calls = 0;
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input));
        assert.equal(url.origin, "https://sandbox.zarinpal.com");
        assert.match(url.pathname, /\/verify\.json$/);
        const body = JSON.parse(String(init?.body));
        assert.equal(body.authority, authority);
        assert.equal(body.amount, 3_000_000);
        calls++;
        return Response.json({ data: { code: 100, ref_id: 400_123 } });
      };
      async function verify(paymentId: string, slug = restaurant.slug, token = owner) {
        const form = new FormData();
        form.set("restaurantSlug", slug);
        form.set("paymentId", paymentId);
        return request(`/dashboard/${slug}/payments`, () => paymentActions.verifyRestaurantOrderPayment(form), token);
      }
      assert.match((await verify(foreignPending.id)).message, /دیگر در فهرست/);
      assert.match((await verify(foreignRelation.id)).message, /دیگر در فهرست/);
      await assert.rejects(verify(pending.id, restaurant.slug, kitchen), /NEXT_HTTP_ERROR_FALLBACK;404/);
      assert.equal(calls, 0);
      const verification = await verify(pending.id);
      assert.equal(verification.success, true, verification.message);
      assert.equal(calls, 1);
      assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: pending.id } })).status, "SUCCEEDED");
      assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: payable.id } })).status, "NEW");
      assert.equal((await request(`${dashboardPath}/overview`, () => getRestaurantFollowup(restaurant.id, timezone, now))).unverified, 0);
      assert.match(await request(`${dashboardPath}/payments?status=verification`, async () => html(await paymentPage.default({ params: params(), searchParams: Promise.resolve({ status: "verification" }) }))), /پرداختی مطابق فیلتر انتخاب‌شده وجود ندارد/);
      assert.match((await verify(pending.id)).message, /دیگر در فهرست/);
      assert.equal(calls, 1);
    });

    await t.test("unassigned delivery counts match the actionable list and update after assigning a courier", async () => {
      const inactive = await prisma.user.create({ data: { email: `${marker}-inactive@example.invalid`, isActive: false } });
      ids.users.push(inactive.id);
      await prisma.restaurantUser.create({ data: { restaurantId: restaurant.id, userId: inactive.id, role: "STAFF" } });
      const field = { restaurantId: restaurant.id, fulfillmentType: "DELIVERY" as const, currency: "TOMAN", status: "READY" as const };
      const courierId = ids.users[0];
      const waiting = await prisma.order.create({ data: { ...field, orderNumber: 161, deliveryStatus: "WAITING" } });
      const stale = await prisma.order.create({ data: { ...field, orderNumber: 162, deliveryStatus: "ASSIGNED", courierUserId: inactive.id } });
      const assigned = await prisma.order.create({ data: { ...field, orderNumber: 163, deliveryStatus: "ASSIGNED", courierUserId: courierId } });
      await prisma.order.createMany({ data: [
        { ...field, orderNumber: 164, deliveryStatus: "DELIVERED" },
        { ...field, orderNumber: 165, deliveryStatus: "WAITING", status: "CANCELLED" },
        { ...field, orderNumber: 166, deliveryStatus: "WAITING", restaurantId: other.id },
      ] });
      const path = `${dashboardPath}/delivery?unassigned=1`;
      const screen = () => delivery.default({ params: params(), searchParams: Promise.resolve({ unassigned: "1" }) });
      assert.equal((await getRestaurantFollowup(restaurant.id, timezone, now)).unassignedDelivery, 2);
      const before = await request(path, async () => html(await screen()));
      assert.ok(before.includes(`name="orderId" value="${waiting.id}"`));
      assert.ok(before.includes(`name="orderId" value="${stale.id}"`));
      assert.ok(!before.includes(`name="orderId" value="${assigned.id}"`));
      assert.match(before, /مسئول قبلی در فهرست افراد فعال نیست/);
      const form = new FormData();
      for (const [key, value] of Object.entries({ restaurantSlug: restaurant.slug, orderId: waiting.id, courierId, status: "ASSIGNED", version: waiting.updatedAt.toISOString() })) form.set(key, value);
      assert.equal((await request(path, () => assignDelivery(form))).success, true);
      assert.equal((await getRestaurantFollowup(restaurant.id, timezone, now)).unassignedDelivery, 1);
      assert.ok(!(await request(path, async () => html(await screen()))).includes(`name="orderId" value="${waiting.id}"`));
      await assert.rejects(request(path, screen, kitchen), { code: "SYS_403" });
    });

    await t.test("zero state, plan gates and role boundaries remain in force", async () => {
      const emptyPath = `/dashboard/${empty.slug}`;
      assert.deepEqual(await request(emptyPath, () => getRestaurantFollowup(empty.id, timezone, now)), { late: 0, openBills: 0, unverified: 0, lowStock: 0, unassignedDelivery: 0 });
      assert.match(await request(emptyPath, async () => html(await overview.default({ params: params(empty.slug) }))), /موردی برای پیگیری وجود ندارد/);
      assert.match(await request(`${emptyPath}/pos/bills?open=1`, async () => html(await bills.default({ params: params(empty.slug), searchParams: Promise.resolve({ open: "1" }) }))), /صورتحسابی با ماندهٔ قابل دریافت وجود ندارد/);
      assert.match(await request(`${emptyPath}/inventory?low=1`, async () => html(await inventory.default({ params: params(empty.slug), searchParams: Promise.resolve({ low: "1" }) }))), /منبعی با کمبود یا شمارش عقب‌افتاده وجود ندارد/);
      const disabledPath = `/dashboard/${restricted.slug}`;
      assert.deepEqual(await request(disabledPath, () => getRestaurantFollowup(restricted.id, timezone, now)), { late: null, openBills: null, unverified: null, lowStock: null, unassignedDelivery: null });
      assert.doesNotMatch(await request(disabledPath, async () => html(await overview.default({ params: params(restricted.slug) }))), /پیگیری امروز/);
      await assert.rejects(request(`${dashboardPath}/overview`, () => overview.default({ params: params() }), kitchen), /NEXT_HTTP_ERROR_FALLBACK;404/);
      await assert.rejects(request(`${dashboardPath}/pos/bills?open=1`, () => bills.default({ params: params(), searchParams: Promise.resolve({ open: "1" }) }), kitchen), (error: unknown) => !!error && typeof error === "object" && "status" in error && error.status === 403);
      await assert.rejects(request(`${dashboardPath}/payments?status=verification`, () => paymentPage.default({ params: params(), searchParams: Promise.resolve({ status: "verification" }) }), kitchen), /NEXT_HTTP_ERROR_FALLBACK;404/);
      await assert.rejects(request(`${dashboardPath}/inventory?low=1`, () => inventory.default({ params: params(), searchParams: Promise.resolve({ low: "1" }) }), kitchen), /NEXT_HTTP_ERROR_FALLBACK;404/);
      await assert.rejects(request(`/dashboard/${other.slug}`, () => overview.default({ params: params(other.slug) })), /NEXT_HTTP_ERROR_FALLBACK;404/);
    });
  } finally {
    runtime.React = originalReact;
    globalThis.fetch = originalFetch;
    await prisma.payment.deleteMany({ where: { restaurantId: { in: ids.restaurants } } });
    await prisma.restaurant.deleteMany({ where: { id: { in: ids.restaurants } } });
    await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
    await prisma.subscriptionPlan.deleteMany({ where: { id: { in: ids.plans } } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
