import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "./prisma";
import { customerLoyaltySettings } from "./customer-account-options";
import { customerCampaignSettings } from "./customer-campaign-options";
import { customerGroupOffersSchema, customerGroupOfferSettings } from "./customer-group-offer-options";
import { getCustomerGroupOffers, saveCustomerGroupOffers } from "./customer-group-offers";
import { getCustomerOfferEligibility, getCustomerInsights } from "./customer-insights";
import { claimCustomerReward, getCustomerClubData, prepareCustomerDiscount } from "./customer-club";

test("group offers: isolated local DB, tenant eligibility and verified club integration", { skip: process.env.CUSTOMER_GROUP_OFFER_DB_TESTS !== "1" }, async (t) => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.equal(url.port, "15432"); assert.equal(url.pathname, "/qr_customer_insights_test");
  const marker = `group-offer-${randomUUID()}`, restaurants: string[] = [];
  const now = new Date(Date.now() + 5000), old = new Date(now.valueOf() - 60 * 86_400_000);
  const yesterday = new Date(now.valueOf() - 86_400_000), expires = new Date(now.valueOf() + 10 * 86_400_000);
  const loyalty = customerLoyaltySettings({ enabled: true, vipOrders: 3 });
  let actorId = "", sequence = 0;
  try {
    const actor = await prisma.user.create({ data: { email: `${marker}@example.invalid`, role: "USER" } }); actorId = actor.id;
    const a = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-a`, currency: "TOMAN", customerAccountEnabled: true, loyaltySettings: loyalty } });
    const b = await prisma.restaurant.create({ data: { name: marker, slug: `${marker}-b`, currency: "TOMAN", customerAccountEnabled: true } }); restaurants.push(a.id, b.id);
    const member = (n: number, extra = {}) => prisma.customerAccount.create({ data: { restaurantId: a.id, phone: `0912${String(n).padStart(7, "0")}`, marketingConsent: false, phoneVerifiedAt: yesterday, notes: "private-never-publish", tags: ["internal"], createdAt: old, ...extra } });
    const fresh = await member(1, { createdAt: yesterday });
    const dormant = await member(2), vip = await member(3), unused = await member(4), never = await member(5);
    const inactive = await member(6, { createdAt: yesterday, isActive: false });
    const foreign = await prisma.customerAccount.create({ data: { restaurantId: b.id, phone: fresh.phone, createdAt: yesterday, phoneVerifiedAt: yesterday } });
    async function purchase(cid: string | null, phone: string, at: Date, status: "COMPLETED" | "CANCELLED" = "COMPLETED", currency = "TOMAN") {
      return prisma.order.create({ data: { restaurantId: a.id, customerAccountId: cid, customerPhone: phone, orderNumber: ++sequence, status, createdAt: at, subtotalInCents: 100000, totalInCents: 100000, payments: { create: { restaurantId: a.id, provider: "MANUAL", status: "SUCCEEDED", currency, amountInCents: 100000, paidAt: at, createdAt: at } } } });
    }
    await purchase(null, "+۹۸ ۹۱۲۰۰۰۰۰۰۲", old);
    for (let i = 0; i < 3; i++) await purchase(vip.id, vip.phone, yesterday);
    await purchase(dormant.id, dormant.phone, yesterday, "CANCELLED");
    await purchase(dormant.id, dormant.phone, yesterday, "COMPLETED", "USD");
    const reward = await prisma.customerReward.create({ data: { restaurantId: a.id, customerId: unused.id, sourceKey: "test-reward", title: "موجود", kind: "FIXED", value: 5000, currency: "TOMAN", expiresAt: expires, createdAt: yesterday } });
    async function coupon(rid: string, code: string, extra = {}) { return prisma.customerCoupon.create({ data: { restaurantId: rid, code, title: code, kind: "FIXED", value: 5000, currency: "TOMAN", minSpendInCents: 10000, expiresAt: expires, createdAt: old, ...extra } }); }
    const newCoupon = await coupon(a.id, "NEW"), dormantCoupon = await coupon(a.id, "BACK"), vipCoupon = await coupon(a.id, "VIP"), unusedCoupon = await coupon(a.id, "UNUSED");
    const general = await coupon(a.id, "GENERAL"), foreignCoupon = await coupon(b.id, "FOREIGN");
    const settings = customerGroupOffersSchema.parse({
      new: { enabled: true, title: "خوش آمدید", message: "پیشنهاد اولین هفته", couponId: newCoupon.id },
      dormant: { enabled: true, title: "دعوت به بازگشت", couponId: dormantCoupon.id },
      vip: { enabled: true, title: "ویژهٔ مشتری ثابت", couponId: vipCoupon.id },
      unused: { enabled: true, title: "پاداش شما منتظر است", couponId: unusedCoupon.id },
    });
    const save = (value: unknown = settings) => saveCustomerGroupOffers({ restaurantId: a.id, actorUserId: actor.id, settings: value });
    const read = (cid: string, rid = a.id) => getCustomerGroupOffers({ restaurantId: rid, customerId: cid, currency: "TOMAN" }, now);

    await t.test("offer settings are independent of SMS and preserve existing flags/extensions", async () => {
      const sms = { ...customerCampaignSettings(null), birthday: { enabled: true, templateId: "123", couponId: "", message: "تولد مبارک" }, retainedExtension: { value: 42 } };
      await prisma.customerCampaignSetting.create({ data: { restaurantId: a.id, enabled: true, settings: sms } });
      await save();
      const stored = await prisma.customerCampaignSetting.findUniqueOrThrow({ where: { restaurantId: a.id } });
      assert.equal(stored.enabled, true); assert.equal(customerCampaignSettings(stored.settings).birthday.templateId, "123");
      assert.deepEqual((stored.settings as typeof sms).retainedExtension, { value: 42 });
      assert.deepEqual(customerGroupOfferSettings(stored.settings), settings);
      await saveCustomerGroupOffers({ restaurantId: b.id, actorUserId: actor.id, settings: customerGroupOffersSchema.parse({}) });
      assert.equal((await prisma.customerCampaignSetting.findUniqueOrThrow({ where: { restaurantId: b.id } })).enabled, false);
      assert.equal(await prisma.smsDeliveryLog.count({ where: { restaurantId: { in: restaurants } } }), 0);
    });
    await t.test("all four groups match owner metrics, without marketing consent or login recency", async () => {
      const snapshots = await prisma.customerPointEntry.count({ where: { restaurantId: a.id } });
      for (const [c, id, group] of [[fresh, newCoupon.id, "new"], [dormant, dormantCoupon.id, "dormant"], [vip, vipCoupon.id, "vip"], [unused, unusedCoupon.id, "unused"]] as const) {
        const result = await read(c.id); assert.equal(result.offers.length, 1); assert.equal(result.offers[0].couponId, id); assert.deepEqual(result.offers[0].groups, [group]);
        const report = await getCustomerInsights({ restaurantId: a.id, currency: a.currency, loyalty, segment: group }, now);
        assert.ok(report.customers.some((row) => row.id === c.id));
      }
      assert.equal((await read(never.id)).offers.length, 0);
      assert.equal((await read(inactive.id)).offers.length, 0);
      assert.equal((await read(foreign.id)).offers.length, 0);
      assert.equal((await read(fresh.id, b.id)).offers.length, 0);
      assert.equal(await prisma.customerPointEntry.count({ where: { restaurantId: a.id } }), snapshots);
      assert.equal(JSON.stringify((await read(fresh.id)).offers).includes("private-never-publish"), false);
    });
    await t.test("invalid, foreign and wrong-currency coupon settings rollback with no audit", async () => {
      const audits = await prisma.auditLog.count({ where: { restaurantId: a.id } });
      await assert.rejects(() => save({ ...settings, new: { ...settings.new, couponId: foreignCoupon.id } }), /همین رستوران/);
      await assert.rejects(() => coupon(a.id, "BAD_PERCENT", { value: 101, kind: "PERCENT" }), /valid_discount/);
      const invalid = await coupon(a.id, "BAD", { isActive: false });
      await assert.rejects(() => save({ ...settings, new: { ...settings.new, couponId: invalid.id } }), /همین رستوران/);
      const usd = await coupon(a.id, "USD", { currency: "USD" });
      await assert.rejects(() => save({ ...settings, new: { ...settings.new, couponId: usd.id } }), /همین رستوران/);
      assert.equal(await prisma.auditLog.count({ where: { restaurantId: a.id } }), audits);
      assert.deepEqual(customerGroupOfferSettings((await prisma.customerCampaignSetting.findUniqueOrThrow({ where: { restaurantId: a.id } })).settings), settings);
    });
    await t.test("deactivated/expired offers and tenant/restaurant status changes fail closed", async () => {
      await prisma.customerCoupon.update({ where: { id: newCoupon.id }, data: { expiresAt: old } }); assert.equal((await read(fresh.id)).offers.length, 0);
      await prisma.customerCoupon.update({ where: { id: newCoupon.id }, data: { expiresAt: expires, isActive: false } }); assert.equal((await read(fresh.id)).offers.length, 0);
      await prisma.customerCoupon.update({ where: { id: newCoupon.id }, data: { isActive: true } });
      await prisma.restaurant.update({ where: { id: a.id }, data: { customerAccountEnabled: false } }); assert.equal((await read(fresh.id)).offers.length, 0);
      await assert.rejects(() => claimCustomerReward(a, fresh, "COUPON", "NEW"), /در دسترس نیست/);
      await prisma.restaurant.update({ where: { id: a.id }, data: { customerAccountEnabled: true } });
      await prisma.customerReward.update({ where: { id: reward.id }, data: { expiresAt: old } }); assert.equal((await read(unused.id)).offers.length, 0);
      await prisma.customerReward.update({ where: { id: reward.id }, data: { expiresAt: expires } });
    });
    await t.test("VIP threshold and paid purchase recency are re-read without cached flags", async () => {
      await prisma.restaurant.update({ where: { id: a.id }, data: { loyaltySettings: { ...loyalty, vipOrders: 4 } } });
      assert.equal((await read(vip.id)).offers.length, 0);
      await prisma.restaurant.update({ where: { id: a.id }, data: { loyaltySettings: loyalty } });
      assert.equal((await read(vip.id)).offers.length, 1);
      const order = await purchase(dormant.id, dormant.phone, yesterday);
      assert.equal((await read(dormant.id)).offers.length, 0);
      await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
      assert.equal((await read(dormant.id)).offers.length, 1);
      const flags = await getCustomerOfferEligibility({ restaurantId: a.id, currency: a.currency, customerId: foreign.id, loyalty }, now);
      assert.deepEqual(flags, { new: false, dormant: false, vip: false, unused: false });
    });
    await t.test("club response hides reserved codes from non-eligible members and keeps general coupons", async () => {
      const data = await getCustomerClubData(a, never);
      assert.ok(data.coupons.some((coupon) => coupon.id === general.id));
      assert.ok(data.coupons.every((coupon) => ![newCoupon.id, dormantCoupon.id, vipCoupon.id, unusedCoupon.id].includes(coupon.id)));
      assert.deepEqual(data.groupOffers, []);
      const publicData = await getCustomerClubData(a, null); assert.equal(publicData.customer, null); assert.equal(publicData.coupons.length, 0);
      await assert.rejects(() => getCustomerClubData(a, foreign), /متعلق/);
    });
    await t.test("direct code bypass is blocked; parallel claims produce one reward and append-only event", async () => {
      await assert.rejects(() => claimCustomerReward(a, never, "COUPON", "NEW"), /در دسترس نیست/);
      await assert.rejects(() => claimCustomerReward(a, fresh, "COUPON", "FOREIGN"), /معتبر/);
      const results = await Promise.allSettled([claimCustomerReward(a, fresh, "COUPON", "NEW"), claimCustomerReward(a, fresh, "COUPON", "NEW")]);
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
      assert.equal(await prisma.customerReward.count({ where: { restaurantId: a.id, customerId: fresh.id, couponId: newCoupon.id } }), 1);
      const claimed = await prisma.customerReward.findFirstOrThrow({ where: { restaurantId: a.id, customerId: fresh.id, couponId: newCoupon.id } });
      assert.equal(await prisma.customerRewardEvent.count({ where: { restaurantId: a.id, rewardId: claimed.id, eventType: "ISSUED" } }), 1);
      assert.ok((await read(fresh.id)).offers.every((offer) => offer.couponId !== newCoupon.id));
      await save({ ...settings, new: { ...settings.new, enabled: false } });
      const discount = await prisma.$transaction((tx) => prepareCustomerDiscount(tx, { restaurantId: a.id, customerId: fresh.id, rewardId: claimed.id, currency: a.currency, subtotal: 100000 }));
      assert.equal(discount, 5000, "disabling a new offer must not invalidate a reward already held");
      await save();
    });
    await t.test("duplicate coupon across matching groups is shown once; disabled reservation stays private", async () => {
      await prisma.customerAccount.update({ where: { id: vip.id }, data: { createdAt: yesterday } });
      await save({ ...settings, new: { ...settings.new, couponId: vipCoupon.id } });
      const offers = (await read(vip.id)).offers; assert.equal(offers.length, 1); assert.deepEqual(offers[0].groups, ["new", "vip"]);
      await save({ ...settings, new: { ...settings.new, enabled: false } });
      assert.equal((await read(inactive.id)).offers.length, 0);
      await assert.rejects(() => claimCustomerReward(a, never, "COUPON", "NEW"), /در دسترس نیست/);
      await save({ ...settings, new: { enabled: false, title: "", message: "", couponId: "" } });
      await claimCustomerReward(a, never, "COUPON", "NEW");
    });
    await t.test("audit failure rolls settings back atomically", async () => {
      const previous = (await prisma.customerCampaignSetting.findUniqueOrThrow({ where: { restaurantId: a.id } })).settings;
      await assert.rejects(() => saveCustomerGroupOffers({ restaurantId: a.id, actorUserId: "cmissingactor000000000001", settings }));
      assert.deepEqual((await prisma.customerCampaignSetting.findUniqueOrThrow({ where: { restaurantId: a.id } })).settings, previous);
    });
  } finally {
    await prisma.auditLog.deleteMany({ where: { restaurantId: { in: restaurants } } });
    await prisma.order.deleteMany({ where: { restaurantId: { in: restaurants } } });
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurants }, name: marker } });
    if (actorId) await prisma.user.deleteMany({ where: { id: actorId, email: `${marker}@example.invalid` } });
    await prisma.$disconnect();
  }
});
