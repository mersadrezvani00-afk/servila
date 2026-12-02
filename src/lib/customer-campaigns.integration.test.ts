import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { customerLoyaltySettings } from "./customer-account-options";
import { customerCampaignSettings } from "./customer-campaign-options";
import { getCampaignAudience, getCustomerEngagementReport } from "./customer-engagement";
import { runCustomerCampaigns } from "./customer-campaigns";
import { encryptSmsSetting } from "./sms/settings-crypto";
import { isoToPersian, persianToISO } from "./persian-date";

test("targeted campaigns: local-only fixtures, fake SMS and production safeguards", { skip: process.env.CUSTOMER_CAMPAIGN_DB_TESTS !== "1" }, async (t) => {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname));
  const marker = `campaign-test-${randomUUID()}`;
  const now = new Date("2026-10-03T10:00:00+03:30");
  const old = new Date(now.valueOf() - 60 * 86_400_000);
  const birth = isoToPersian("2026-10-03")!;
  const birthday = persianToISO(1370, birth.month, birth.day)!;
  const settings = { ...customerCampaignSettings(null), dailyLimit: 20, monthlyLimit: 50, birthday: { ...customerCampaignSettings(null).birthday, enabled: true, templateId: "123" }, reengagement: { ...customerCampaignSettings(null).reengagement, enabled: true, templateId: "456" } };
  const restaurants: string[] = [];
  const plans: string[] = [];
  let sequence = 0;
  const calls: { rid: string; to: string; template: string }[] = [];
  const fake: Parameters<typeof runCustomerCampaigns>[1] = async (route, input) => { assert.equal(route.target, "customer"); assert.ok("restaurantId" in route && restaurants.includes(route.restaurantId)); calls.push({ rid: "restaurantId" in route ? route.restaurantId : "", to: input.to, template: input.templateId }); return { success: true, messageId: "test-no-real-sms" }; };
  async function fixture() {
    const slug = `${marker}-${++sequence}`;
    const plan = await prisma.subscriptionPlan.create({ data: { name: slug, slug, currency: "TOMAN", priceInCents: 0, interval: "MONTHLY", smsEnabled: true, smsLimitPerMonth: 100 } }); plans.push(plan.id);
    const r = await prisma.restaurant.create({ data: { name: marker, slug, currency: "TOMAN", customerAccountEnabled: true, customerCampaignSetting: { create: { enabled: true, settings } }, smsSetting: { create: { enabled: true, username: encryptSmsSetting("fake"), password: encryptSmsSetting("never-send"), baseNumber: "1000" } }, subscriptions: { create: { planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date("2026-01-01"), currentPeriodEnd: new Date("2035-01-01") } } } }); restaurants.push(r.id);
    return { ...r, planId: plan.id };
  }
  async function member(rid: string, n: number, data: { marketingConsent?: boolean; birthday?: string | null; isActive?: boolean } = {}) { return prisma.customerAccount.create({ data: { restaurantId: rid, phone: `0912${String(n).padStart(7, "0")}`, name: `مشتری ${n}`, marketingConsent: true, lastLoginAt: now, ...data } }); }
  async function purchase(rid: string, cid: string | null, phone: string, at = old, status: "COMPLETED" | "CANCELLED" = "COMPLETED", currency = "TOMAN") { return prisma.order.create({ data: { restaurantId: rid, customerAccountId: cid, customerPhone: phone, orderNumber: ++sequence, totalInCents: 100000, createdAt: at, status, payments: { create: { restaurantId: rid, currency, amountInCents: 100000, status: "SUCCEEDED", provider: "CASH", paidAt: at, createdAt: at } } } }); }
  const run = (rid: string, at = now, maxMessages = 20, send = fake) => runCustomerCampaigns({ scope: { type: "restaurant", restaurantId: rid }, now: at, maxMessages }, send);
  try {
    await t.test("tenant-scoped paid reports include guest purchases, not canceled or wrong currency", async () => {
      const a = await fixture(), b = await fixture();
      const c = await member(a.id, 1), foreign = await member(b.id, 1);
      for (let i = 0; i < 5; i++) await purchase(a.id, i ? c.id : null, i ? c.phone : "+98 9120000001");
      await purchase(a.id, c.id, c.phone, now, "CANCELLED"); await purchase(a.id, c.id, c.phone, now, "COMPLETED", "USD");
      const report = await getCustomerEngagementReport({ restaurantId: a.id, currency: a.currency, settings, loyalty: customerLoyaltySettings(null), segment: "dormant" }, now);
      assert.equal(report.summary.loyal, 1); assert.equal(report.summary.dormant, 1); assert.equal(report.customers[0].paidOrders, 5); assert.equal(report.customers[0].totalPaid, BigInt(500000)); assert.equal(report.customers[0].lastPurchaseAt?.toISOString(), old.toISOString());
      const isolated = await getCustomerEngagementReport({ restaurantId: b.id, currency: b.currency, settings, loyalty: customerLoyaltySettings(null) }, now);
      assert.equal(isolated.customers[0].id, foreign.id); assert.equal(isolated.customers[0].paidOrders, 0);
    });
    await t.test("opt-out and inactive members never receive SMS; repeat and parallel scans dedupe", async () => {
      const r = await fixture(); await member(r.id, 2, { birthday }); await member(r.id, 3, { birthday, marketingConsent: false }); await member(r.id, 4, { birthday, isActive: false });
      const before = calls.length; await Promise.all([run(r.id), run(r.id)]); await run(r.id);
      assert.equal(calls.length - before, 1); assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, status: "SENT" } }), 1);
    });
    await t.test("birthday wins over reengagement; cooldown prevents a second message", async () => {
      const r = await fixture(), c = await member(r.id, 5, { birthday }); await purchase(r.id, c.id, c.phone);
      const before = calls.length; await run(r.id); assert.equal(calls.length - before, 1); assert.equal(calls.at(-1)?.template, "123");
      assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, reasonCode: "COOLDOWN" } }), 1);
    });
    await t.test("daily and monthly caps remain safe under concurrent scans", async () => {
      const r = await fixture(); await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { settings: { ...settings, dailyLimit: 2, monthlyLimit: 2 } } });
      for (let n = 6; n < 10; n++) await member(r.id, n, { birthday });
      const before = calls.length; await Promise.all([run(r.id), run(r.id)]); assert.equal(calls.length - before, 2);
      const tomorrow = new Date(now.valueOf() + 86_400_000); const nextBirth = isoToPersian("2026-10-04")!; await member(r.id, 10, { birthday: persianToISO(1370, nextBirth.month, nextBirth.day)! });
      await run(r.id, tomorrow); assert.equal(calls.length - before, 2);
    });
    await t.test("plan quota accounts for OTP/manual reservations and campaign reservations", async () => {
      const r = await fixture(); await prisma.subscriptionPlan.update({ where: { id: r.planId }, data: { smsLimitPerMonth: 2 } });
      await member(r.id, 11, { birthday }); await member(r.id, 12, { birthday });
      await prisma.customerOtpChallenge.create({ data: { restaurantId: r.id, phone: "09120000099", codeHash: "fake-hash", ipHash: "fake", expiresAt: new Date(now.valueOf() + 300000) } });
      await prisma.auditLog.create({ data: { restaurantId: r.id, entityId: "test-reservation", action: "customer.club_message_queued", entityType: "CustomerAccount", createdAt: now, metadata: { traceId: randomUUID() } } });
      const before = calls.length; await run(r.id); assert.equal(calls.length, before);
      await prisma.customerOtpChallenge.deleteMany({ where: { restaurantId: r.id } }); await prisma.auditLog.deleteMany({ where: { restaurantId: r.id, action: "customer.club_message_queued" } });
      await run(r.id); assert.equal(calls.length - before, 2);
    });
    await t.test("scheduled window is honored, without late or early SMS", async () => {
      const r = await fixture(); await member(r.id, 13, { birthday }); const before = calls.length;
      await run(r.id, new Date("2026-10-03T09:59:00+03:30")); await run(r.id, new Date("2026-10-03T21:00:00+03:30")); assert.equal(calls.length, before);
    });
    await t.test("no automatic retry after an ambiguous provider response", async () => {
      const r = await fixture(); await member(r.id, 14, { birthday }); let attempted = 0;
      const uncertain: typeof fake = async () => { attempted++; throw new Error("timeout: provider may already have accepted"); };
      const first = await run(r.id, now, 20, uncertain); await run(r.id, now, 20, uncertain);
      const unconfirmed = await prisma.customerCampaignDelivery.findFirstOrThrow({ where: { restaurantId: r.id, status: "UNKNOWN" } });
      assert.equal(unconfirmed.currencySnapshot, null); assert.equal(unconfirmed.couponIdSnapshot, null); assert.equal(unconfirmed.sentAtSnapshot, null);
      assert.equal(attempted, 1); assert.equal(first.unknown, 1); assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, status: "UNKNOWN" } }), 1);
    });
    await t.test("revoked consent is rechecked after the queue is created", async () => {
      const r = await fixture(); const first = await member(r.id, 15, { birthday }); const second = await member(r.id, 16, { birthday });
      const revoke: typeof fake = async (route, input) => { const other = input.to === first.phone ? second : first; await prisma.customerAccount.update({ where: { id: other.id }, data: { marketingConsent: false } }); return fake!(route, input); };
      const before = calls.length; await run(r.id, now, 1, revoke); await run(r.id); assert.equal(calls.length - before, 1); assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, reasonCode: "CONSENT" } }), 1);
    });
    await t.test("a new purchase invalidates queued reengagement", async () => {
      const r = await fixture(), a = await member(r.id, 17), b = await member(r.id, 18); await purchase(r.id, a.id, a.phone); await purchase(r.id, b.id, b.phone);
      const buy: typeof fake = async (route, input) => { const other = input.to === a.phone ? b : a; await purchase(r.id, other.id, other.phone, now); return fake!(route, input); };
      const before = calls.length; await run(r.id, now, 1, buy); await run(r.id); assert.equal(calls.length - before, 1); assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, reasonCode: "INELIGIBLE" } }), 1);
    });
    await t.test("purchase-cycle dedupe prevents daily reminders but allows a later new cycle", async () => {
      const r = await fixture(), c = await member(r.id, 19); await purchase(r.id, c.id, c.phone);
      const before = calls.length; await run(r.id);
      // The worker clock is injected; align the fixture log's database clock too.
      // Otherwise this test starts failing as the wall clock moves past `now`.
      await prisma.smsDeliveryLog.updateMany({ where: { restaurantId: r.id, eventType: "LOYALTY_MESSAGE" }, data: { createdAt: now } });
      const later = new Date(now.valueOf() + 31 * 86_400_000); await run(r.id, later); assert.equal(calls.length - before, 1);
      await purchase(r.id, c.id, c.phone, new Date(now.valueOf() - 31 * 86_400_000)); await run(r.id, later); assert.equal(calls.length - before, 2);
    });
    await t.test("configuration, subscription and account shutdown fail closed", async () => {
      const r = await fixture(); await member(r.id, 20, { birthday }); const before = calls.length;
      await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { enabled: false } }); await run(r.id);
      await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { enabled: true } }); await prisma.subscriptionPlan.update({ where: { id: r.planId }, data: { smsEnabled: false } }); await run(r.id);
      await prisma.subscriptionPlan.update({ where: { id: r.planId }, data: { smsEnabled: true, allowOrdering: false } }); await run(r.id);
      await prisma.subscriptionPlan.update({ where: { id: r.planId }, data: { allowOrdering: true } }); await prisma.restaurantSmsSetting.update({ where: { restaurantId: r.id }, data: { adminDisabled: true } }); await run(r.id);
      await prisma.restaurantSmsSetting.update({ where: { restaurantId: r.id }, data: { adminDisabled: false } }); await prisma.restaurant.update({ where: { id: r.id }, data: { customerAccountEnabled: false } }); await run(r.id);
      assert.equal(calls.length, before);
    });
    await t.test("confirmed send freezes dispatch currency/code/time even if configuration changes in flight", async () => {
      const r = await fixture(), c = await member(r.id, 31, { birthday });
      await prisma.customerAccount.update({ where: { id: c.id }, data: { createdAt: old } });
      const cp = await prisma.customerCoupon.create({ data: { restaurantId: r.id, code: "ACTUAL_SENT", title: "test", kind: "FIXED", value: 10000, currency: "TOMAN", expiresAt: new Date("2030-01-01") } });
      await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { settings: { ...settings, birthday: { ...settings.birthday, couponId: cp.id, message: "پیشنهاد {coupon}" } } } });
      const changed: typeof fake = async (route, input) => {
        assert.equal(input.params[0], "پیشنهاد ACTUAL_SENT");
        await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { settings } });
        await prisma.restaurant.update({ where: { id: r.id }, data: { currency: "IRR" } });
        await new Promise(resolve => setTimeout(resolve, 15));
        return fake!(route, input);
      };
      const result = await run(r.id, now, 1, changed); assert.equal(result.sent, 1);
      const row = await prisma.customerCampaignDelivery.findFirstOrThrow({ where: { restaurantId: r.id, status: "SENT" } });
      assert.equal(row.couponIdSnapshot, cp.id); assert.equal(row.currencySnapshot, "TOMAN");
      assert.ok(row.sentAtSnapshot && row.sentAtSnapshot.valueOf() >= now.valueOf() + 15);
      await run(r.id); const retained = await prisma.customerCampaignDelivery.findUniqueOrThrow({ where: { id: row.id } });
      assert.equal(retained.couponIdSnapshot, cp.id); assert.equal(retained.sentAtSnapshot?.toISOString(), row.sentAtSnapshot?.toISOString());
    });
    await t.test("a selected code absent from the dispatched text is not a coupon-attributed message", async () => {
      const r = await fixture(); await member(r.id, 32, { birthday });
      const cp = await prisma.customerCoupon.create({ data: { restaurantId: r.id, code: "NOT_IN_TEXT", title: "test", kind: "FIXED", value: 10000, currency: "TOMAN", expiresAt: new Date("2030-01-01") } });
      await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { settings: { ...settings, birthday: { ...settings.birthday, couponId: cp.id, message: "تولدت مبارک" } } } });
      await run(r.id); const row = await prisma.customerCampaignDelivery.findFirstOrThrow({ where: { restaurantId: r.id, status: "SENT" } });
      assert.equal(row.couponIdSnapshot, null); assert.equal(row.currencySnapshot, "TOMAN"); assert.ok(row.sentAtSnapshot);
    });
    await t.test("foreign coupon cannot be included in restaurant marketing", async () => {
      const a = await fixture(), b = await fixture(); const c = await member(a.id, 21, { birthday });
      const foreign = await prisma.customerCoupon.create({ data: { restaurantId: b.id, code: "OTHER", title: "foreign", kind: "FIXED", value: 100, currency: "TOMAN", expiresAt: new Date("2030-01-01") } });
      await prisma.customerCampaignSetting.update({ where: { restaurantId: a.id }, data: { settings: { ...settings, birthday: { ...settings.birthday, couponId: foreign.id, message: "{coupon}" } } } });
      const before = calls.length; await run(a.id); assert.equal(calls.length, before);
      await assert.rejects(() => prisma.customerCampaignDelivery.create({ data: { restaurantId: b.id, customerId: c.id, traceId: randomUUID(), kind: "BIRTHDAY", dedupeKey: "bad", campaignDay: "2026-10-03", scheduledAt: now } }));
    });
    await t.test("stale in-flight sends become UNKNOWN, not another provider request", async () => {
      const r = await fixture(), c = await member(r.id, 22, { birthday }); await prisma.customerCampaignDelivery.create({ data: { restaurantId: r.id, customerId: c.id, traceId: randomUUID(), kind: "BIRTHDAY", dedupeKey: "birthday:1405", campaignDay: "2026-10-03", scheduledAt: now, status: "SENDING", claimedAt: new Date(now.valueOf() - 660000) } });
      const before = calls.length; await run(r.id); assert.equal(calls.length, before); assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, status: "UNKNOWN" } }), 1);
    });
    await t.test("manual marketing cooldown is applied before audience pagination", async () => {
      const r = await fixture(), a = await member(r.id, 23, { birthday }), b = await member(r.id, 24, { birthday });
      await prisma.auditLog.create({ data: { restaurantId: r.id, entityId: a.id, entityType: "CustomerAccount", action: "customer.club_message_queued", createdAt: now, metadata: { traceId: randomUUID() } } });
      const audience = await getCampaignAudience({ restaurantId: r.id, currency: r.currency, settings, kind: "BIRTHDAY", excludeCoolingDown: true, limit: 1 }, now);
      assert.equal(audience[0].id, b.id); const before = calls.length; await run(r.id); assert.equal(calls.length - before, 1); assert.equal(calls.at(-1)?.to, b.phone);
    });
    await t.test("unclaimed yesterday's queue expires rather than sending a late birthday", async () => {
      const r = await fixture(), c = await member(r.id, 25); await prisma.customerCampaignDelivery.create({ data: { restaurantId: r.id, customerId: c.id, traceId: randomUUID(), kind: "BIRTHDAY", dedupeKey: "birthday:1405", campaignDay: "2026-10-02", scheduledAt: new Date(now.valueOf() - 86400000) } });
      const before = calls.length; await run(r.id); assert.equal(calls.length, before); assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, status: "SKIPPED", reasonCode: "EXPIRED" } }), 1);
    });
    await t.test("a group-only coupon is never messaged to a member who cannot claim it", async () => {
      const r = await fixture(), fresh = await member(r.id, 26, { birthday }), oldMember = await member(r.id, 27, { birthday });
      await prisma.customerAccount.update({ where: { id: fresh.id }, data: { createdAt: new Date(now.valueOf() - 86400000) } });
      await prisma.customerAccount.update({ where: { id: oldMember.id }, data: { createdAt: old } });
      const cp = await prisma.customerCoupon.create({ data: { restaurantId: r.id, code: "NEW_ONLY", title: "new", kind: "FIXED", value: 5000, currency: "TOMAN", createdAt: old, expiresAt: new Date("2030-01-01") } });
      await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { settings: { ...settings, birthday: { ...settings.birthday, couponId: cp.id, message: "{coupon}" }, groupOffers: { new: { enabled: true, title: "جدید", couponId: cp.id } } } } });
      const before = calls.length; await run(r.id);
      assert.equal(calls.length - before, 1); assert.equal(calls.at(-1)?.to, fresh.phone);
      assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, customerId: oldMember.id, status: "SKIPPED", reasonCode: "COUPON" } }), 1);
    });
  } finally {
    if (restaurants.length) {
      await prisma.smsDeliveryLog.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.auditLog.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.order.deleteMany({ where: { restaurantId: { in: restaurants } } });
      await prisma.restaurant.deleteMany({ where: { id: { in: restaurants }, name: marker } });
    }
    if (plans.length) await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans }, name: { startsWith: marker } } });
    await prisma.$disconnect();
  }
});
