import assert from "node:assert/strict";
import test from "node:test";
import { localTakeawayTimes } from "./takeaway-options";

test("takeaway times follow local dates across midnight and fixed-offset restaurant settings", () => {
  assert.deepEqual(localTakeawayTimes("2026-11-23", "23:30", "00:30", 45, "UTC+03:30"), {
    startsAt: new Date("2026-11-23T20:00:00Z"),
    endsAt: new Date("2026-11-23T21:00:00Z"),
    kitchenReleaseAt: new Date("2026-11-23T19:15:00Z"),
  });
  assert.throws(() => localTakeawayTimes("2026-02-30", "18:00", "19:00", 30, "UTC"));
});

test("takeaway times reject skipped and repeated wall times and preserve elapsed prep across DST", () => {
  const zone = "America/New_York";
  assert.throws(() => localTakeawayTimes("2026-03-08", "02:30", "03:30", 30, zone), /تغییر ساعت محلی/);
  assert.throws(() => localTakeawayTimes("2026-11-01", "01:30", "02:30", 30, zone), /تغییر ساعت محلی/);
  assert.deepEqual(localTakeawayTimes("2026-03-08", "01:30", "03:30", 60, zone), {
    startsAt: new Date("2026-03-08T06:30:00Z"),
    endsAt: new Date("2026-03-08T07:30:00Z"),
    kitchenReleaseAt: new Date("2026-03-08T05:30:00Z"),
  });
  const autumn = localTakeawayTimes("2026-11-01", "00:45", "02:15", 30, zone);
  assert.equal(autumn.endsAt.valueOf() - autumn.startsAt.valueOf(), 150 * 60_000);
});
