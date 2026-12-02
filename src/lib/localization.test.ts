import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_DISPLAY_LOCALE,
  DEFAULT_DISPLAY_TIME_ZONE,
  formatLocalizedDate,
  formatLocalizedDateTime,
  formatLocalizedMonth,
  formatLocalizedNumber,
  formatMoneyFromMinorUnits,
  getDisplayYearMonth,
} from "./localization";

test("localized numbers preserve native Intl output and caller options", () => {
  const values = [-0, 0, 1, -1234.5, 120_000, NaN, Infinity, Number.MAX_SAFE_INTEGER];
  for (const locale of [undefined, null, "", "fa-IR", "en-US", "de-DE", "ar-EG"]) {
    for (const options of [{}, { maximumFractionDigits: 1 }, { useGrouping: false }, { style: "percent" as const }]) {
      const native = new Intl.NumberFormat(locale || DEFAULT_DISPLAY_LOCALE, options);
      for (const value of values) {
        assert.equal(formatLocalizedNumber(value, { locale, ...options }), native.format(value));
      }
    }
  }
  const options = { locale: "en-US", maximumFractionDigits: 0 };
  assert.equal(formatLocalizedNumber(1.25, options), "1");
  options.maximumFractionDigits = 2;
  assert.equal(formatLocalizedNumber(1.25, options), "1.25");
});

test("money retains minor units, currency labels and locale rules", () => {
  for (const currency of [undefined, null, "", "toman", "IRR", "usd", "EUR", "JPY", "KWD"]) {
    for (const locale of ["fa-IR", "en-US", "de-DE"]) {
      for (const amount of [0, 1, -120_001, 123_456, Number.MAX_SAFE_INTEGER]) {
        const normalized = (currency || "TOMAN").toUpperCase();
        const expected = normalized === "TOMAN" || normalized === "IRR"
          ? `${new Intl.NumberFormat(locale).format(amount)} ${normalized === "IRR" ? "ریال" : "تومان"}`
          : new Intl.NumberFormat(normalized === "USD" ? "en-US" : locale, {
              style: "currency", currency: normalized, maximumFractionDigits: 2,
            }).format(amount / 100);
        assert.equal(formatMoneyFromMinorUnits(amount, { currency, locale }), expected);
      }
    }
  }
});

test("dates always use the Persian calendar and preserve timezone boundaries", () => {
  for (const locale of ["fa-IR", "en-US", "de-DE"]) {
    for (const timeZone of [undefined, null, "", "UTC", "Asia/Tehran", "America/New_York", "Europe/Berlin"]) {
      const resolvedTimeZone = timeZone || DEFAULT_DISPLAY_TIME_ZONE;
      for (const value of ["2024-02-29T23:30:00Z", "2026-03-08T06:59:59Z", "2026-03-08T07:00:00Z", "2026-11-01T06:00:00Z"]) {
        const date = new Date(value);
        const options = { locale, timeZone };
        assert.equal(formatLocalizedDate(value, options), new Intl.DateTimeFormat(locale, {
          calendar: "persian", dateStyle: "medium", timeZone: resolvedTimeZone,
        }).format(date));
        assert.equal(formatLocalizedDateTime(date, options), new Intl.DateTimeFormat(locale, {
          calendar: "persian", dateStyle: "medium", timeStyle: "short", timeZone: resolvedTimeZone,
        }).format(date));
        assert.equal(formatLocalizedMonth(+date, options), new Intl.DateTimeFormat(locale, {
          calendar: "persian", month: "short", timeZone: resolvedTimeZone,
        }).format(date));
        const parts = new Intl.DateTimeFormat("en-US", {
          calendar: "persian", month: "2-digit", year: "numeric", timeZone: resolvedTimeZone,
        }).formatToParts(date);
        assert.deepEqual(getDisplayYearMonth(value, options), {
          month: Number(parts.find((part) => part.type === "month")?.value ?? "1"),
          year: Number(parts.find((part) => part.type === "year")?.value ?? "1970"),
        });
      }
    }
  }
});

test("switching many formatting configurations does not leak previous settings", () => {
  for (let index = 0; index < 90; index += 1) {
    const locale = `en-US-x-format-${String(index).padStart(4, "0")}`;
    assert.equal(formatLocalizedNumber(1234, { locale }), new Intl.NumberFormat(locale).format(1234));
    assert.equal(formatLocalizedDateTime(0, { locale, timeZone: "UTC" }), new Intl.DateTimeFormat(locale, {
      calendar: "persian", dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
    }).format(new Date(0)));
  }
  assert.equal(formatLocalizedNumber(1234), new Intl.NumberFormat("fa-IR").format(1234));
  assert.equal(formatLocalizedNumber(1234, { locale: "de-DE" }), new Intl.NumberFormat("de-DE").format(1234));
});

test("invalid input still raises Intl errors after successful formatting", () => {
  formatLocalizedNumber(1);
  formatLocalizedDateTime(0);
  assert.throws(() => formatLocalizedNumber(1, { locale: "not_a_locale" }), RangeError);
  assert.throws(() => formatLocalizedNumber(1, { minimumFractionDigits: 3, maximumFractionDigits: 1 }), RangeError);
  assert.throws(() => formatLocalizedDateTime(0, { timeZone: "Invalid/Timezone" }), RangeError);
  assert.throws(() => formatLocalizedDate("invalid-date"), RangeError);
  assert.throws(() => formatMoneyFromMinorUnits(1, { currency: "INVALID" }), RangeError);
});
