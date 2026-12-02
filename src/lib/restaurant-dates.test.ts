import assert from "node:assert/strict";
import test from "node:test";
import { calendarDateKey, restaurantCalendar, restaurantDateRange } from "./restaurant-dates";

test("restaurant days are half-open and respect both IANA zones and saved fixed offsets", () => {
  for (const zone of ["Asia/Tehran", "UTC+03:30", "GMT+03:30"]) {
    const range = restaurantDateRange("2026-11-01", "2026-11-01", zone)!;
    assert.equal(range.gte?.toISOString(), "2026-10-31T20:30:00.000Z");
    assert.equal(range.lt?.toISOString(), "2026-11-01T20:30:00.000Z");
  }
  const autumn = restaurantDateRange("2026-11-01", "2026-11-01", "America/New_York")!;
  assert.equal(autumn.gte?.toISOString(), "2026-11-01T04:00:00.000Z");
  assert.equal(autumn.lt?.toISOString(), "2026-11-02T05:00:00.000Z");
  const march = restaurantDateRange("2026-03-08", "2026-03-08", "America/New_York")!;
  assert.equal(march.lt!.valueOf() - march.gte!.valueOf(), 23 * 3600_000);
});

test("skipped midnight, leap days and open range endpoints are handled as calendar dates", () => {
  const skipped = restaurantDateRange("2011-12-30", "2011-12-30", "Pacific/Apia")!;
  assert.equal(skipped.gte?.toISOString(), "2011-12-30T10:00:00.000Z");
  assert.equal(skipped.lt?.valueOf(), skipped.gte?.valueOf());
  const { dateAt } = restaurantCalendar("Asia/Tehran");
  assert.equal(calendarDateKey(dateAt(new Date("2026-10-31T20:45:00.000Z"))), "2026-11-01");
  assert.deepEqual(restaurantDateRange(undefined, "2024-02-29", "UTC"), { lt: new Date("2024-03-01T00:00:00.000Z") });
  assert.deepEqual(restaurantDateRange("2024-02-29", undefined, "UTC"), { gte: new Date("2024-02-29T00:00:00.000Z") });
  assert.equal(restaurantDateRange("2026-02-30", "foo", "UTC"), undefined);
});
