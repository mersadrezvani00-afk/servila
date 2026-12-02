import assert from "node:assert/strict";
import test from "node:test";
import { formatPersianInputDate, isPersianBirthday, isoToPersian, parseISODate, parsePersianInputDate, persianCalendarDays, persianMonthLength, persianToISO, shiftPersianMonth, tehranTodayISO } from "./persian-date";

test("Persian dates round-trip without shifting calendar days", () => {
  for (const iso of ["1900-01-01", "1991-03-21", "2000-02-29", "2024-03-19", "2024-03-20", "2025-03-20", "2025-03-21", "2026-10-02", "2100-01-01"]) {
    const date = isoToPersian(iso)!;
    assert.equal(persianToISO(date.year, date.month, date.day), iso);
  }
  assert.deepEqual(isoToPersian("2024-03-20"), { year: 1403, month: 1, day: 1 });
  assert.equal(persianToISO(1405, 7, 10), "2026-10-02");
  assert.equal(formatPersianInputDate("2026-10-02"), "۱۴۰۵/۰۷/۱۰");
  for (let year = 1278; year <= 1478; year += 5) {
    for (let month = 1; month <= 12; month++) {
      const length = persianMonthLength(year, month);
      assert.ok(length >= 29 && length <= 31);
      const iso = persianToISO(year, month, length)!;
      assert.deepEqual(isoToPersian(iso), { year, month, day: length });
    }
  }
});

test("leap Esfand and invalid dates do not roll over", () => {
  assert.equal(persianMonthLength(1402, 12), 29);
  assert.equal(persianMonthLength(1403, 12), 30);
  assert.equal(persianToISO(1403, 12, 30), "2025-03-20");
  for (const date of [[1402, 12, 30], [1405, 7, 31], [1405, 0, 1], [1405, 13, 1], [1405, 1, 0], [1405.5, 1, 1]]) assert.equal(persianToISO(...date as [number, number, number]), null);
  assert.equal(parseISODate("2001-02-29"), null);
  assert.equal(isoToPersian("۱۴۰۵/۰۷/۱۰"), null);
});

test("manual input accepts Persian, Arabic and Latin digits but not invalid dates", () => {
  for (const text of ["۱۴۰۵/۰۷/۱۰", "١٤٠٥/٠٧/١٠", "1405/7/10", "1405-07-10"]) assert.equal(parsePersianInputDate(text), "2026-10-02");
  assert.equal(parsePersianInputDate(""), "");
  assert.equal(parsePersianInputDate("1402/12/30"), null);
  assert.equal(parsePersianInputDate("10/07/1405"), null);
  assert.equal(parsePersianInputDate("invalid"), null);
});

test("calendar grid starts on Saturday and month navigation clamps days", () => {
  const days = persianCalendarDays(1405, 1);
  assert.equal(days.length, 42);
  assert.equal(parseISODate(days[0].iso)!.getUTCDay(), 6);
  assert.equal(new Set(days.map((date) => date.iso)).size, 42);
  assert.equal(days.filter((date) => date.month === 1).length, 31);
  assert.deepEqual(shiftPersianMonth({ year: 1403, month: 12, day: 30 }, 1), { year: 1404, month: 1, day: 30 });
  assert.deepEqual(shiftPersianMonth({ year: 1403, month: 1, day: 31 }, -1), { year: 1402, month: 12, day: 29 });
});

test("Tehran date-only values and birthday anniversaries use the Persian calendar", () => {
  assert.equal(tehranTodayISO(new Date("2026-10-01T21:00:00Z")), "2026-10-02");
  assert.equal(isPersianBirthday("1991-03-21", new Date("2024-03-20T12:00:00Z")), true);
  assert.equal(isPersianBirthday("1991-03-21", new Date("2024-03-21T12:00:00Z")), false);
  assert.equal(isPersianBirthday(null), false);
});
