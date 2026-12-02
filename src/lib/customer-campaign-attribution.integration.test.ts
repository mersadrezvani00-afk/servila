import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { OrderStatus, PaymentStatus } from "@prisma/client";
import { prisma } from "./prisma";
import { getCustomerCampaignAttribution } from "./customer-campaign-attribution";
import { CAMPAIGN_KINDS, type CampaignKind } from "./customer-campaign-options";

const day = 86_400_000;
test("campaign attribution: read-only, isolated fixtures and conservative conversion rules", { skip: process.env.CUSTOMER_CAMPAIGN_ATTRIBUTION_DB_TESTS !== "1" }, async t => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.port, "15432"); assert.equal(url.pathname, "/qr_customer_insights_test");
  const marker = `attribution-test-${randomUUID()}`;
  const now = new Date(Date.now() + 2000), base = new Date(now.valueOf() - 20 * day);
  const at = (offset: number) => new Date(base.valueOf() + offset * day);
  const restaurants: string[] = []; let sequence = 0;
  async function fixture() {
    const r = await prisma.restaurant.create({ data: { slug: `${marker}-${++sequence}`, name: marker, currency: "TOMAN", customerAccountEnabled: true } }); restaurants.push(r.id);
    const c = await prisma.customerAccount.create({ data: { restaurantId: r.id, phone: "09123456789", marketingConsent: true, createdAt: at(-1) } });
    return { r, c };
  }
  async function sent(rid: string, cid: string, kind: CampaignKind = "BIRTHDAY", sentAt = base, extra: { status?: string; currencySnapshot?: string | null; couponIdSnapshot?: string | null; claimedAt?: Date | null; finishedAt?: Date | null; sentAtSnapshot?: Date | null } = {}) {
    return prisma.customerCampaignDelivery.create({ data: { restaurantId: rid, customerId: cid, kind, dedupeKey: randomUUID(), traceId: randomUUID(), campaignDay: "test", createdAt: sentAt, scheduledAt: sentAt, claimedAt: sentAt, finishedAt: sentAt, sentAtSnapshot: sentAt, status: "SENT", currencySnapshot: "TOMAN", ...extra } });
  }
  async function order(rid: string, cid: string | null, extra: { createdAt?: Date; paidAt?: Date; status?: OrderStatus; paymentStatus?: PaymentStatus; currency?: string; amount?: number; total?: number; discount?: number; phone?: string; couponId?: string; rewardStatus?: string; sourceKey?: string } = {}) {
    const createdAt = extra.createdAt ?? at(1), paidAt = extra.paidAt ?? at(2), total = extra.total ?? 100000, discount = extra.discount ?? 0;
    const o = await prisma.order.create({ data: { restaurantId: rid, customerAccountId: cid, customerPhone: extra.phone ?? "09123456789", orderNumber: ++sequence, createdAt, status: extra.status ?? "COMPLETED", subtotalInCents: total + discount, discountInCents: discount, totalInCents: total,
      payments: { create: { restaurantId: rid, currency: extra.currency ?? "TOMAN", amountInCents: extra.amount ?? total, status: extra.paymentStatus ?? "SUCCEEDED", provider: "CASH", createdAt: paidAt, paidAt } } } });
    if (extra.couponId && cid) await prisma.customerReward.create({ data: { restaurantId: rid, customerId: cid, couponId: extra.couponId, sourceKey: extra.sourceKey ?? `coupon:${extra.couponId}`, title: "test reward", kind: "FIXED", value: discount || 10000, currency: "TOMAN", status: extra.rewardStatus ?? "REDEEMED", orderId: o.id, createdAt, expiresAt: at(40) } });
    return o;
  }
  const report = (rid: string, currency = "TOMAN", clock = now) => getCustomerCampaignAttribution({ restaurantId: rid, currency }, clock);
  try {
    await t.test("empty reports and invalid scope never enumerate tenants", async () => {
      const { r } = await fixture(); const empty = await report(r.id);
      assert.equal(empty.summary.orders, 0); assert.equal(empty.summary.revenue, BigInt(0)); assert.equal(empty.summary.conversionRate, 0);
      assert.deepEqual(empty.byKind.map(value => value.kind), [...CAMPAIGN_KINDS]); assert.equal(empty.recent.length, 0);
      await assert.rejects(() => report("")); await assert.rejects(() => report(r.id, "TOMAN", new Date("invalid")));
      assert.equal((await report("' OR 1=1 --")).summary.sent, 0);
    });
    await t.test("all four campaign kinds include subsequent settled online/POS and normalized guest purchases", async () => {
      const { r, c } = await fixture();
      for (const [i, kind] of CAMPAIGN_KINDS.entries()) {
        const member = i === 0 ? c : await prisma.customerAccount.create({ data: { restaurantId: r.id, phone: `0912345678${i}`, createdAt: at(-1) } });
        await sent(r.id, member.id, kind);
        await order(r.id, i === 0 ? null : member.id, { phone: i === 0 ? "+۹۸ ۹۱۲۳۴۵۶۷۸۹" : member.phone });
      }
      const data = await report(r.id); assert.equal(data.summary.sent, 4); assert.equal(data.summary.orders, 4); assert.equal(data.summary.customers, 4);
      assert.equal(data.summary.revenue, BigInt(400000)); assert.equal(data.summary.convertedCampaigns, 4); assert.equal(data.summary.conversionRate, 100);
      assert.ok(data.byKind.every(value => value.orders === 1 && value.sent === 1)); assert.ok(data.recent.every(value => value.attribution === "AFTER_MESSAGE"));
    });
    await t.test("matching redeemed message coupon wins over a later generic touch, counted once", async () => {
      const { r, c } = await fixture();
      const cp = await prisma.customerCoupon.create({ data: { restaurantId: r.id, code: "SENT_CODE", title: "sent", kind: "FIXED", value: 10000, currency: "TOMAN", expiresAt: at(40) } });
      const exact = await sent(r.id, c.id, "BIRTHDAY", base, { couponIdSnapshot: cp.id }); await sent(r.id, c.id, "REWARD_READY", at(0.5));
      const o = await order(r.id, c.id, { couponId: cp.id, discount: 10000 });
      const first = await report(r.id); assert.equal(first.summary.orders, 1); assert.equal(first.summary.sent, 2); assert.equal(first.summary.conversionRate, 50);
      assert.equal(first.summary.revenue, BigInt(100000)); assert.equal(first.summary.couponOrders, 1); assert.equal(first.summary.couponDiscountCost, BigInt(10000));
      assert.equal(first.recent[0].traceId, exact.traceId); assert.equal(first.recent[0].orderId, o.id); assert.equal(first.recent[0].attribution, "COUPON");
      // Mutable current coupon/config/account state must not relabel history.
      await prisma.customerCoupon.update({ where: { id: cp.id }, data: { code: "RENAMED", isActive: false, expiresAt: at(-2) } });
      await prisma.customerCampaignSetting.create({ data: { restaurantId: r.id, enabled: false, settings: { birthday: { couponId: "different-now" } } } });
      await prisma.customerAccount.update({ where: { id: c.id }, data: { marketingConsent: false, isActive: false } });
      assert.deepEqual(await report(r.id), first);
    });
    await t.test("latest touch is deterministic when no matching coupon exists", async () => {
      const { r, c } = await fixture(); await sent(r.id, c.id); const last = await sent(r.id, c.id, "REENGAGEMENT", at(0.5));
      await order(r.id, c.id); const data = await report(r.id); assert.equal(data.summary.orders, 1); assert.equal(data.recent[0].traceId, last.traceId);
      assert.equal(data.byKind.find(value => value.kind === "BIRTHDAY")?.orders, 0); assert.equal(data.byKind.find(value => value.kind === "REENGAGEMENT")?.orders, 1);
    });
    await t.test("failed/unknown/legacy/wrong-currency/future/malformed sends never acquire conversions", async () => {
      for (const extra of [{ status: "FAILED" }, { status: "UNKNOWN" }, { status: "SENDING" }, { status: "PENDING" }, { status: "SKIPPED" }, { currencySnapshot: null }, { sentAtSnapshot: null }, { sentAtSnapshot: at(30) }, { currencySnapshot: "USD" }, { claimedAt: null }, { claimedAt: at(2) }, { finishedAt: at(30) }]) {
        const { r, c } = await fixture(); await sent(r.id, c.id, "BIRTHDAY", base, extra); await order(r.id, c.id);
        const data = await report(r.id); assert.equal(data.summary.orders, 0); assert.equal(data.summary.sent, 0); assert.equal(data.summary.untrackedSent, extra.currencySnapshot === null || extra.sentAtSnapshot === null ? 1 : 0);
      }
    });
    await t.test("first full settlement handles split payments, later overpayment and net refunds", async () => {
      const { r, c } = await fixture(); await sent(r.id, c.id);
      const o = await order(r.id, c.id, { amount: 40000, paidAt: at(2) });
      assert.equal((await report(r.id)).summary.orders, 0);
      const second = await prisma.payment.create({ data: { restaurantId: r.id, orderId: o.id, currency: "TOMAN", amountInCents: 60000, status: "SUCCEEDED", provider: "CARD", createdAt: at(3), paidAt: at(3) } });
      await prisma.payment.create({ data: { restaurantId: r.id, orderId: o.id, currency: "TOMAN", amountInCents: 20000, status: "SUCCEEDED", provider: "CASH", createdAt: at(9), paidAt: at(9) } });
      const data = await report(r.id); assert.equal(data.summary.revenue, BigInt(100000)); assert.equal(data.recent[0].settledAt.toISOString(), at(3).toISOString());
      await prisma.payment.update({ where: { id: second.id }, data: { status: "REFUNDED" } }); assert.equal((await report(r.id)).summary.orders, 0);
    });
    await t.test("the seven-day boundary, creation order, and as-of clock are strict", async () => {
      const { r, c } = await fixture(); await sent(r.id, c.id);
      const edge = await order(r.id, c.id, { paidAt: at(7) }); await order(r.id, c.id, { paidAt: new Date(at(7).valueOf() + 1) });
      await order(r.id, c.id, { createdAt: at(-0.1) }); await order(r.id, c.id, { paidAt: at(30) });
      const data = await report(r.id); assert.equal(data.summary.orders, 1); assert.equal(data.recent[0].orderId, edge.id);
      assert.equal((await report(r.id, "TOMAN", at(6))).summary.orders, 0);
      await prisma.payment.updateMany({ where: { orderId: edge.id, restaurantId: r.id }, data: { paidAt: null } });
      assert.equal((await report(r.id)).summary.orders, 1); // Legacy timestamp fallback is createdAt.
    });
    await t.test("canceled/rejected/draft, failed/pending/refunded, free and partial orders are excluded", async () => {
      const { r, c } = await fixture(); await sent(r.id, c.id);
      for (const status of ["CANCELLED", "REJECTED", "DRAFT"] as const) await order(r.id, c.id, { status });
      for (const paymentStatus of ["FAILED", "PENDING", "REFUNDED"] as const) await order(r.id, c.id, { paymentStatus });
      await order(r.id, c.id, { total: 0 }); await order(r.id, c.id, { amount: 99999 }); await order(r.id, c.id, { currency: "USD" });
      assert.equal((await report(r.id)).summary.orders, 0);
    });
    await t.test("tenant/currency isolation and guest identity take precedence over shared phones", async () => {
      const a = await fixture(), b = await fixture(); await sent(a.r.id, a.c.id);
      await order(b.r.id, null); await order(a.r.id, null, { phone: "0098 ٩١٢٣٤٥٦٧٨٩" });
      await order(a.r.id, a.c.id, { phone: "unrelated text" });
      assert.equal((await report(a.r.id)).summary.orders, 2); assert.equal((await report(b.r.id)).summary.orders, 0);
      assert.equal((await report(a.r.id, "USD")).summary.sent, 0);
      await assert.rejects(() => prisma.customerCampaignDelivery.create({ data: { restaurantId: a.r.id, customerId: b.c.id, kind: "BIRTHDAY", dedupeKey: "foreign", traceId: randomUUID(), campaignDay: "test", scheduledAt: base } }));
    });
    await t.test("only genuinely redeemed positive discounts have a coupon attribution", async () => {
      for (const extra of [{ rewardStatus: "ISSUED", discount: 10000 }, { rewardStatus: "REDEEMED", discount: 0 }]) {
        const { r, c } = await fixture(); const cp = await prisma.customerCoupon.create({ data: { restaurantId: r.id, code: "NOT_USED", title: "test", kind: "FIXED", value: 10000, currency: "TOMAN", expiresAt: at(40) } });
        await sent(r.id, c.id, "BIRTHDAY", base, { couponIdSnapshot: cp.id }); await order(r.id, c.id, { couponId: cp.id, ...extra });
        const data = await report(r.id); assert.equal(data.summary.orders, 1); assert.equal(data.summary.couponOrders, 0); assert.equal(data.summary.couponDiscountCost, BigInt(0));
      }
    });
    await t.test("totals use bigint, details are limited, and reports do not mutate ledgers or leak profile PII", async () => {
      const { r, c } = await fixture(); await sent(r.id, c.id);
      await prisma.customerAccount.update({ where: { id: c.id }, data: { name: "PRIVATE_NAME", notes: "PRIVATE_NOTE", tags: ["PRIVATE_TAG"] } });
      for (let i = 0; i < 35; i++) await order(r.id, c.id, { total: 2000000000 });
      const before = await Promise.all([prisma.customerPointEntry.count({ where: { restaurantId: r.id } }), prisma.customerRewardEvent.count({ where: { restaurantId: r.id } }), prisma.customerReward.count({ where: { restaurantId: r.id } })]);
      const data = await report(r.id); assert.equal(data.summary.orders, 35); assert.equal(data.summary.revenue, BigInt(70000000000)); assert.equal(data.recent.length, 30); assert.equal(new Set(data.recent.map(value => value.orderId)).size, 30);
      const json = JSON.stringify(data, (_, value) => typeof value === "bigint" ? value.toString() : value);
      for (const privateText of ["PRIVATE_NAME", "PRIVATE_NOTE", "PRIVATE_TAG", c.phone]) assert.equal(json.includes(privateText), false);
      assert.deepEqual(await Promise.all([prisma.customerPointEntry.count({ where: { restaurantId: r.id } }), prisma.customerRewardEvent.count({ where: { restaurantId: r.id } }), prisma.customerReward.count({ where: { restaurantId: r.id } })]), before);
    });
  } finally {
    for (const restaurantId of restaurants) await prisma.order.deleteMany({ where: { restaurantId } });
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurants }, name: marker } });
    await prisma.$disconnect();
  }
});
