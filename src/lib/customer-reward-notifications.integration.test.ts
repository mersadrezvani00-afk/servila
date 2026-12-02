import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { customerLoyaltySettings } from "./customer-account-options";
import { customerCampaignSettings } from "./customer-campaign-options";
import { getCampaignAudience } from "./customer-engagement";
import { runCustomerCampaigns } from "./customer-campaigns";
import { encryptSmsSetting } from "./sms/settings-crypto";
import { getCustomerClubData } from "./customer-club";

test("reward SMS: read-only projected points, tenant isolation and fake provider", { skip: process.env.CUSTOMER_REWARD_NOTIFICATION_DB_TESTS !== "1" }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.equal(url.port, "15432"); assert.equal(url.pathname, "/qr_customer_insights_test");
  const marker = `reward-sms-${randomUUID()}`;
  const now = new Date("2026-10-10T10:00:00+03:30");
  const at = new Date(now.valueOf() - 2 * 86400000);
  const defaults = customerCampaignSettings(null);
  const settings = { ...defaults, customerCooldownDays: 1, rewardReady: { ...defaults.rewardReady, enabled: true, templateId: "111" }, rewardExpiring: { ...defaults.rewardExpiring, enabled: true, templateId: "222" } };
  const loyalty = { ...customerLoyaltySettings(null), enabled: true, pointsUnit: 10000, rewardPoints: 10 };
  const restaurants: string[] = [], plans: string[] = [];
  let sequence = 0;
  const calls: { rid: string; to: string; template: string; message: string }[] = [];
  const fake: Parameters<typeof runCustomerCampaigns>[1] = async (route, input) => {
    assert.equal(route.target, "customer"); assert.ok("restaurantId" in route && restaurants.includes(route.restaurantId));
    calls.push({ rid: "restaurantId" in route ? route.restaurantId : "", to: input.to, template: input.templateId, message: input.params[0] });
    return { success: true, messageId: "fake-no-real-sms" };
  };
  async function fixture() {
    const slug = `${marker}-${++sequence}`;
    const plan = await prisma.subscriptionPlan.create({ data: { name: slug, slug, priceInCents: 0, currency: "TOMAN", interval: "MONTHLY", smsEnabled: true, smsLimitPerMonth: 100 } }); plans.push(plan.id);
    const r = await prisma.restaurant.create({ data: { name: marker, slug, currency: "TOMAN", customerAccountEnabled: true, loyaltySettings: loyalty,
      customerCampaignSetting: { create: { enabled: true, settings } }, smsSetting: { create: { enabled: true, username: encryptSmsSetting("fake"), password: encryptSmsSetting("fake-password"), baseNumber: "1000" } },
      subscriptions: { create: { planId: plan.id, status: "ACTIVE", currentPeriodStart: new Date("2026-01-01"), currentPeriodEnd: new Date("2035-01-01") } } } }); restaurants.push(r.id); return r;
  }
  async function member(rid: string, patch = {}) { return prisma.customerAccount.create({ data: { restaurantId: rid, phone: `0912${String(++sequence).padStart(7, "0")}`, name: "عضو آزمایشی", marketingConsent: true, ...patch } }); }
  async function purchase(rid: string, cid: string | null, phone: string, total = 100000, currency = "TOMAN") {
    return prisma.order.create({ data: { restaurantId: rid, customerAccountId: cid, customerPhone: phone, orderNumber: ++sequence, totalInCents: total, status: "COMPLETED", createdAt: at,
      payments: { create: { restaurantId: rid, currency, amountInCents: total, provider: "CASH", status: "SUCCEEDED", createdAt: at, paidAt: at } } } });
  }
  async function reward(rid: string, cid: string, patch = {}) { return prisma.customerReward.create({ data: { restaurantId: rid, customerId: cid, sourceKey: randomUUID(), title: "هدیهٔ آزمایشی", kind: "FIXED", value: 10000, currency: "TOMAN", expiresAt: new Date(now.valueOf() + 86400000), createdAt: at, ...patch } }); }
  const audience = (rid: string, kind: "REWARD_READY" | "REWARD_EXPIRING", extra = {}, when = now) => getCampaignAudience({ restaurantId: rid, currency: "TOMAN", settings, kind, ...extra }, when);
  const run = (rid: string, when = now) => runCustomerCampaigns({ scope: { type: "restaurant", restaurantId: rid }, now: when, maxMessages: 20 }, fake);
  try {
    await t.test("threshold is detected without club login or ledger writes; consent and tenant checked", async () => {
      const a = await fixture(), b = await fixture();
      const c = await member(a.id), foreign = await member(b.id), optedOut = await member(a.id, { marketingConsent: false }), inactive = await member(a.id, { isActive: false });
      for (const [rid, person] of [[a.id,c],[b.id,foreign],[a.id,optedOut],[a.id,inactive]] as const) await purchase(rid, null, `+98 ${person.phone.slice(1)}`);
      const rows = await audience(a.id, "REWARD_READY"); assert.deepEqual(rows.map((r) => r.id), [c.id]); assert.equal(rows[0].notificationKey, "reward-ready:10:initial");
      assert.equal((await audience(a.id, "REWARD_READY", { customerId: foreign.id })).length, 0);
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: a.id } }), 0); assert.equal(await prisma.customerReward.count({ where: { restaurantId: a.id } }), 0);
      const before = calls.length; await Promise.all([run(a.id),run(a.id)]); await run(a.id);
      assert.equal(calls.length - before, 1); assert.equal(calls.at(-1)?.template, "111"); assert.ok(calls.at(-1)?.message.includes("پاداش وفاداری"));
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: a.id } }), 0);
    });
    await t.test("frozen spend/visit rules, zero markers and refund corrections match entitlement", async () => {
      const r = await fixture(), c = await member(r.id); const o = await purchase(r.id,c.id,c.phone,100000);
      await prisma.customerPointEntry.create({ data: { restaurantId: r.id, customerId: c.id, orderId: o.id, sourceKey: `order:${o.id}`, points: 5, unitInCents: 20000, accrualMode: "SPEND", minSpendInCents: 0, entryType: "EARN", description: "fixture", createdAt: at } });
      assert.equal((await audience(r.id,"REWARD_READY")).length,0);
      await prisma.order.update({ where: { id: o.id }, data: { totalInCents: 200000 } });
      await prisma.payment.create({ data: { restaurantId: r.id, orderId: o.id, provider: "CASH", amountInCents: 100000, currency: "TOMAN", status: "SUCCEEDED", createdAt: at, paidAt: at } });
      assert.equal((await audience(r.id,"REWARD_READY")).length,1);
      await prisma.payment.updateMany({ where: { restaurantId: r.id }, data: { status: "REFUNDED" } }); assert.equal((await audience(r.id,"REWARD_READY")).length,0);
      const v = await member(r.id), visit = await purchase(r.id,v.id,v.phone,200000);
      await prisma.customerPointEntry.create({ data: { restaurantId: r.id, customerId: v.id, orderId: visit.id, sourceKey: `order:${visit.id}`, points: 0, unitInCents: 1, accrualMode: "VISIT", minSpendInCents: 300000, description: "zero marker", createdAt: at } });
      assert.equal((await audience(r.id,"REWARD_READY")).length,0);
      await prisma.order.update({ where: { id: visit.id }, data: { status: "CANCELLED" } });
      const wrong = await member(r.id); await purchase(r.id,wrong.id,wrong.phone,100000,"USD"); assert.equal((await audience(r.id,"REWARD_READY")).length,0);
    });
    await t.test("expired point release and new claim cycles project without mutation", async () => {
      const r = await fixture(), c = await member(r.id); await purchase(r.id,c.id,c.phone);
      const exp = await reward(r.id,c.id,{ pointsCost: 10, expiresAt: new Date(now.valueOf()-1) });
      await prisma.customerPointEntry.create({ data: { restaurantId: r.id, customerId: c.id, sourceKey: `reward:${exp.id}`, points: -10, entryType: "SPEND", description: "fixture", createdAt: at } });
      assert.equal((await audience(r.id,"REWARD_READY")).length,1);
      assert.equal((await prisma.customerReward.findUniqueOrThrow({ where: { id: exp.id } })).status,"ISSUED");
      await prisma.customerPointEntry.create({ data: { restaurantId: r.id, customerId: c.id, sourceKey: `release:${exp.id}`, points: 10, entryType: "RELEASE", description: "fixture", createdAt: at } });
      const first = (await audience(r.id,"REWARD_READY"))[0]; await run(r.id);
      // The worker has an injected clock; PostgreSQL's default createdAt uses
      // wall time. Align this fixture's send log before advancing the test clock
      // so a future-dated real-time row cannot falsely extend the cooldown.
      await prisma.smsDeliveryLog.updateMany({ where: { restaurantId: r.id, entityId: c.id, eventType: "LOYALTY_MESSAGE" }, data: { createdAt: now } });
      await prisma.customerPointEntry.create({ data: { restaurantId: r.id, customerId: c.id, sourceKey: `reward:${randomUUID()}`, points: -10, entryType: "SPEND", description: "new claim", createdAt: now } });
      assert.equal((await audience(r.id,"REWARD_READY")).length,0);
      await purchase(r.id,c.id,c.phone);
      const next = (await audience(r.id,"REWARD_READY"))[0]; assert.notEqual(next.notificationKey,first.notificationKey);
      const before = calls.length; await run(r.id,new Date(now.valueOf()+2*86400000)); assert.equal(calls.length-before,1);
    });
    await t.test("expiry filters currency, usage, coupons, debt and inventory before limit", async () => {
      const r = await fixture(), c = await member(r.id);
      const one = await reward(r.id,c.id), two = await reward(r.id,c.id,{ expiresAt: new Date(now.valueOf()+2*86400000) });
      await reward(r.id,c.id,{ status: "REDEEMED" }); await reward(r.id,c.id,{ currency: "USD" }); await reward(r.id,c.id,{ expiresAt: new Date(now.valueOf()-1) });
      await reward(r.id,c.id,{ kind: "FREE_ITEM", freeItemId: "missing", value: 0 });
      await reward(r.id,c.id,{ value: 0 }); await reward(r.id,c.id,{ maxDiscountInCents: 0 }); await reward(r.id,c.id,{ kind: "PERCENT", value: 101 });
      const rows = await audience(r.id,"REWARD_EXPIRING"); assert.equal(rows.length,2); assert.ok(rows[0].notificationKey?.includes(one.id));
      const exact = await audience(r.id,"REWARD_EXPIRING",{ notificationKey: rows[1].notificationKey, limit: 1 }); assert.equal(exact[0].notificationKey,rows[1].notificationKey); assert.ok(exact[0].notificationKey?.includes(two.id));
      const cp = await prisma.customerCoupon.create({ data: { restaurantId: r.id, code: "OFF", title: "inactive", kind: "FIXED", value: 10000, currency: "TOMAN", expiresAt: new Date(now.valueOf()+86400000), isActive: false } });
      await reward(r.id,c.id,{ couponId: cp.id }); assert.equal((await audience(r.id,"REWARD_EXPIRING")).length,2);
      await prisma.customerPointEntry.create({ data: { restaurantId: r.id, customerId: c.id, sourceKey: randomUUID(), points: -1, description: "debt", createdAt: at } });
      await prisma.customerReward.update({ where: { id: one.id }, data: { pointsCost: 10 } }); assert.equal((await audience(r.id,"REWARD_EXPIRING")).length,1);
      await prisma.customerCampaignDelivery.create({ data: { restaurantId: r.id, customerId: c.id, kind: "REWARD_EXPIRING", dedupeKey: exact[0].notificationKey!, campaignDay: "2026-10-10", traceId: randomUUID(), scheduledAt: now, status: "SENT", claimedAt: now } });
      assert.equal((await audience(r.id,"REWARD_EXPIRING",{ excludeQueued: true, limit: 1 })).length,0);
      const other = await member(r.id); await reward(r.id,other.id);
      const fresh = await audience(r.id,"REWARD_EXPIRING",{ excludeCoolingDown: true, limit: 1 }); assert.equal(fresh[0].id,other.id);
    });
    await t.test("pending expiry is invalidated after redemption; remaining valid reward gets Persian reminder", async () => {
      const r = await fixture(), c = await member(r.id); const gift = await reward(r.id,c.id); const [row] = await audience(r.id,"REWARD_EXPIRING");
      await prisma.customerCampaignDelivery.create({ data: { restaurantId: r.id, customerId: c.id, kind: "REWARD_EXPIRING", dedupeKey: row.notificationKey!, campaignDay: "2026-10-10", traceId: randomUUID(), scheduledAt: now } });
      await prisma.customerReward.update({ where: { id: gift.id }, data: { status: "REDEEMED" } });
      let before = calls.length; await run(r.id); assert.equal(calls.length,before);
      assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, reasonCode: "INELIGIBLE", status: "SKIPPED" } }),1);
      await reward(r.id,c.id); before = calls.length; await run(r.id); assert.equal(calls.length-before,1); assert.equal(calls.at(-1)?.template,"222"); assert.match(calls.at(-1)!.message,/[۰-۹]/); assert.ok(!calls.at(-1)!.message.includes("{expires}"));
    });
    await t.test("plan, master switch and cooldown guard both new event types", async () => {
      const r = await fixture(), c = await member(r.id); await purchase(r.id,c.id,c.phone); await reward(r.id,c.id);
      await prisma.auditLog.create({ data: { restaurantId: r.id, entityId: c.id, entityType: "CustomerAccount", action: "customer.club_message_queued", createdAt: now } });
      const before = calls.length; await run(r.id); assert.equal(calls.length,before);
      await prisma.auditLog.deleteMany({ where: { restaurantId: r.id } });
      await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { enabled: false } }); await run(r.id); assert.equal(calls.length,before);
      await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { enabled: true } });
      await prisma.subscriptionPlan.updateMany({ where: { subscriptions: { some: { restaurantId: r.id } } }, data: { smsEnabled: false } }); await run(r.id); assert.equal(calls.length,before);
      await prisma.subscriptionPlan.updateMany({ where: { subscriptions: { some: { restaurantId: r.id } } }, data: { smsEnabled: true } });
      await prisma.customerCampaignSetting.update({ where: { restaurantId: r.id }, data: { enabled: true, settings: { ...settings, dailyLimit: 1 } } });
      await run(r.id); assert.equal(calls.length-before,1); assert.equal(await prisma.customerCampaignDelivery.count({ where: { restaurantId: r.id, status: "SENT" } }),1);
    });
    await t.test("free-item rewards use current tenant inventory for both reminder kinds", async () => {
      const r = await fixture(), c = await member(r.id), other = await fixture(); await purchase(r.id,c.id,c.phone);
      const cat = await prisma.category.create({ data: { restaurantId: r.id, name: "fixture", slug: "fixture" } });
      const item = await prisma.menuItem.create({ data: { restaurantId: r.id, categoryId: cat.id, name: "هدیه", slug: "gift", priceInCents: 20000 } });
      await prisma.restaurant.update({ where: { id: r.id }, data: { loyaltySettings: { ...loyalty, rewardKind: "FREE_ITEM", rewardMenuItemId: item.id } } });
      await reward(r.id,c.id,{ kind: "FREE_ITEM", freeItemId: item.id, value: 0 });
      assert.equal((await audience(r.id,"REWARD_READY")).length,1); assert.equal((await audience(r.id,"REWARD_EXPIRING")).length,1);
      await prisma.menuItem.update({ where: { id: item.id }, data: { isAvailable: false } });
      assert.equal((await audience(r.id,"REWARD_READY")).length,0); assert.equal((await audience(r.id,"REWARD_EXPIRING")).length,0);
      await prisma.menuItem.update({ where: { id: item.id }, data: { isAvailable: true } }); await prisma.category.update({ where: { id: cat.id }, data: { isActive: false } });
      assert.equal((await audience(r.id,"REWARD_READY")).length,0); assert.equal((await audience(r.id,"REWARD_EXPIRING")).length,0);
      await prisma.restaurant.update({ where: { id: other.id }, data: { loyaltySettings: { ...loyalty, rewardKind: "FREE_ITEM", rewardMenuItemId: item.id } } });
      const foreign = await member(other.id); await purchase(other.id,foreign.id,foreign.phone); assert.equal((await audience(other.id,"REWARD_READY")).length,0);
    });
    await t.test("read-only projection agrees with club reconciliation, including canceled expired redemption", async () => {
      const r = await fixture(), c = await member(r.id);
      const past = new Date("2026-10-01T10:00:00Z");
      const o = await purchase(r.id,c.id,c.phone,200000);
      await prisma.order.update({ where: { id: o.id }, data: { createdAt: past } }); await prisma.payment.updateMany({ where: { orderId: o.id, restaurantId: r.id }, data: { createdAt: past, paidAt: past } });
      const cancelled = await prisma.order.create({ data: { restaurantId: r.id, customerAccountId: c.id, orderNumber: ++sequence, status: "CANCELLED", totalInCents: 100000, createdAt: past } });
      const exp = await reward(r.id,c.id,{ status: "REDEEMED", orderId: cancelled.id, pointsCost: 10, createdAt: past, expiresAt: new Date("2026-10-02T10:00:00Z") });
      await prisma.customerPointEntry.create({ data: { restaurantId: r.id, customerId: c.id, sourceKey: `reward:${exp.id}`, points: -10, entryType: "SPEND", description: "fixture", createdAt: past } });
      const projected = await audience(r.id,"REWARD_READY",{},new Date()); assert.equal(projected.length,1);
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: r.id } }),1);
      assert.equal((await prisma.customerReward.findUniqueOrThrow({ where: { id: exp.id } })).status,"REDEEMED");
      const club = await getCustomerClubData(r,c); assert.equal(club.points,20);
      assert.equal((await audience(r.id,"REWARD_READY",{},new Date())).length,1);
      assert.equal((await prisma.customerReward.findUniqueOrThrow({ where: { id: exp.id } })).status,"EXPIRED");
    });
  } finally {
    if (restaurants.length) { await prisma.smsDeliveryLog.deleteMany({ where: { restaurantId: { in: restaurants } } }); await prisma.auditLog.deleteMany({ where: { restaurantId: { in: restaurants } } }); await prisma.order.deleteMany({ where: { restaurantId: { in: restaurants } } }); await prisma.restaurant.deleteMany({ where: { id: { in: restaurants }, name: marker } }); }
    if (plans.length) await prisma.subscriptionPlan.deleteMany({ where: { id: { in: plans }, name: { startsWith: marker } } });
    await prisma.$disconnect();
  }
});
