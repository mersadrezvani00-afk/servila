import assert from "node:assert/strict";
import test from "node:test";
import { campaignSettingsRecord, customerGroupOfferSettings, customerGroupOffersSchema, groupOfferCouponIds } from "./customer-group-offer-options";
import { customerCampaignSettings } from "./customer-campaign-options";
const id = "cgroupcoupon00000000000001";

test("legacy campaign JSON has no offers and no change to SMS flags", () => {
  const legacy = { ...customerCampaignSettings(null), birthday: { enabled: true, templateId: "123", message: "تولد مبارک", couponId: "" } };
  const offers = customerGroupOfferSettings(legacy);
  assert.deepEqual(groupOfferCouponIds(offers), []);
  assert.equal(customerCampaignSettings({ ...legacy, groupOffers: offers }).birthday.enabled, true);
  assert.deepEqual(customerGroupOfferSettings(null), customerGroupOffersSchema.parse({}));
});
test("active offers require title and tenant coupon ID, with bounded plain text", () => {
  assert.equal(customerGroupOffersSchema.safeParse({ new: { enabled: true } }).success, false);
  assert.equal(customerGroupOffersSchema.safeParse({ new: { enabled: true, title: "خوش آمدید", couponId: id } }).success, true);
  assert.equal(customerGroupOffersSchema.safeParse({ new: { title: "x".repeat(81) } }).success, false);
  assert.equal(customerGroupOffersSchema.safeParse({ new: { message: "x".repeat(241) } }).success, false);
  assert.equal(customerGroupOffersSchema.safeParse({ vip: { couponId: "not-an-id" } }).success, false);
});
test("corrupt entry fails closed but does not release its coupon or erase other offers", () => {
  const result = customerGroupOfferSettings({ groupOffers: { new: { enabled: true, couponId: id }, vip: { enabled: true, couponId: id, title: "ویژه" } } });
  assert.equal(result.new.enabled, false);
  assert.equal(result.new.couponId, id);
  assert.equal(result.vip.enabled, true);
  assert.deepEqual(groupOfferCouponIds(result), [id]);
  assert.deepEqual(campaignSettingsRecord([]), {});
});
