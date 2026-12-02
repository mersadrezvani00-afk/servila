import assert from "node:assert/strict";
import test from "node:test";
import { customerProfileSchema, customerSearch, customerSegment, customerReportFormatters } from "./customer-profile-options";

const profile = { id: "cm0fixturecustomer00000001", name: " مشتری ", notes: " یادداشت داخلی ", tags: "مشتری ثابت، علاقه‌مند به قهوه,مشتری ثابت", birthday: "1991-03-21", isActive: true };
test("profile normalizes tags and trims private fields without changing birthday storage", () => {
  const result = customerProfileSchema.parse(profile);
  assert.deepEqual(result.tags, ["مشتری ثابت", "علاقه‌مند به قهوه"]);
  assert.equal(result.name, "مشتری"); assert.equal(result.notes, "یادداشت داخلی"); assert.equal(result.birthday, profile.birthday);
});
test("profile permits optional birthday/name/notes and rejects invalid dates", () => {
  assert.equal(customerProfileSchema.safeParse({ ...profile, birthday: "", name: "", notes: "" }).success, true);
  for (const birthday of ["2025-02-30", "1899-01-01", "2099-01-01", "1405/01/01"]) assert.equal(customerProfileSchema.safeParse({ ...profile, birthday }).success, false);
});
test("profile rejects excessive tags and private text instead of silently truncating", () => {
  for (const fields of [{ tags: Array.from({ length: 11 }, (_, i) => `tag${i}`).join(",") }, { tags: "x".repeat(33) }, { notes: "x".repeat(1001) }, { name: "x".repeat(81) }, { id: "bad" }]) assert.equal(customerProfileSchema.safeParse({ ...profile, ...fields }).success, false);
});
test("owner profile input never grants consent or phone verification", () => {
  const result = customerProfileSchema.parse({ ...profile, marketingConsent: true, phoneVerifiedAt: new Date(), phone: "09120000002", restaurantId: "other" });
  for (const key of ["marketingConsent", "phoneVerifiedAt", "phone", "restaurantId"]) assert.equal(key in result, false);
});
test("segment whitelist fails closed to all and search supports Persian/Arabic digits", () => {
  for (const segment of ["new", "dormant", "vip", "unused", "consented", "inactive"]) assert.equal(customerSegment(segment), segment);
  assert.equal(customerSegment("' OR 1=1 --"), "all");
  assert.equal(customerSearch(" ۰۹١۲۰۰  "), "091200"); assert.equal(customerSearch("x".repeat(90)).length, 80);
});
test("report formatters keep TOMAN out of Intl number options and preserve Persian dates", () => {
  for (const currency of ["TOMAN", "IRR", "USD"]) {
    const format = customerReportFormatters({ currency, locale: "fa-IR", timezone: "Asia/Tehran" });
    assert.equal(format.number(2), "۲"); assert.equal(format.number(66.7), "۶۶٫۷");
    assert.ok(format.money(BigInt(100000))); assert.match(format.date(new Date("2026-10-07T12:00:00Z")), /۱۴۰۵/);
    assert.equal(format.date(null), "هنوز خرید نکرده");
  }
});
