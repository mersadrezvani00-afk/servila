import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { prisma } from "./prisma";

test("Signed payment result returns to the original table and retries the same reserved order", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const db = new URL(process.env.DATABASE_URL!);
  assert.equal(db.hostname, "127.0.0.1");
  assert.equal(db.port, "15432");
  assert.match(db.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "gateway-return-fixture-secret-used-only-in-integration-test";
  const env = { APP_URL: origin, AUTH_URL: origin, AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", ORDER_TRACKING_SECRET: secret,
    OBSERVABILITY_STORAGE: "memory", REDIS_URL: "", ZARINPAL_MODE: "sandbox", ZARINPAL_MERCHANT_ID: "fixture-gateway-merchant",
  };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const runtime = globalThis as typeof globalThis & { React?: typeof React };
  const originalReact = runtime.React, originalFetch = globalThis.fetch;
  runtime.React = React; // The isolated tsx runner compiles the project's preserved JSX using the classic pragma.

  const bank = new Map<string, { amount: number; orderId: string; verified: boolean; reference: number; callbackUrl: string }>();
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://sandbox.zarinpal.com");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.merchant_id, env.ZARINPAL_MERCHANT_ID);
    if (url.pathname.endsWith("/request.json")) {
      const authority = `fixture-return-authority-${bank.size + 1}`;
      assert.equal(new URL(body.callback_url).pathname, "/api/payments/webhook");
      bank.set(authority, { amount: body.amount, orderId: body.metadata.order_id, verified: false, reference: 400_001 + bank.size, callbackUrl: body.callback_url });
      return Response.json({ data: { code: 100, authority } });
    }
    assert.match(url.pathname, /\/verify\.json$/);
    const attempt = bank.get(body.authority);
    assert.ok(attempt);
    assert.equal(body.amount, attempt.amount);
    return Response.json({ data: attempt.verified ? { code: 100, ref_id: attempt.reference } : { code: -51 } });
  };

  const restaurantIds: string[] = [];
  let ownerId = "", planId = "";
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, { AfterContext }, checkout, payments, recovery, beginRoute, callbackRoute, staffRecoveryRoute, resultPage, menuPage, { PublicMenuClient }, { ToastProvider }] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"), import("next/dist/server/after/after-context"),
      import("@/app/m/[restaurantSlug]/[menuSlug]/actions"), import("./payments/service"), import("./payments/recovery"), import("@/app/api/payments/order/start/route"),
      import("@/app/api/payments/webhook/route"), import("@/app/api/payments/recovery/retry/route"), import("@/app/payments/result/page"), import("@/app/m/[restaurantSlug]/[menuSlug]/page"),
      import("@/components/public-menu/public-menu-client"), import("@/components/ui/toast-provider"),
    ]);

    async function request<T>(url: string, run: (req: InstanceType<typeof web.NextRequest>) => T | Promise<T>, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
      const pathname = new URL(url, origin).pathname;
      const req = new web.NextRequest(new URL(url, origin), { ...init, headers: { host: "127.0.0.1:3101", ...init.headers } });
      const reqStore = requestRuntime.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const closes: (() => void)[] = [], tasks: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: item => { tasks.push(item); }, onClose: close => { closes.push(close); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => workUnit.workUnitAsyncStorage.run(reqStore, () => run(req)));
      closes.forEach(close => close());
      await Promise.all(tasks);
      return result;
    }

    const marker = `return-qa-${randomUUID()}`;
    async function tenant(slug: string) {
      const entry = await prisma.restaurant.create({ data: { name: "Fixture return menu", slug, status: "ACTIVE", orderingMode: "ORDER_ACTIVE", orderMode: "TABLE", paymentMode: "BOTH", currency: "TOMAN", timezone: "Asia/Tehran", takeawayEnabled: true } });
      restaurantIds.push(entry.id);
      return entry;
    }
    const restaurant = await tenant(marker), foreignRestaurant = await tenant(`${marker}-other`);
    const { id: restaurantId, slug, currency } = restaurant;
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 1, currency } });
    planId = plan.id;
    await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 3600_000), currentPeriodEnd: new Date(Date.now() + 3600_000) } });
    const owner = await prisma.user.create({ data: { email: `${marker}@example.invalid`, passwordHash: "fixture-hash" } });
    ownerId = owner.id;
    await prisma.restaurantUser.create({ data: { restaurantId, userId: owner.id, role: "RESTAURANT_OWNER" } });
    const token = await jwt.encode({ secret, salt: "mizino.session-token", token: { id: owner.id, role: "USER" } });
    const cookie = `mizino.session-token=${token}`;
    const category = await prisma.category.create({ data: { restaurantId, name: "Fixture dishes", slug: "dishes" } });
    const makeTable = (code: string, tenantId = restaurantId) => prisma.table.create({ data: { restaurantId: tenantId, name: `Fixture table ${code}`, code } });
    const seven = await makeTable("T07"), nine = await makeTable("T09"), outside = await makeTable("OTHER", foreignRestaurant.id);

    async function openMenu(href: string) {
      const url = new URL(href, origin);
      const menuSlug = url.pathname.split("/").at(-1)!;
      const element = await request(url.href, () => menuPage.default({ params: Promise.resolve({ restaurantSlug: slug, menuSlug }), searchParams: Promise.resolve(Object.fromEntries(url.searchParams)) }));
      const view = React.Children.toArray(element.props.children).find(child => React.isValidElement(child) && child.type === PublicMenuClient);
      assert.ok(React.isValidElement<React.ComponentProps<typeof PublicMenuClient>>(view));
      return view.props;
    }
    const tableHref = `/m/${slug}/${seven.publicToken}`;
    const session = (await openMenu(tableHref)).table!.sessionId;
    const anotherSession = (await openMenu(`/m/${slug}/${nine.publicToken}`)).table!.sessionId;
    assert.notEqual(seven.code, seven.publicToken);

    let ip = 1;
    async function order(key: string, tableOrder = true, itemCurrency = currency) {
      const ingredient = await prisma.inventoryResource.create({ data: { restaurantId, currency: itemCurrency, name: key, quantityMilli: 1_000 } });
      const item = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, name: key, slug: key, priceInCents: 165_000,
        inventoryRecipe: { base: [{ resourceId: ingredient.id, quantityMilli: 1_000 }], options: [] },
      } });
      const form = new FormData();
      for (const [name, value] of Object.entries({ restaurantSlug: slug, tableCode: tableOrder ? seven.publicToken : "", tableSessionId: tableOrder ? session : "",
        idempotencyKey: randomUUID(), paymentMethod: "ONLINE", fulfillmentType: tableOrder ? "DINE_IN" : "TAKEAWAY", cart: JSON.stringify([{ id: item.id, quantity: 1 }]),
      })) form.set(name, value);
      const placed = await request(tableHref, () => checkout.createTableOrder({ success: false, message: "" }, form), { method: "POST", headers: { "x-forwarded-for": `198.51.100.${ip++}` } });
      assert.ok(placed.success && placed.data, placed.message);
      const current = await prisma.order.findUniqueOrThrow({ where: { id: placed.data.orderId } });
      return { current, ingredient };
    }

    const begin = (body: unknown) => request("/api/payments/order/start", req => beginRoute.POST(req, undefined), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const beginFor = (orderId: string, tableSessionId?: string) => payments.startOrderPayment({ orderId, restaurantSlug: slug, tableSessionId });
    const retryInput = (paymentId: string) => ({ paymentId, accessToken: payments.paymentResultAccessToken(paymentId) });
    async function callback(authority: string, status: "OK" | "NOK") {
      const callbackUrl = new URL(bank.get(authority)!.callbackUrl);
      callbackUrl.searchParams.set("Authority", authority);
      callbackUrl.searchParams.set("Status", status);
      const response = await request(callbackUrl.href, req => callbackRoute.GET(req, undefined));
      assert.equal(response.status, 307);
      const result = new URL(response.headers.get("location")!);
      assert.equal(result.origin, origin);
      assert.equal(result.pathname, "/payments/result");
      assert.deepEqual([...result.searchParams.keys()], ["paymentId", "access"]);
      return result;
    }
    const paymentRow = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });
    const quantity = async (id: string) => (await prisma.inventoryResource.findUniqueOrThrow({ where: { id } })).quantityMilli;
    async function resultHtml(url: URL) {
      const view = await request(url.href, () => resultPage.default({ searchParams: Promise.resolve(Object.fromEntries(url.searchParams)) }));
      const noop = () => {};
      const router = { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop };
      return renderToStaticMarkup(React.createElement(AppRouterContext.Provider, { value: router }, React.createElement(ToastProvider, null, view)));
    }

    await t.test("an interrupted return and retry preserve the original table, payment, amount and reservation", async () => {
      const { current, ingredient } = await order("table-retry");
      assert.equal(current.tableSessionId, session);
      assert.equal(await quantity(ingredient.id), 0);
      assert.equal((await begin({ orderId: current.id, restaurantSlug: slug, tableSessionId: anotherSession })).status, 403);
      const first = await beginFor(current.id, session);
      assert.equal(bank.get(first.authority)!.amount, 1_650_000);
      const unsigned = new URL("/api/payments/webhook", origin);
      unsigned.searchParams.set("Authority", first.authority);
      unsigned.searchParams.set("Status", "OK");
      const response = await request(unsigned.href, req => callbackRoute.GET(req, undefined));
      assert.equal(response.headers.get("location"), null);
      assert.equal((await paymentRow(first.paymentId)).status, "PENDING");
      const canceled = await callback(first.authority, "NOK");
      assert.equal(canceled.searchParams.get("paymentId"), first.paymentId);
      assert.equal((await paymentRow(first.paymentId)).status, "PENDING");
      const result = await resultHtml(canceled);
      assert.ok(result.includes(`href="${tableHref}"`));
      assert.ok(result.includes(`/m/${slug}/orders/${current.id}?token=`));
      assert.ok(!result.includes(nine.publicToken));
      assert.ok(!result.includes(`/m/${slug}/${seven.code}"`));
      assert.match(result, /پرداخت دوبارهٔ همین سفارش/);
      assert.equal((await openMenu(tableHref)).table?.id, seven.id);
      const wrong = new URL(canceled);
      wrong.searchParams.set("access", "fixture-invalid");
      await assert.rejects(() => resultHtml(wrong), /NEXT_HTTP_ERROR_FALLBACK;404/);
      assert.equal((await begin({ paymentId: first.paymentId, accessToken: "fixture-invalid" })).status, 409);
      assert.equal((await begin({ ...retryInput(first.paymentId), orderId: current.id, tableSessionId: anotherSession, amount: 1 })).status, 400);

      const starting = bank.size;
      const retries = await Promise.all([begin(retryInput(first.paymentId)), begin(retryInput(first.paymentId))]);
      assert.ok(retries.some(response => response.status === 200));
      assert.ok(retries.every(response => [200, 409].includes(response.status)));
      const ready = await begin(retryInput(first.paymentId));
      assert.equal(ready.status, 200);
      const { data: { paymentUrl } } = await ready.json();
      for (const response of retries.filter(response => response.ok)) assert.equal((await response.json()).data.paymentUrl, paymentUrl);
      assert.equal(bank.size, starting);
      const secondAuthority = new URL(paymentUrl).pathname.split("/").at(-1)!;
      const second = bank.get(secondAuthority)!;
      assert.equal(second.amount, 1_650_000);
      assert.equal(second.orderId, current.id);
      assert.equal(await prisma.order.count({ where: { restaurantId } }), 1);
      assert.equal(await prisma.inventoryAllocation.count({ where: { orderId: current.id } }), 1);
      assert.equal(await quantity(ingredient.id), 0);
      second.verified = true;
      const paid = await callback(secondAuthority, "OK");
      assert.equal(paid.searchParams.get("paymentId"), first.paymentId);
      const paidHtml = await resultHtml(paid);
      assert.match(paidHtml, /پرداخت با موفقیت انجام شد/);
      assert.ok(paidHtml.includes(`href="${tableHref}"`));
      assert.doesNotMatch(paidHtml, /پرداخت دوبارهٔ همین سفارش/);
      assert.doesNotMatch(await resultHtml(canceled), /پرداخت دوبارهٔ همین سفارش/);
      assert.equal((await begin(retryInput(first.paymentId))).status, 409);
      await callback(secondAuthority, "OK");
      assert.equal(await prisma.payment.count({ where: { orderId: current.id, status: "SUCCEEDED" } }), 1);
    });

    await t.test("an unconfirmed payment stays pending and cannot resume after its amount or table association changes", async () => {
      const { current } = await order("failure-retry");
      const first = await beginFor(current.id, session);
      const failed = await callback(first.authority, "OK");
      assert.equal((await paymentRow(first.paymentId)).status, "PENDING");
      const publicCheck = await request("/api/payments/reconcile", () => payments.reconcilePaymentById(first.paymentId, failed.searchParams.get("access")!));
      assert.equal(publicCheck.status, "PENDING");
      assert.match(await resultHtml(failed), /پرداخت دوبارهٔ همین سفارش/);
      const inputs = retryInput(first.paymentId), starting = bank.size;
      await prisma.payment.update({ where: { id: first.paymentId }, data: { amountInCents: 1 } });
      assert.equal((await begin(inputs)).status, 409);
      await prisma.payment.update({ where: { id: first.paymentId }, data: { amountInCents: current.totalInCents } });

      for (const [tableId, tableSessionId] of [[seven.id, anotherSession], [outside.id, session]]) {
        await prisma.order.update({ where: { id: current.id }, data: { tableId, tableSessionId } });
        const html = await resultHtml(failed);
        assert.ok(html.includes(`/m/${slug}/main?skipTable=1`));
        assert.ok(!html.includes(outside.publicToken));
        assert.doesNotMatch(html, /پرداخت دوبارهٔ همین سفارش/);
        assert.equal((await begin(inputs)).status, 409);
      }
      await prisma.order.update({ where: { id: current.id }, data: { tableId: seven.id, tableSessionId: session } });
      assert.equal(bank.size, starting);
      assert.equal((await begin(inputs)).status, 200);
      assert.equal(bank.size, starting);
    });

    await t.test("the original deadline controls retry before the expiry worker releases the stock", async () => {
      const { current, ingredient } = await order("expired-retry");
      const initial = await beginFor(current.id, session);
      const canceled = await callback(initial.authority, "NOK");
      await prisma.order.update({ where: { id: current.id }, data: { onlinePaymentExpiresAt: new Date(Date.now() - 100) } });
      const shown = await resultHtml(canceled);
      assert.match(shown, /مهلت پرداخت سفارش پایان یافت/);
      assert.doesNotMatch(shown, /پرداخت دوبارهٔ همین سفارش/);
      assert.ok(shown.includes(tableHref));
      const denied = await begin(retryInput(initial.paymentId));
      assert.equal(denied.status, 409);
      assert.equal((await denied.json()).errorCode, "ORDER_PAYMENT_EXPIRED");
      assert.equal(await quantity(ingredient.id), 0);
      await recovery.expireStalePayments({ restaurantId });
      assert.equal(await quantity(ingredient.id), 1_000);
      assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: current.id } })).status, "CANCELLED");
      assert.equal(await prisma.payment.count({ where: { orderId: current.id } }), 1);
    });

    await t.test("takeaway returns to the public menu and retries with no table context", async () => {
      const { current } = await order("takeaway-retry", false);
      const first = await beginFor(current.id);
      const canceled = await callback(first.authority, "NOK"), html = await resultHtml(canceled);
      assert.ok(html.includes(`/m/${slug}/main?skipTable=1`));
      assert.ok(!html.includes(seven.publicToken));
      assert.equal((await openMenu(`/m/${slug}/main?skipTable=1`)).table, null);
      assert.equal((await begin(retryInput(first.paymentId))).status, 200);
      const updated = await prisma.order.findUniqueOrThrow({ where: { id: current.id } });
      assert.equal(updated.tableId, null);
      assert.equal(updated.tableSessionId, null);
      assert.equal(updated.fulfillmentType, "TAKEAWAY");
    });

    await t.test("a gateway initialization failure leaves the existing order available for another attempt", async () => {
      const { current } = await order("provider-initialization");
      delete process.env.ZARINPAL_MERCHANT_ID;
      try {
        await assert.rejects(() => beginFor(current.id, session));
        const receipt = await prisma.payment.findFirstOrThrow({ where: { restaurantId, orderId: current.id } });
        assert.equal(receipt.status, "FAILED");
        assert.equal(receipt.providerPaymentId, null);
      } finally {
        process.env.ZARINPAL_MERCHANT_ID = env.ZARINPAL_MERCHANT_ID;
      }
      const recovered = await beginFor(current.id, session);
      assert.equal(bank.get(recovered.authority)?.orderId, current.id);
      assert.equal(await prisma.inventoryAllocation.count({ where: { orderId: current.id } }), 1);
    });

    await t.test("an authenticated owner still recovers a retryable payment through the management route", async () => {
      const { current } = await order("management-retry");
      const first = await beginFor(current.id, session);
      await prisma.payment.update({ where: { id: first.paymentId }, data: { status: "FAILED", failureReason: "PAY_502: fixture connection error" } });
      const recovered = await request("/api/payments/recovery/retry", req => staffRecoveryRoute.POST(req, undefined), { method: "POST",
        headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ paymentId: first.paymentId, restaurantSlug: slug }),
      });
      assert.equal(recovered.status, 200);
      const result = await recovered.json();
      assert.ok(result.data.traceId);
      const authority = new URL(result.data.paymentUrl).pathname.split("/").at(-1)!;
      assert.equal(bank.get(authority)?.orderId, current.id);
      assert.equal(await prisma.auditLog.count({ where: { restaurantId, entityId: first.paymentId, action: "payment.recovery_retried", actorUserId: owner.id } }), 1);
    });

    await t.test("the owner can switch to rials without changing a historical toman checkout, its payment, or financial reports", async () => {
      const [settings, tracking, analytics, orderLists, exportsRoute] = await Promise.all([
        import("@/app/dashboard/[restaurantSlug]/actions"), import("./customer-orders"), import("./restaurant-analytics"),
        import("@/app/dashboard/[restaurantSlug]/orders/order-data"), import("@/app/api/dashboard/[restaurantSlug]/exports/[resource]/route"),
      ]);
      const { current: historical } = await order("currency-historical-toman");
      assert.equal(historical.currency, "TOMAN");
      const before = await analytics.getRestaurantAnalytics(restaurantId, "today", new Date(), "TOMAN");
      const saveCurrency = async (unit: string) => {
        const form = new FormData();
        for (const [name, value] of Object.entries({ restaurantSlug: slug, slug, name: restaurant.name, currency: unit, locale: restaurant.locale, timezone: restaurant.timezone })) {
          form.set(name, value);
        }
        const result = await request(`/dashboard/${slug}/settings`, () => settings.saveRestaurantProfile(form), { method: "POST", headers: { cookie } });
        assert.equal(result.success, true, result.message);
        assert.equal((await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId } })).currency, unit);
      };
      await saveCurrency("IRR");
      try {
        const first = await beginFor(historical.id, session);
        assert.equal(bank.get(first.authority)?.amount, 1_650_000);
        await callback(first.authority, "NOK");
        const retry = await payments.startOrderPayment(retryInput(first.paymentId));
        assert.equal(bank.get(retry.authority)?.amount, 1_650_000);
        bank.get(retry.authority)!.verified = true;
        const result = await callback(retry.authority, "OK");
        const receipt = await paymentRow(retry.paymentId);
        assert.deepEqual([receipt.currency, receipt.amountInCents, receipt.status], ["TOMAN", 165_000, "SUCCEEDED"]);
        assert.match(await resultHtml(result), /تومان/);
        const trackingUrl = new URL(tracking.orderTrackingHref(restaurant, historical)!, origin);
        const view = await tracking.readTrackedOrder(slug, historical.id, trackingUrl.searchParams.get("token")!);
        assert.deepEqual([view.currency, view.total, view.paid], ["TOMAN", 165_000, 165_000]);

        const { current: recent } = await order("currency-recent-irr", true, "IRR");
        assert.equal(recent.currency, "IRR");
        const rialPayment = await beginFor(recent.id, session);
        assert.equal(bank.get(rialPayment.authority)?.amount, 165_000);
        bank.get(rialPayment.authority)!.verified = true;
        await callback(rialPayment.authority, "OK");
        assert.equal((await paymentRow(rialPayment.paymentId)).currency, "IRR");

        const kitchen = await request(`/kitchen/${slug}`, () => orderLists.getKitchenOrders(slug), { headers: { cookie } });
        assert.equal(kitchen.orders.find(entry => entry.id === historical.id)?.currency, "TOMAN");
        assert.equal(kitchen.orders.find(entry => entry.id === recent.id)?.currency, "IRR");
        const [tomans, rials] = await Promise.all([
          analytics.getRestaurantAnalytics(restaurantId, "today", new Date(), "TOMAN"),
          analytics.getRestaurantAnalytics(restaurantId, "today"),
        ]);
        assert.deepEqual(new Set(tomans.currencyOptions), new Set(["IRR", "TOMAN"]));
        assert.equal(tomans.revenue.selected - before.revenue.selected, 165_000);
        assert.equal(rials.reportCurrency, "IRR");
        assert.equal(rials.revenue.selected, 165_000);

        const response = await request(`/api/dashboard/${slug}/exports/orders`, req => exportsRoute.GET(req, {
          params: Promise.resolve({ restaurantSlug: slug, resource: "orders" }),
        }), { headers: { cookie } });
        assert.equal(response.status, 200);
        const lines = (await response.text()).split(/\r?\n/);
        assert.match(lines[0], /"totalInCents","currency"/);
        assert.match(lines.find(line => line.includes(historical.id))!, /"165000","TOMAN"/);
        assert.match(lines.find(line => line.includes(recent.id))!, /"165000","IRR"/);
      } finally {
        await saveCurrency("TOMAN");
      }
    });

    await t.test("an unverified legacy unit blocks a new attempt and a verified old receipt goes to cashier review", async () => {
      const legacy = await prisma.order.create({ data: { restaurantId, orderNumber: 1_000, status: "NEW", totalInCents: 35_000 } });
      const authority = "fixture-legacy-currency-ambiguous";
      const pending = await prisma.payment.create({ data: {
        restaurantId, orderId: legacy.id, provider: "ZARINPAL", providerPaymentId: authority, currency: "TOMAN", amountInCents: 35_000, status: "PENDING",
      } });
      const denied = await begin({ orderId: legacy.id, restaurantSlug: slug });
      assert.equal(denied.status, 409);
      assert.equal((await denied.json()).errorCode, "ORDER_PAYMENT_CURRENCY_UNVERIFIED");
      bank.set(authority, { amount: 350_000, orderId: legacy.id, verified: true, reference: 499_999, callbackUrl: `${origin}/api/payments/webhook` });
      const legacyCallback = await request(`/api/payments/webhook?${new URLSearchParams({ Authority: authority, Status: "OK" })}`, req => callbackRoute.GET(req, undefined));
      assert.equal(legacyCallback.headers.get("location"), null);
      const result = new URL(`/payments/result?${new URLSearchParams({ paymentId: pending.id, access: payments.paymentResultAccessToken(pending.id) })}`, origin);
      assert.match(await resultHtml(result), /وجه دریافت شد و نیازمند پیگیری است/);
      assert.match(await resultHtml(result), /تومان/);
      const receipt = await paymentRow(pending.id);
      assert.deepEqual([receipt.status, receipt.currency, receipt.orderReviewReason], ["SUCCEEDED", "TOMAN", "AMOUNT_MISMATCH"]);
      const updated = await prisma.order.findUniqueOrThrow({ where: { id: legacy.id } });
      assert.equal(updated.currency, null);
      assert.equal(updated.refundFollowupUserId, owner.id);
    });

    await t.test("guest gateway responses are actionable Persian while the original error and trace codes survive", async () => {
      const reconcileRoute = await import("@/app/api/payments/reconcile/route");
      const { current } = await order("guest-payment-messages");
      const inaccessible = await begin({ orderId: current.id, restaurantSlug: slug, tableSessionId: anotherSession });
      assert.equal(inaccessible.status, 403);
      const denied = await inaccessible.json();
      assert.equal(denied.errorCode, "ORDER_PAYMENT_UNAVAILABLE");
      assert.match(denied.message, /پیگیری/);
      assert.doesNotMatch(denied.message, /Online payment/);
      assert.equal(denied.appError.traceId, inaccessible.headers.get("x-trace-id"));

      const started = await beginFor(current.id, session);
      const reconcile = (accessToken: string) => request("/api/payments/reconcile", req => reconcileRoute.POST(req, undefined), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paymentId: started.paymentId, accessToken }),
      });
      const forbidden = await reconcile("invalid-access-token-only-for-fixture");
      assert.equal(forbidden.status, 400);
      assert.match((await forbidden.json()).message, /لینک بررسی پرداخت معتبر نیست/);

      const bankFetch = globalThis.fetch;
      globalThis.fetch = async () => Response.json({}, { status: 502 });
      try {
        const pending = await reconcile(payments.paymentResultAccessToken(started.paymentId));
        assert.equal(pending.status, 202);
        assert.match((await pending.json()).message, /بررسی دوباره پرداخت/);
      } finally {
        globalThis.fetch = bankFetch;
      }
      const waiting = await reconcile(payments.paymentResultAccessToken(started.paymentId));
      const waitingResult = await waiting.json();
      assert.equal(waitingResult.data.status, "PENDING");
      assert.match(waitingResult.message, /بررسی دوباره پرداخت/);
      bank.get(started.authority)!.verified = true;
      const confirmed = await reconcile(payments.paymentResultAccessToken(started.paymentId));
      assert.equal((await confirmed.json()).data.status, "SUCCEEDED");
      const missing = await request("/api/payments/webhook", req => callbackRoute.GET(req, undefined));
      assert.equal(missing.status, 400);
      assert.match((await missing.json()).message, /لینک بازگشت از درگاه/);
    });
  } finally {
    runtime.React = originalReact;
    globalThis.fetch = originalFetch;
    await prisma.payment.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    if (ownerId) await prisma.user.deleteMany({ where: { id: ownerId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
