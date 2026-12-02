import assert from "node:assert/strict";
import test from "node:test";
import { birthdayCandidates, campaignDedupeKey, campaignPeriod, customerCampaignSettings, customerCampaignSettingsSchema, renderCampaignMessage } from "./customer-campaign-options";
import { validCustomerCampaignCronSecret } from "./customer-campaign-cron-auth";

test("automatic marketing defaults off and invalid configuration fails closed", () => {
  const settings = customerCampaignSettings(null);
  assert.equal(settings.birthday.enabled, false);
  assert.equal(settings.reengagement.enabled, false);
  for (const patch of [{ dailyLimit: 0 }, { monthlyLimit: 5001 }, { customerCooldownDays: 0 }, { dormantDays: 6 }, { sendTime: "21:00" }, { sendTime: "08:59" }]) assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, ...patch }).success, false);
  assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, birthday: { ...settings.birthday, enabled: true } }).success, false);
  assert.equal(customerCampaignSettings({ ...settings, birthday: { enabled: true } }).birthday.enabled, false);
});
test("messages accept only safe supported tokens and require an offer for coupon tokens", () => {
  const settings = customerCampaignSettings(null);
  assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, birthday: { ...settings.birthday, message: "{password}" } }).success, false);
  assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, birthday: { ...settings.birthday, message: "{coupon}" } }).success, false);
  assert.equal(renderCampaignMessage("{name}\n{restaurant} {coupon}", { name: null, restaurant: "کافه", coupon: "SAVE" }), "مشتری کافه SAVE");
  assert.ok(renderCampaignMessage("{restaurant}".repeat(12), { name: null, restaurant: "ر".repeat(100), coupon: "" }).length <= 320);
});
test("reward notifications are opt-in, have bounded lead time and event-specific tokens", () => {
  const settings = customerCampaignSettings(null);
  assert.equal(settings.rewardReady.enabled, false);
  assert.equal(settings.rewardExpiring.enabled, false);
  assert.equal(settings.rewardExpiryLeadDays, 3);
  for (const rewardExpiryLeadDays of [0, 15, Infinity]) assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, rewardExpiryLeadDays }).success, false);
  assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, rewardReady: { ...settings.rewardReady, enabled: true } }).success, false);
  assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, birthday: { ...settings.birthday, message: "{reward}" } }).success, false);
  assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, rewardReady: { ...settings.rewardReady, message: "{expires}" } }).success, false);
  assert.equal(customerCampaignSettingsSchema.safeParse({ ...settings, rewardExpiring: { ...settings.rewardExpiring, enabled: true, templateId: "123" } }).success, true);
  assert.equal(renderCampaignMessage("{reward} تا {expires}", { name: null, restaurant: "کافه", coupon: "", reward: "نوشیدنی هدیه", expires: "۲۰ مهر ۱۴۰۵" }), "نوشیدنی هدیه تا ۲۰ مهر ۱۴۰۵");
});
test("reward notification identities fail closed and stay stable across cron days", () => {
  const now = new Date("2026-10-07T10:00:00+03:30");
  for (const kind of ["REWARD_READY", "REWARD_EXPIRING"] as const) {
    assert.equal(campaignDedupeKey(kind, now, 0, "purchase"), null);
    assert.equal(campaignDedupeKey(kind, now, 0, null, "reengagement:purchase"), null);
  }
  assert.equal(campaignDedupeKey("REWARD_READY", now, 0, null, "reward-ready:10:initial"), "reward-ready:10:initial");
  assert.equal(campaignDedupeKey("REWARD_EXPIRING", now, 0, null, "reward-expiring:reward:expiry"), "reward-expiring:reward:expiry");
});
test("birthday audiences follow Persian anniversaries and Nowruz rollover", () => {
  assert.ok(birthdayCandidates(new Date("2024-03-20T10:00:00+03:30")).dates.includes("1991-03-21"));
  assert.equal(birthdayCandidates(new Date("2024-03-21T10:00:00+03:30")).dates.includes("1991-03-21"), false);
  assert.equal(birthdayCandidates(new Date("2026-03-20T10:00:00+03:30"), 1).year, 1405);
  assert.ok(birthdayCandidates(new Date("2025-03-20T10:00:00+03:30")).dates.includes("2025-03-20"));
  assert.equal(birthdayCandidates(new Date("2026-03-20T10:00:00+03:30")).dates.includes("2025-03-20"), false);
});
test("campaign windows use Tehran and caps reset on a Persian month boundary", () => {
  const period = campaignPeriod(new Date("2026-10-02T10:00:00+03:30"), "11:30");
  assert.equal(period.day, "2026-10-02");
  assert.equal(period.due.toISOString(), "2026-10-02T08:00:00.000Z");
  assert.equal(period.end.toISOString(), "2026-10-02T17:30:00.000Z");
  assert.equal(period.monthStart.toISOString(), "2026-09-22T20:30:00.000Z");
});
test("dedupe is per Persian birthday year or last paid purchase, not per daily cron run", () => {
  const now = new Date("2026-10-02T10:00:00+03:30");
  assert.equal(campaignDedupeKey("BIRTHDAY", now, 0, null), "birthday:1405");
  assert.equal(campaignDedupeKey("REENGAGEMENT", now, 0, "order-1"), "reengagement:order-1");
  assert.equal(campaignDedupeKey("REENGAGEMENT", now, 0, null), null);
});
test("cron authentication fails closed and validates exact bearer credentials", () => {
  const secret = "campaign-test-secret-".repeat(3);
  assert.equal(validCustomerCampaignCronSecret(`Bearer ${secret}`, secret), true);
  for (const header of [null, secret, `bearer ${secret}`, `Bearer ${secret}x`, "Bearer wrong"]) assert.equal(validCustomerCampaignCronSecret(header, secret), false);
  assert.equal(validCustomerCampaignCronSecret("Bearer short", "short"), false);
  assert.equal(validCustomerCampaignCronSecret(`Bearer ${secret}`, undefined), false);
});
