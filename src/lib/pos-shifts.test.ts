import assert from "node:assert/strict";
import test from "node:test";

import { parseShiftMoney } from "./pos-shifts";

test("shift amount parses Persian digits and thousands separators", () => {
  assert.equal(parseShiftMoney("۱,۲۵۰,۰۰۰", "TOMAN"), 1_250_000);
  assert.equal(parseShiftMoney("١٢٥٠٠٠", "IRR"), 125_000);
});

test("USD amounts convert to minor units without accepting extra decimals", () => {
  assert.equal(parseShiftMoney("12.34", "USD"), 1_234);
  assert.equal(parseShiftMoney("12.345", "USD"), null);
});

test("shift amounts reject negative, invalid and overflowing input", () => {
  assert.equal(parseShiftMoney("-1", "TOMAN"), null);
  assert.equal(parseShiftMoney("abc", "TOMAN"), null);
  assert.equal(parseShiftMoney("2147483648", "TOMAN"), null);
  assert.equal(parseShiftMoney("", "TOMAN"), null);
});
