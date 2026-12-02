import assert from "node:assert/strict";
import test from "node:test";
import { defaultRestaurantOperations, itemAvailableAt, localClock, orderingAvailability, postalPrefixesFromText, quoteDelivery, restaurantOperationsSchema, withinHours } from "./restaurant-operation-options";

test("postal prefix entry normalizes localized digits and separators without weakening validation", () => {
  assert.deepEqual(postalPrefixesFromText("151,152,"), ["151", "152"]);
  assert.deepEqual(postalPrefixesFromText("۱۵۱، ١٥٢\n153 "), ["151", "152", "153"]);
  assert.deepEqual(postalPrefixesFromText(" ,، \n"), []);
  const settings = { ...defaultRestaurantOperations(), deliveryZones: [{ id: "11111111-1111-4111-8111-111111111111", name: "local", feeInCents: 0, minOrderInCents: 0, etaMinutes: 30, enabled: true, postalPrefixes: postalPrefixesFromText("151,invalid") }] };
  assert.equal(restaurantOperationsSchema.safeParse(settings).success, false);
});
test("local-time weekly windows include start, exclude end, and carry overnight across weekday boundaries", () => {
  const windows = [{ days: [6], start: "22:00", end: "02:00" }];
  assert.equal(withinHours(windows, new Date("2026-10-17T22:00:00Z"), "UTC"), true);
  assert.equal(withinHours(windows, new Date("2026-10-18T01:59:00Z"), "UTC"), true);
  assert.equal(withinHours(windows, new Date("2026-10-18T02:00:00Z"), "UTC"), false);
  assert.equal(localClock(new Date("2026-10-18T21:00:00Z"), "Asia/Tehran").date, "2026-10-19");
  assert.deepEqual(localClock(new Date("2026-10-18T21:00:00Z"), "UTC+03:30"), { day: 1, minute: 30, date: "2026-10-19" });
  assert.deepEqual(localClock(new Date("2026-10-18T02:00:00Z"), "UTC-04:30"), { day: 6, minute: 1290, date: "2026-10-17" });
});
test("legacy defaults are open; pause/closure/hours/menu and item rules remain independent", () => {
  const settings = defaultRestaurantOperations(), now = new Date("2026-10-18T12:00:00Z");
  assert.equal(orderingAvailability(settings, "UTC", now).available, true);
  assert.equal(orderingAvailability({ ...settings, hoursEnabled: true }, "UTC", now).available, false);
  assert.match(orderingAvailability({ ...settings, closedDates: ["2026-10-18"] }, "UTC", now).reason, /امروز/);
  assert.match(orderingAvailability({ ...settings, pausedUntil: "2026-10-18T13:00:00Z", pauseReason: "توقف آزمون" }, "UTC", now).reason, /توقف آزمون/);
  assert.equal(orderingAvailability({ ...settings, pausedUntil: now.toISOString() }, "UTC", now).available, true);
  const item = "cm111111111111111111111111";
  assert.equal(itemAvailableAt({ ...settings, itemWindows: [{ itemId: item, windows: [{ days: [0], start: "08:00", end: "12:00" }] }] }, item, "UTC", now), false);
  assert.equal(restaurantOperationsSchema.safeParse({ ...settings, closedDates: ["2026-02-30"] }).success, false);
});
test("delivery fees are server configuration, minima are after discounts, disabled/foreign zones and invalid postal codes fail", () => {
  const settings = { ...defaultRestaurantOperations(), deliveryZones: [{ id: "11111111-1111-4111-8111-111111111111", name: "local", feeInCents: 25000, minOrderInCents: 100000, etaMinutes: 30, enabled: true, postalPrefixes: ["151"] }] };
  const input = { fulfillmentType: "DELIVERY", zoneId: settings.deliveryZones[0].id, postalCode: "1511234567", subtotal: 120000, discount: 20000 };
  assert.equal(quoteDelivery(settings, input).fee, 25000);
  assert.throws(() => quoteDelivery(settings, { ...input, discount: 20001 })); assert.throws(() => quoteDelivery(settings, { ...input, postalCode: "1521234567" })); assert.throws(() => quoteDelivery(settings, { ...input, zoneId: "foreign" }));
  assert.equal(quoteDelivery(settings, { ...input, fulfillmentType: "TAKEAWAY" }).fee, 0);
  assert.equal(quoteDelivery(defaultRestaurantOperations(), input).fee, 0);
});
